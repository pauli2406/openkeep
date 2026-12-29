import { describe, expect, it, vi } from "vitest";
import {
  createDesktopWatchFolderService,
  type WatchFolderDirectoryEntry,
  type WatchFolderFileSystem,
} from "./watch-folder-service";
import {
  createDesktopWatchFolderStore,
  type WatchFolderStateFileSystem,
} from "./watch-folder-state";
import type { WatchFolderUploadResult } from "./watch-folder-uploader";

type FakeEntry = {
  size: number;
  mtimeMs: number;
  kind?: "file" | "directory" | "other";
};

function memoryStateFileSystem() {
  const files = new Map<string, string>();
  const fileSystem: WatchFolderStateFileSystem = {
    mkdir: async () => undefined,
    readFile: async (filePath) => {
      const contents = files.get(filePath);
      if (contents === undefined) {
        throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      }
      return contents;
    },
    writeFile: vi.fn(async (filePath: string, contents: string) => {
      files.set(filePath, contents);
    }),
    rename: async (from, to) => {
      files.set(to, files.get(from)!);
      files.delete(from);
    },
  };
  return fileSystem;
}

function numberedDocuments(count: number) {
  const entries: Record<string, FakeEntry> = {};
  const results: WatchFolderUploadResult[] = [];
  for (let index = 0; index < count; index += 1) {
    entries[`scan-${index}.pdf`] = { size: 100 + index, mtimeMs: 10 };
    results.push({
      status: "imported",
      checksum: `sha-${index}`,
      documentId: `doc-${index}`,
    });
  }
  return { entries, results };
}

async function createHarness(
  options: {
    entries?: Record<string, FakeEntry>;
    directoryError?: NodeJS.ErrnoException;
    profileId?: string | null;
    stateFileSystem?: WatchFolderStateFileSystem;
  } = {},
) {
  const entries = new Map(Object.entries(options.entries ?? {}));
  let directoryError = options.directoryError;
  let profileId: string | null =
    options.profileId === undefined ? "home" : options.profileId;
  let clock = 100_000;

  const fileSystem: WatchFolderFileSystem = {
    readDirectory: vi.fn(async (): Promise<WatchFolderDirectoryEntry[]> => {
      if (directoryError) throw directoryError;
      return [...entries.keys()].map((name) => ({
        name,
        kind: entries.get(name)!.kind ?? "file",
      }));
    }),
    stat: vi.fn(async (filePath: string) => {
      const name = filePath.split("/").at(-1)!;
      const entry = entries.get(name);
      if (!entry) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      return {
        size: entry.size,
        mtimeMs: entry.mtimeMs,
        kind: entry.kind ?? ("file" as const),
      };
    }),
  };

  const results: WatchFolderUploadResult[] = [];
  const upload = vi.fn(
    async ({
      isKnownChecksum,
    }: {
      filePath: string;
      profileId: string;
      isKnownChecksum: (checksum: string) => boolean;
    }): Promise<WatchFolderUploadResult> => {
      const next = results.shift() ?? { status: "imported", checksum: "sha-default", documentId: "doc-sha-default" };
      if (
        (next.status === "imported" || next.status === "duplicate") &&
        isKnownChecksum(next.checksum)
      ) {
        return {
          status: "duplicate",
          checksum: next.checksum,
          documentId: null,
          message: "known",
        };
      }
      return next;
    },
  );

  const timer = { start: vi.fn(), stop: vi.fn() };
  const onChanged = vi.fn();
  const onImported = vi.fn();
  const stateFileSystem = options.stateFileSystem ?? memoryStateFileSystem();
  const store = createDesktopWatchFolderStore({
    filePath: "/state/watch.json",
    fileSystem: stateFileSystem,
    createId: (() => {
      let sequence = 0;
      return () => `folder-${++sequence}`;
    })(),
  });
  await store.load();

  let eventSequence = 0;
  const service = createDesktopWatchFolderService({
    store,
    fileSystem,
    uploader: { upload },
    timer,
    activeProfileId: () => profileId,
    now: () => clock,
    createId: () => `event-${++eventSequence}`,
    onChanged,
    onImported,
    settleMs: 4_000,
  });

  return {
    service,
    store,
    fileSystem,
    stateFileSystem,
    upload,
    timer,
    onChanged,
    onImported,
    entries,
    queueResults(...next: WatchFolderUploadResult[]) {
      results.push(...next);
    },
    advance(ms: number) {
      clock += ms;
    },
    disconnect() {
      profileId = null;
    },
    reconnect(next = "home") {
      profileId = next;
    },
    failDirectory(error: NodeJS.ErrnoException | undefined) {
      directoryError = error;
    },
    /** Two cycles: the first observes, the second finds the file unchanged. */
    async settleAndScan() {
      await service.scan();
      clock += 5_000;
      await service.scan();
    },
  };
}

