import { useQuery } from "@tanstack/react-query";
import { useEffect, useId } from "react";
import type { AuthFetch } from "../offline-file-cache";
import type { ArchiveDocument } from "../lib";
import { useOfflineArchive } from "../offline-archive";

/**
 * The document's file from the offline copy, as a path a viewer can open.
 *
 * The bytes are decrypted into the cache directory for as long as the caller is
 * mounted, and deleted when it unmounts, also when the viewer itself had the file
 * written. The path is therefore never carried over to a later mount: by then
 * there is nothing behind it.
 */
export function useCachedFile({
  authFetch,
  documentId,
  document,
  enabled,
}: {
  authFetch: AuthFetch;
  documentId: string;
  document: ArchiveDocument | undefined;
  enabled: boolean;
}) {
  const { cacheSummary, ensureCachedFile, holdCachedFile, releaseCachedFile } =
    useOfflineArchive();
  const mount = useId();

  const query = useQuery({
    queryKey: ["cached-file", documentId, mount, cacheSummary.revision],
    enabled: enabled && Boolean(document),
    queryFn: () => ensureCachedFile(authFetch, document!),
    gcTime: 0,
  });

  useEffect(() => {
    holdCachedFile(documentId);
    return () => {
      void releaseCachedFile(documentId);
    };
  }, [documentId, holdCachedFile, releaseCachedFile]);

  return { uri: query.data ?? null, isPending: enabled && query.isLoading };
}
