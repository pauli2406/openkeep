import { existsSync, promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CredentialCipher } from "../storage/types";
import { createOfflineCaches } from "./offline-caches";

const PROFILE = "11111111-1111-4111-8111-111111111111";
const DOC = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const cipher: CredentialCipher = {
  encrypt: (plaintext) => Buffer.from(plaintext),
  decrypt: (ciphertext) => Buffer.from(ciphertext).toString(),
};

let rootDirectory: string;
beforeEach(async () => {
  rootDirectory = await fs.mkdtemp(path.join(tmpdir(), "openkeep-caches-"));
});
afterEach(() => fs.rm(rootDirectory, { recursive: true, force: true }));

function documentResponse(title: string) {
  return new Response(JSON.stringify({ id: DOC, title }), { status: 200 });
}

describe("offline caches", () => {
  it("caches for the new server after a profile was pointed at another one", async () => {
    const reportError = vi.fn();
    const caches = createOfflineCaches({ rootDirectory, credentialCipher: cipher, reportError });
    await caches.storeFor(PROFILE);
    // The protocol handler of a profile is registered once and keeps this.
    const observe = (response: Response) =>
      caches.observe(PROFILE, "GET", `/api/documents/${DOC}`, response);

    observe(documentResponse("Old server"));
    await caches.idle();
    await caches.forget(PROFILE);
    expect(existsSync(path.join(rootDirectory, PROFILE))).toBe(false);

    await caches.storeFor(PROFILE);
    observe(documentResponse("New server"));
    await vi.waitFor(async () => {
      const store = await caches.storeFor(PROFILE);
      expect(store!.listColumns().map((row) => row.title)).toEqual(["New server"]);
    });
    await caches.idle();

    const restarted = createOfflineCaches({ rootDirectory, credentialCipher: cipher, reportError });
    const reopened = await restarted.storeFor(PROFILE);
    await expect(reopened!.loadRecord(DOC)).resolves.toMatchObject({
      document: { title: "New server" },
    });
    expect(reportError).not.toHaveBeenCalled();
  });

  it("writes nothing for a response that finishes after the copy was forgotten", async () => {
    const reportError = vi.fn();
    const caches = createOfflineCaches({ rootDirectory, credentialCipher: cipher, reportError });
    await caches.storeFor(PROFILE);
    let finish!: () => void;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        finish = () => {
          controller.enqueue(Buffer.from(JSON.stringify({ id: DOC, title: "Late" })));
          controller.close();
        };
      },
    });
    const seen = caches.observe(PROFILE, "GET", `/api/documents/${DOC}`, new Response(body));
    await caches.forget(PROFILE);
    const store = await caches.storeFor(PROFILE);
    finish();
    await seen.text();
    await caches.idle();
    expect(store!.listColumns()).toEqual([]);
    expect(await fs.readdir(path.join(rootDirectory, PROFILE, "records"))).toEqual([]);
    // Let the late copy settle: it fails on purpose and is no error to report.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(reportError).not.toHaveBeenCalled();
  });

  it("is idle only once a running deletion is done", async () => {
    const caches = createOfflineCaches({
      rootDirectory,
      credentialCipher: cipher,
      reportError: vi.fn(),
    });
    await caches.storeFor(PROFILE);

    void caches.forget(PROFILE);
    await caches.idle();

    expect(existsSync(path.join(rootDirectory, PROFILE))).toBe(false);
  });

  it("opens a fresh copy only after a running deletion is done", async () => {
    const caches = createOfflineCaches({
      rootDirectory,
      credentialCipher: cipher,
      reportError: vi.fn(),
    });
    await caches.storeFor(PROFILE);
    const forgotten = caches.forget(PROFILE);
    const store = await caches.storeFor(PROFILE);
    await forgotten;
    await expect(store!.upsertDocument({ id: DOC, title: "Kept" })).resolves.toBe(DOC);
  });
});