describe("desktop watch folder service", () => {
  it("imports a settled document once and never again", async () => {
    const harness = await createHarness({
      entries: { "invoice.pdf": { size: 120, mtimeMs: 10 } },
    });
    harness.queueResults({ status: "imported", checksum: "sha-invoice", documentId: "doc-sha-invoice" });
    await harness.service.add("/Users/keeper/Scans");

    // The first cycle only observes: a file seen once is not known to be quiet.
    expect(harness.upload).not.toHaveBeenCalled();

    await harness.settleAndScan();
    expect(harness.upload).toHaveBeenCalledTimes(1);

    await harness.settleAndScan();
    expect(harness.upload).toHaveBeenCalledTimes(1);

    const folder = harness.service.snapshot().folders[0]!;
    expect(folder.state).toBe("watching");
    expect(folder.counts).toEqual({ imported: 1, duplicate: 0, failed: 0 });
    expect(folder.history[0]).toMatchObject({
      name: "invoice.pdf",
      outcome: "imported",
    });
  });

  it("imports a folder of more than a thousand documents once, across a restart", async () => {
    const { entries, results } = numberedDocuments(1_200);
    const harness = await createHarness({ entries });
    harness.queueResults(...results);
    await harness.service.add("/Users/keeper/Scans");
    await harness.settleAndScan();
    await harness.settleAndScan();
    expect(harness.upload).toHaveBeenCalledTimes(1_200);

    const restarted = await createHarness({
      entries,
      stateFileSystem: harness.stateFileSystem,
    });
    await restarted.settleAndScan();
    expect(restarted.upload).not.toHaveBeenCalled();
  });

  it("recognizes a document that returns after a thousand others", async () => {
    const { entries, results } = numberedDocuments(1_200);
    const harness = await createHarness({ entries });
    harness.queueResults(...results);
    await harness.service.add("/Users/keeper/Scans");
    await harness.settleAndScan();

    harness.entries.delete("scan-0.pdf");
    await harness.service.scan();
    harness.entries.set("renamed.pdf", { size: 100, mtimeMs: 10 });
    harness.queueResults({ status: "imported", checksum: "sha-0", documentId: "doc-again" });
    await harness.settleAndScan();

    expect(harness.service.snapshot().folders[0]!.counts).toEqual({
      imported: 1_200,
      duplicate: 1,
      failed: 0,
    });
  });

  it("forgets the path of a file that left the folder", async () => {
    const { entries, results } = numberedDocuments(2);
    const harness = await createHarness({ entries });
    harness.queueResults(...results);
    await harness.service.add("/Users/keeper/Scans");
    await harness.settleAndScan();

    harness.entries.delete("scan-0.pdf");
    await harness.service.scan();

    expect(
      harness.store.fingerprintFor("home", "/Users/keeper/Scans/scan-0.pdf"),
    ).toBeUndefined();
    expect(
      harness.store.fingerprintFor("home", "/Users/keeper/Scans/scan-1.pdf"),
    ).toBeDefined();
  });

  it("does not re-read documents after their drive was away", async () => {
    const { entries, results } = numberedDocuments(2);
    const harness = await createHarness({ entries });
    harness.queueResults(...results);
    await harness.service.add("/Volumes/Stick/Scans");
    await harness.settleAndScan();

    harness.failDirectory(
      Object.assign(new Error("ENOENT"), { code: "ENOENT" }) as NodeJS.ErrnoException,
    );
    await harness.settleAndScan();
    harness.failDirectory(undefined);

    // An unmounted drive can also leave its mount point behind as an empty folder.
    harness.entries.clear();
    await harness.settleAndScan();
    for (const [name, entry] of Object.entries(entries)) harness.entries.set(name, entry);
    await harness.settleAndScan();

    expect(harness.upload).toHaveBeenCalledTimes(2);
  });

  it("writes the state file once per imported document", async () => {
    const { entries, results } = numberedDocuments(5);
    const harness = await createHarness({ entries });
    harness.queueResults(...results);
    await harness.service.add("/Users/keeper/Scans");
    vi.mocked(harness.stateFileSystem.writeFile).mockClear();
    await harness.settleAndScan();
    await harness.settleAndScan();

    expect(harness.stateFileSystem.writeFile).toHaveBeenCalledTimes(5);
  });

  it("waits while a copy is still growing", async () => {
    const harness = await createHarness({
      entries: { "scan.pdf": { size: 100, mtimeMs: 10 } },
    });
    await harness.service.add("/Users/keeper/Scans");

    harness.advance(5_000);
    harness.entries.set("scan.pdf", { size: 400, mtimeMs: 5_100 });
    await harness.service.scan();
    expect(harness.upload).not.toHaveBeenCalled();

    harness.advance(5_000);
    await harness.service.scan();
    expect(harness.upload).toHaveBeenCalledTimes(1);
  });

  it("ignores temporary, hidden, unsupported, and directory entries", async () => {
    const harness = await createHarness({
      entries: {
        "scan.pdf.part": { size: 10, mtimeMs: 1 },
        ".DS_Store": { size: 10, mtimeMs: 1 },
        "notes.txt": { size: 10, mtimeMs: 1 },
        Archive: { size: 0, mtimeMs: 1, kind: "directory" },
      },
    });
    await harness.service.add("/Users/keeper/Scans");
    await harness.settleAndScan();

    expect(harness.upload).not.toHaveBeenCalled();
    const folder = harness.service.snapshot().folders[0]!;
    expect(folder.history.filter((event) => event.outcome === "unsupported")).toEqual([
      expect.objectContaining({ name: "notes.txt" }),
    ]);
  });

  it("recognizes a renamed file the archive already holds", async () => {
    const harness = await createHarness({
      entries: { "invoice.pdf": { size: 120, mtimeMs: 10 } },
    });
    harness.queueResults({ status: "imported", checksum: "sha-same", documentId: "doc-sha-same" });
    await harness.service.add("/Users/keeper/Scans");
    await harness.settleAndScan();

    harness.entries.delete("invoice.pdf");
    harness.entries.set("invoice-final.pdf", { size: 120, mtimeMs: 10 });
    harness.queueResults({ status: "imported", checksum: "sha-same", documentId: "doc-sha-same" });
    await harness.settleAndScan();

    const folder = harness.service.snapshot().folders[0]!;
    expect(folder.counts).toEqual({ imported: 1, duplicate: 1, failed: 0 });
  });

  it("reconsiders a file that genuinely changed", async () => {
    const harness = await createHarness({
      entries: { "invoice.pdf": { size: 120, mtimeMs: 10 } },
    });
    harness.queueResults({ status: "imported", checksum: "sha-first", documentId: "doc-sha-first" });
    await harness.service.add("/Users/keeper/Scans");
    await harness.settleAndScan();

    harness.entries.set("invoice.pdf", { size: 400, mtimeMs: 20_000 });
    harness.queueResults({ status: "imported", checksum: "sha-second", documentId: "doc-sha-second" });
    await harness.settleAndScan();

    expect(harness.upload).toHaveBeenCalledTimes(2);
    expect(harness.service.snapshot().folders[0]!.counts.imported).toBe(2);
  });

  it("retries a transient failure and notes it once", async () => {
    const harness = await createHarness({
      entries: { "invoice.pdf": { size: 120, mtimeMs: 10 } },
    });
    harness.queueResults(
      { status: "retry", message: "The archive could not be reached." },
      { status: "retry", message: "The archive could not be reached." },
      { status: "imported", checksum: "sha-late", documentId: "doc-sha-late" },
    );
    await harness.service.add("/Users/keeper/Scans");
    await harness.settleAndScan();
    await harness.settleAndScan();

    const retrying = harness.service.snapshot().folders[0]!;
    expect(retrying.history.filter((event) => event.outcome === "retrying")).toHaveLength(1);

    harness.advance(5_000);
    await harness.settleAndScan();
    expect(harness.service.snapshot().folders[0]!.counts.imported).toBe(1);
  });

  it("imports a waiting file after an outage of any length, with growing pauses", async () => {
    const harness = await createHarness({
      entries: { "invoice.pdf": { size: 120, mtimeMs: 10 } },
    });
    const outage = Array.from({ length: 12 }, () => ({
      status: "retry" as const,
      message: "The archive could not be reached.",
    }));
    harness.queueResults(...outage, {
      status: "imported",
      checksum: "sha-late",
      documentId: "doc-sha-late",
    });
    await harness.service.add("/Users/keeper/Scans");
    for (let poll = 0; poll < 24; poll += 1) {
      harness.advance(5_000);
      await harness.service.scan();
    }
    // Two minutes of polling every five seconds, but only a handful of uploads.
    expect(harness.upload.mock.calls.length).toBeLessThan(7);
    expect(harness.service.snapshot().folders[0]!.counts.failed).toBe(0);

    for (let poll = 0; poll < 12; poll += 1) {
      harness.advance(5 * 60_000);
      await harness.service.scan();
    }
    const folder = harness.service.snapshot().folders[0]!;
    expect(folder.counts).toMatchObject({ imported: 1, failed: 0 });
    expect(folder.history.filter((event) => event.outcome === "retrying")).toHaveLength(1);
  });

  it("tries a waiting file at once after a reconnect", async () => {
    const harness = await createHarness({
      entries: { "invoice.pdf": { size: 120, mtimeMs: 10 } },
    });
    harness.queueResults({ status: "retry", message: "The archive could not be reached." });
    await harness.service.add("/Users/keeper/Scans");
    await harness.settleAndScan();
    harness.disconnect();
    await harness.service.scan();
    harness.reconnect();
    await harness.service.scan();
    expect(harness.service.snapshot().folders[0]!.counts.imported).toBe(1);
  });

  it("stops retrying an oversized file until its contents change", async () => {
    const harness = await createHarness({
      entries: { "huge.pdf": { size: 999, mtimeMs: 10 } },
    });
    harness.queueResults({
      status: "rejected",
      message: "The file exceeds the desktop import limit of 64 MiB.",
    });
    await harness.service.add("/Users/keeper/Scans");
    await harness.settleAndScan();
    await harness.settleAndScan();

    expect(harness.upload).toHaveBeenCalledTimes(1);
    const folder = harness.service.snapshot().folders[0]!;
    expect(folder.counts.failed).toBe(1);
    expect(folder.history[0]).toMatchObject({ outcome: "failed" });
  });

  it("reports a missing folder and revoked permissions without importing", async () => {
    const harness = await createHarness({
      entries: { "invoice.pdf": { size: 120, mtimeMs: 10 } },
    });
    await harness.service.add("/Volumes/Stick/Scans");

    harness.failDirectory(
      Object.assign(new Error("ENOENT"), { code: "ENOENT" }) as NodeJS.ErrnoException,
    );
    await harness.service.scan();
    expect(harness.service.snapshot().folders[0]).toMatchObject({
      state: "missing",
    });

    harness.failDirectory(
      Object.assign(new Error("EACCES"), { code: "EACCES" }) as NodeJS.ErrnoException,
    );
    await harness.service.scan();
    expect(harness.service.snapshot().folders[0]).toMatchObject({
      state: "unreadable",
    });

    // The drive comes back and the pending document is imported.
    harness.failDirectory(undefined);
    await harness.settleAndScan();
    expect(harness.upload).toHaveBeenCalledTimes(1);
    expect(harness.service.snapshot().folders[0]!.state).toBe("watching");
  });

  it("pauses on disconnect and resumes after reconnection", async () => {
    const harness = await createHarness({
      entries: { "invoice.pdf": { size: 120, mtimeMs: 10 } },
    });
    await harness.service.add("/Users/keeper/Scans");

    harness.disconnect();
    await harness.settleAndScan();
    expect(harness.upload).not.toHaveBeenCalled();
    expect(harness.service.snapshot()).toMatchObject({
      profileId: "home",
      folders: [{ state: "waiting" }],
    });

    harness.reconnect();
    await harness.settleAndScan();
    expect(harness.upload).toHaveBeenCalledTimes(1);
  });

  it("scans nothing while a folder is paused and catches up on resume", async () => {
    const harness = await createHarness({
      entries: { "invoice.pdf": { size: 120, mtimeMs: 10 } },
    });
    const snapshot = await harness.service.add("/Users/keeper/Scans");
    const folderId = snapshot.folders[0]!.id;

    await harness.service.setPaused(folderId, true);
    await harness.settleAndScan();
    expect(harness.upload).not.toHaveBeenCalled();
    expect(harness.service.snapshot().folders[0]!.state).toBe("paused");

    harness.advance(5_000);
    await harness.service.setPaused(folderId, false);
    await harness.settleAndScan();
    expect(harness.upload).toHaveBeenCalledTimes(1);
  });

  it("coalesces a burst of scan requests into one pass", async () => {
    const harness = await createHarness({
      entries: { "invoice.pdf": { size: 120, mtimeMs: 10 } },
    });
    await harness.service.add("/Users/keeper/Scans");
    harness.advance(5_000);

    await Promise.all([
      harness.service.scan(),
      harness.service.scan(),
      harness.service.scan(),
    ]);

    expect(harness.upload).toHaveBeenCalledTimes(1);
  });

  it("reports the created document so its outcome can be followed", async () => {
    const harness = await createHarness({
      entries: { "invoice.pdf": { size: 120, mtimeMs: 10 } },
    });
    harness.queueResults({
      status: "imported",
      checksum: "sha-invoice",
      documentId: "doc-42",
    });
    await harness.service.add("/Users/keeper/Scans");
    await harness.settleAndScan();

    expect(harness.onImported).toHaveBeenCalledWith("home", {
      documentId: "doc-42",
      name: "invoice.pdf",
    });
  });

  it("has nothing to follow when a rename was recognized locally", async () => {
    const harness = await createHarness({
      entries: { "invoice.pdf": { size: 120, mtimeMs: 10 } },
    });
    harness.queueResults({
      status: "imported",
      checksum: "sha-same",
      documentId: "doc-1",
    });
    await harness.service.add("/Users/keeper/Scans");
    await harness.settleAndScan();
    harness.onImported.mockClear();

    harness.entries.delete("invoice.pdf");
    harness.entries.set("invoice-final.pdf", { size: 120, mtimeMs: 10 });
    harness.queueResults({
      status: "imported",
      checksum: "sha-same",
      documentId: "doc-1",
    });
    await harness.settleAndScan();

    expect(harness.onImported).not.toHaveBeenCalled();
  });

  it("notifies only when a poll actually changed something", async () => {
    const harness = await createHarness({
      entries: { "invoice.pdf": { size: 120, mtimeMs: 10 } },
    });
    await harness.service.add("/Users/keeper/Scans");
    await harness.settleAndScan();
    const afterImport = harness.onChanged.mock.calls.length;
    expect(afterImport).toBeGreaterThan(0);

    // Nothing new in the folder: further polls must stay silent so the renderer
    // and the tray are not rebuilt every few seconds.
    await harness.settleAndScan();
    await harness.settleAndScan();
    expect(harness.onChanged).toHaveBeenCalledTimes(afterImport);
  });

  it("forgets a removed folder and summarizes state without paths", async () => {
    const harness = await createHarness({
      entries: { "invoice.pdf": { size: 120, mtimeMs: 10 } },
    });
    const snapshot = await harness.service.add("/Users/keeper/Scans");
    expect(harness.service.summary()).toEqual({
      total: 1,
      watching: 1,
      attention: 0,
    });

    await harness.service.remove(snapshot.folders[0]!.id);
    expect(harness.service.snapshot().folders).toEqual([]);
    expect(harness.service.summary()).toEqual({
      total: 0,
      watching: 0,
      attention: 0,
    });
  });
});
