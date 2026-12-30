/**
 * What the app does when the offline copy will not open: retry instead of staying
 * broken until the next launch, keep reads answering, and start over only when the
 * file can never be decrypted again.
 */
import type { DB } from "@op-engineering/op-sqlite";
import { openEncryptedDatabase } from "../offline-database";
import {
  OfflineDatabaseOpenError,
  clearCachedDocumentRows,
  createOfflineMetadataStore,
  getCacheStats,
  offlineCacheOpenError,
  readCachedFileBytes,
  resetOfflineStores,
  setOfflineCacheScope,
} from "../offline-metadata-store";
import { createTestDatabase } from "./offline-test-doubles";

jest.mock("expo-secure-store", () => ({
  isAvailableAsync: async () => true,
  getItemAsync: async () => null,
  setItemAsync: async () => undefined,
}));
jest.mock("expo-crypto", () => ({
  getRandomBytes: (count: number) => new Uint8Array(count).fill(7),
}));

describe("a store whose database does not open", () => {
  it("lets go of the handle and tries again on the next call", async () => {
    const close = jest.fn();
    const good = createTestDatabase();
    const openDatabase = jest
      .fn()
      .mockResolvedValueOnce({
        ...good,
        execAsync: async () => {
          throw new Error("database is locked");
        },
        close,
      })
      .mockResolvedValue(good);
    const store = createOfflineMetadataStore({ openDatabase });

    await expect(store.getCacheStats()).rejects.toThrow(OfflineDatabaseOpenError);
    expect(close).toHaveBeenCalledTimes(1);
    expect(await store.getCacheStats()).toMatchObject({ documentCount: 0 });
  });

  it("answers the app with an empty copy and says why", async () => {
    // op-sqlite's stand-in under Jest throws on open.
    resetOfflineStores();
    setOfflineCacheScope("user--archive");

    expect(await getCacheStats()).toMatchObject({ documentCount: 0 });
    expect(await readCachedFileBytes("d-1")).toEqual([]);
    expect(offlineCacheOpenError()).toContain("op-sqlite is not available");

    // Deleting it is the exception: nothing was deleted.
    await expect(clearCachedDocumentRows()).rejects.toThrow("op-sqlite is not available");

    resetOfflineStores();
    expect(offlineCacheOpenError()).toBeNull();
  });
});

describe("opening the encrypted file", () => {
  const store = {
    isAvailableAsync: async () => true,
    getItemAsync: async () => null,
    setItemAsync: async () => undefined,
  };

  function handle(failure?: string) {
    return {
      execute: jest.fn(async () => {
        if (failure) throw new Error(failure);
        return { rows: [] };
      }),
      close: jest.fn(),
      delete: jest.fn(),
    };
  }

  function open(...handles: ReturnType<typeof handle>[]) {
    const openDatabase = jest.fn(() => handles.shift() as unknown as DB);
    return {
      openDatabase,
      result: openEncryptedDatabase({
        scope: "user--archive",
        store,
        randomBytes: (count) => new Uint8Array(count).fill(7),
        openDatabase,
      }),
    };
  }

  it("starts over when the file was sealed with a key this device never had", async () => {
    const sealed = handle("[op-sqlite] SQL prepare statement error: file is not a database");
    const { openDatabase, result } = open(sealed, handle());

    await result;

    expect(sealed.delete).toHaveBeenCalledTimes(1);
    expect(openDatabase).toHaveBeenCalledTimes(2);
  });

  it("does not touch the file while the keystore cannot answer", async () => {
    const openDatabase = jest.fn();

    await expect(
      openEncryptedDatabase({
        scope: "user--archive",
        store: {
          ...store,
          getItemAsync: async () => {
            throw new Error("User interaction is not allowed.");
          },
        },
        randomBytes: (count) => new Uint8Array(count).fill(7),
        openDatabase,
      }),
    ).rejects.toThrow("User interaction is not allowed.");

    expect(openDatabase).not.toHaveBeenCalled();
  });

  it("keeps the file on any other failure", async () => {
    const locked = handle("database is locked");
    const { result } = open(locked);

    await expect(result).rejects.toThrow("database is locked");

    expect(locked.delete).not.toHaveBeenCalled();
    expect(locked.close).toHaveBeenCalledTimes(1);
  });
});
