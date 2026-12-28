import { createServer, type Server } from "http";
import type { AddressInfo } from "net";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ObjectStorageService } from "../src/common/storage/storage.service";

describe("ObjectStorageService", () => {
  let server: Server;
  let storage: ObjectStorageService;

  beforeEach(async () => {
    // Never answers, or stops in the middle of the body.
    server = createServer((request, response) => {
      if (request.url?.startsWith("/documents/partial")) {
        response.writeHead(200, { "Content-Length": 100 });
        response.write("first bytes");
      }
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const config: Record<string, unknown> = {
      MINIO_ENDPOINT: "127.0.0.1",
      MINIO_PORT: (server.address() as AddressInfo).port,
      MINIO_USE_SSL: false,
      MINIO_ACCESS_KEY: "key",
      MINIO_SECRET_KEY: "secret",
      MINIO_BUCKET: "documents",
    };
    storage = new ObjectStorageService({ get: (key: string) => config[key] } as never);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await storage.onModuleDestroy();
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  });

  it("gives up on storage that never answers instead of holding a lock forever", async () => {
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => timeout(50));

    await expect(storage.objectExists("key")).rejects.toThrow();
    await expect(storage.uploadBuffer("key", Buffer.from("x"), "text/plain")).rejects.toThrow();
    await expect(storage.deleteObject("key")).rejects.toThrow();
    await expect(storage.downloadToBuffer("key")).rejects.toThrow();
    await expect(storage.downloadToBuffer("partial")).rejects.toThrow();
  }, 5_000);
});
