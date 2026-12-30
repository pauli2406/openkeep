import { rm } from "node:fs/promises";
import path from "node:path";
import type { CredentialCipher } from "../storage/types";
import { SecureStorageUnavailableError } from "../storage/safe-storage-cipher";
import { createOfflineApiHandler } from "./offline-api";
import { createOfflineCacheStore, type OfflineCacheStore } from "./offline-cache-store";
import { createOfflineReadThrough } from "./read-through";

type OpenCache = {
  handleApi: ReturnType<typeof createOfflineApiHandler>;
  readThrough: ReturnType<typeof createOfflineReadThrough>;
};

/**
 * One offline cache per profile, opened lazily. A cache that cannot open —
 * most likely no secure keyring — stays disabled for the session: online
 * behavior is identical either way, so this only ever reports.
 *
 * Everything that reads or writes a copy looks its store up here on each use.
 * A profile's protocol handler outlives its store when the profile is pointed
 * at another server, so holding on to one would write into a deleted copy.
 */
export function createOfflineCaches({
  rootDirectory,
  credentialCipher,
  reportError,
}: {
  rootDirectory: string;
  credentialCipher: CredentialCipher;
  reportError: (message: string, error: unknown) => void;
}) {
  const opening = new Map<string, Promise<OfflineCacheStore | null>>();
  const open = new Map<string, OpenCache>();
  const forgetting = new Map<string, Promise<void>>();

  function directoryFor(profileId: string) {
    return path.join(rootDirectory, profileId);
  }

  async function openStore(profileId: string) {
    await forgetting.get(profileId);
    const store = createOfflineCacheStore({
      rootDirectory: directoryFor(profileId),
      credentialCipher,
    });
    await store.open();
    return store;
  }

  function storeFor(profileId: string): Promise<OfflineCacheStore | null> {
    const known = opening.get(profileId);
    if (known) return known;
    const next = openStore(profileId).catch((error: unknown) => {
      reportError(
        error instanceof SecureStorageUnavailableError
          ? "The offline cache stays disabled: no secure operating-system store."
          : "The offline cache could not be opened.",
        error,
      );
      return null;
    });
    opening.set(profileId, next);
    void next.then((store) => {
      // Forgotten while it was opening: `forget` closes it.
      if (!store || opening.get(profileId) !== next) return;
      open.set(profileId, {
        handleApi: createOfflineApiHandler({ store }),
        readThrough: createOfflineReadThrough({
          store,
          // A copy still running when its cache is forgotten fails on purpose.
          reportError: (message, error) => {
            if (opening.get(profileId) === next) reportError(message, error);
          },
        }),
      });
    });
    return next;
  }

  return {
    storeFor,

    apiHandler: (profileId: string) => open.get(profileId)?.handleApi ?? null,

    /**
     * The protocol observer is synchronous, but a cache opens asynchronously.
     * Until it is open (or when it is disabled) responses pass through
     * untouched.
     */
    observe(
      profileId: string,
      method: string,
      pathname: string,
      response: Response,
    ): Response {
      return (
        open.get(profileId)?.readThrough.observe(method, pathname, response) ??
        response
      );
    },

    /**
     * Deletes a profile's entire offline cache directory. Called when the
     * profile itself dies — removal, a repoint to a different server, or
     * credentials the archive rejected. Sign-out must NOT come here: the
     * profile is remembered and its copy is waiting for the next sign-in.
     */
    forget(profileId: string): Promise<void> {
      const previous = opening.get(profileId);
      const earlier = forgetting.get(profileId);
      opening.delete(profileId);
      open.delete(profileId);
      const run = (async () => {
        await earlier;
        await (await previous)?.close();
        await rm(directoryFor(profileId), { recursive: true, force: true }).catch(
          (error: unknown) =>
            reportError("An offline cache directory could not be deleted.", error),
        );
      })();
      forgetting.set(profileId, run);
      return run.finally(() => {
        if (forgetting.get(profileId) === run) forgetting.delete(profileId);
      });
    },

    async idle() {
      await Promise.all(forgetting.values());
      for (const pending of opening.values()) {
        await (await pending)?.idle();
      }
    },
  };
}
