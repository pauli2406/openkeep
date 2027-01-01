import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import * as FileSystem from "expo-file-system/legacy";
import {
  ShareIntentProvider,
  useShareIntentContext,
  type ShareIntent,
} from "expo-share-intent";
import { useEffect, useRef, type ReactNode } from "react";
import { Platform } from "react-native";
import type { AppStackParamList } from "../App";
import type { PickedFile } from "./api/import";

/** What the share sheet handed over, on its way to the import screen. */
export type SharedImport = {
  /** A fresh id per share, so sharing the same file twice imports it twice. */
  id: string;
  files: PickedFile[];
};

/**
 * Receives files from other apps' share sheets. It sits at the top of the tree
 * so a share that cold-starts the app is not missed, and it keeps the share
 * across a trip to the background, since signing in or unlocking the app can
 * mean leaving it for a password manager or Face ID first.
 */
export function ShareIntakeProvider({ children }: { children: ReactNode }) {
  return (
    <ShareIntentProvider
      options={{ resetOnBackground: false, disabled: Platform.OS === "web" }}
    >
      {children}
    </ShareIntentProvider>
  );
}

function asFileUri(path: string) {
  return path.startsWith("/") ? `file://${path}` : path;
}

/** The shared files, as the import screen's picker would have returned them. Text and links are not imports. */
export function sharedFilesOf(intent: ShareIntent | null | undefined): PickedFile[] {
  return (intent?.files ?? [])
    .filter((file) => Boolean(file.path))
    .map((file, index) => ({
      uri: asFileUri(file.path),
      name: file.fileName || `shared-${index + 1}`,
      mimeType: file.mimeType || null,
      size: file.size ?? null,
    }));
}

/** How many shared files are waiting for a session to import into. */
export function usePendingShareCount() {
  const share = useShareIntentContext();
  return share.hasShareIntent ? sharedFilesOf(share.shareIntent).length : 0;
}

function safeName(name: string) {
  return name.replace(/[^\w.\- ]+/g, "_");
}

/**
 * The share extension leaves its copies in the shared app-group container, and
 * clearing the share hands that container back. The import keeps its own copies.
 */
async function copyIntoCache(files: PickedFile[]): Promise<PickedFile[]> {
  const base = `${FileSystem.cacheDirectory ?? FileSystem.documentDirectory}shared/${Date.now()}/`;
  try {
    await FileSystem.makeDirectoryAsync(base, { intermediates: true });
  } catch {
    return files;
  }
  return Promise.all(
    files.map(async (file, index) => {
      const to = `${base}${index}-${safeName(file.name)}`;
      try {
        await FileSystem.copyAsync({ from: file.uri, to });
        return { ...file, uri: to };
      } catch {
        return file;
      }
    }),
  );
}

/**
 * Hands a share to the import screen. Mounted only inside a session: before
 * sign-in there is no archive to import into, so the share waits, and the
 * connect screen says so.
 */
export function ShareIntakeRouter() {
  const share = useShareIntentContext();
  const navigation = useNavigation<NativeStackNavigationProp<AppStackParamList>>();
  const handling = useRef(false);

  useEffect(() => {
    if (!share.hasShareIntent || handling.current) return;
    const files = sharedFilesOf(share.shareIntent);
    if (files.length === 0) {
      share.resetShareIntent();
      return;
    }
    handling.current = true;
    void copyIntoCache(files)
      .then((copies) => {
        navigation.navigate("Scan", {
          shared: { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, files: copies },
        });
        share.resetShareIntent();
      })
      .finally(() => {
        handling.current = false;
      });
  }, [share, navigation]);

  return null;
}
