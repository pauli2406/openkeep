/**
 * Handing an encrypted document's bytes to something that can only open a file.
 *
 * `react-native-pdf` and the OS file viewer take a URI, not a buffer, so an
 * encrypted copy has to be written out in the clear before it can be shown.
 * Stating that plainly beats implying the bytes never touch disk: they do, for
 * as long as the document is open.
 *
 * What keeps that narrow is where and for how long. The plaintext copy goes to
 * the cache directory — evictable by the OS, excluded from backups — under a name
 * that is deleted when the last viewer closes, and again on the next launch by the
 * sweep below. The archive of record stays encrypted; this is a scratch copy.
 */
import type { OfflineFileSystem } from "./offline-file-cache";

export function createOfflineFileMaterializer({
  files,
  scratchDirectory,
}: {
  files: OfflineFileSystem;
  /** Cache directory, not the document directory: this is not archive data. */
  scratchDirectory: string;
}) {
  const scratchDir = `${scratchDirectory}openkeep-open`;
  const written = new Map<string, string>();
  /** How many viewers show a document: the detail screen can be open twice. */
  const viewers = new Map<string, number>();
  /** One step at a time per document, since all of them share one path. */
  const steps = new Map<string, Promise<unknown>>();

  function inOrder<T>(documentId: string, step: () => Promise<T>): Promise<T> {
    const run = (steps.get(documentId) ?? Promise.resolve()).then(step);
    const settled = run
      .catch(() => undefined)
      .then(() => {
        if (steps.get(documentId) === settled) steps.delete(documentId);
      });
    steps.set(documentId, settled);
    return run;
  }

  async function ensureDir() {
    await files.makeDirectory(scratchDir);
  }

  function pathFor(documentId: string, extension: string) {
    return `${scratchDir}/${documentId}${extension}`;
  }

  /** Called when a viewer opens. Every hold is answered by one `release`. */
  function hold(documentId: string) {
    viewers.set(documentId, (viewers.get(documentId) ?? 0) + 1);
  }

  /**
   * Writes the chunks out in order and returns the URI to open. Chunk-at-a-time
   * so a large PDF is never held whole in memory.
   *
   * Refuses once the viewer that asked has closed: a slow download would
   * otherwise leave a plaintext copy that nobody deletes.
   */
  function materialize({
    documentId,
    extension,
    chunks,
  }: {
    documentId: string;
    extension: string;
    chunks: Uint8Array[];
  }) {
    return inOrder(documentId, async () => {
      if (!viewers.has(documentId)) {
        throw new Error(`No viewer is open for document ${documentId}`);
      }
      await ensureDir();
      const uri = pathFor(documentId, extension);
      await files.delete(uri).catch(() => undefined);
      // Before the first byte: a write that fails half way leaves a file too.
      written.set(documentId, uri);
      for (const [index, chunk] of chunks.entries()) {
        await files.appendBytes(uri, chunk, index === 0);
      }
      return uri;
    });
  }

  /** Called when a viewer closes; the plaintext copy must not outlive the last. */
  async function release(documentId: string) {
    const remaining = (viewers.get(documentId) ?? 0) - 1;
    if (remaining > 0) {
      viewers.set(documentId, remaining);
      return;
    }
    viewers.delete(documentId);
    await inOrder(documentId, async () => {
      const uri = written.get(documentId);
      if (!uri) {
        return;
      }
      written.delete(documentId);
      await files.delete(uri).catch(() => undefined);
    });
  }

  /**
   * Removes anything a previous run left behind — a crash or a kill skips the
   * release above, and a plaintext document should not survive that.
   */
  async function sweep() {
    await files.delete(scratchDir).catch(() => undefined);
    await ensureDir();
    written.clear();
  }

  return { scratchDir, hold, materialize, release, sweep };
}
