/**
 * The decrypted copy of an open document: there for as long as the screen is, gone
 * with it, and never handed on to the next visit, where nothing is behind the path.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, waitFor } from "@testing-library/react-native";
import * as FileSystem from "expo-file-system/legacy";
import { DocumentDetailScreen } from "../screens/DocumentDetailScreen";
import { testDocument, testRecord } from "./offline-test-doubles";
import { renderThemed } from "./render";

const mockEnsure = jest.fn();
const mockHold = jest.fn();
const mockRelease = jest.fn(async () => undefined);
const mockRecord = testRecord(testDocument());
const mockLoad = jest.fn(async () => mockRecord);
const mockListeners = new Set<() => void>();

jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useRoute: () => ({ params: { documentId: mockRecord.document.id } }),
  useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn(), setOptions: jest.fn() }),
}));
jest.mock("../auth", () => {
  const auth = {
    apiUrl: "https://archive.example.com",
    user: { id: "u-1" },
    isOfflineSession: true,
    authFetch: jest.fn(),
    streamFetch: jest.fn(),
  };
  return { useAuth: () => auth };
});
jest.mock("../offline-archive", () => ({
  // A new object on every render, as the provider hands out when any of it changes.
  useOfflineArchive: () => {
    const { useReducer, useEffect } = require("react");
    const [, update] = useReducer((count: number) => count + 1, 0);
    useEffect(() => {
      mockListeners.add(update);
      return () => void mockListeners.delete(update);
    }, []);
    return {
      shouldUseCache: true,
      isConnected: false,
      cacheSummary: { documentCount: 1, fileStorageBytes: 0, lastCachedAt: null, revision: "r" },
      loadCachedDocument: mockLoad,
      ensureCachedFile: mockEnsure,
      holdCachedFile: mockHold,
      releaseCachedFile: mockRelease,
      cacheOpenedDocument: jest.fn(),
    };
  },
}));

afterEach(cleanup);

it("keeps the file while the screen is open, and decrypts it anew on the next visit", async () => {
  // The app's own default: a query outlives its screen by minutes.
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
  let copies = 0;
  mockEnsure.mockImplementation(async () => `file:///cache/copy-${++copies}.pdf`);
  const visit = () =>
    renderThemed(
      <QueryClientProvider client={client}>
        <DocumentDetailScreen />
      </QueryClientProvider>,
    );

  const first = await visit();
  await waitFor(() =>
    expect(FileSystem.getInfoAsync).toHaveBeenCalledWith("file:///cache/copy-1.pdf"),
  );
  await act(async () => mockListeners.forEach((update) => update()));
  expect(mockRelease).not.toHaveBeenCalled();

  expect(mockHold).toHaveBeenCalledTimes(1);
  await first.unmount();
  expect(mockRelease).toHaveBeenCalledWith(mockRecord.document.id);

  await visit();
  await waitFor(() =>
    expect(FileSystem.getInfoAsync).toHaveBeenCalledWith("file:///cache/copy-2.pdf"),
  );
  await cleanup();
  client.clear();
});
