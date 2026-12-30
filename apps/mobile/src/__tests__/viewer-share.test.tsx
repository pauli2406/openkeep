import { cleanup, fireEvent, waitFor } from "@testing-library/react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { DocumentViewer } from "../components/DocumentViewer";
import { purgeExports } from "../lib";
import { renderThemed } from "./render";

beforeEach(() => jest.clearAllMocks());
afterEach(cleanup);

const file = { ok: true, arrayBuffer: async () => new ArrayBuffer(4) } as Response;
const PREVIEW = "file:///cache/exports/openkeep-preview-d-1.pdf";

function viewer(mimeType: string, response: Promise<Response>) {
  return renderThemed(
    <DocumentViewer
      documentId="d-1"
      mimeType={mimeType}
      searchablePdfAvailable={false}
      authFetch={() => response}
    />,
  );
}

it("shares an iPhone photo under a name other apps recognise, from the folder that is purged", async () => {
  const screen = await viewer("image/heic", Promise.resolve(file));

  await fireEvent.press(screen.getByText("Share to open"));

  await waitFor(() =>
    expect(Sharing.shareAsync).toHaveBeenCalledWith("file:///cache/exports/openkeep-share-d-1.heic"),
  );
});

it("deletes the preview it downloaded when it closes", async () => {
  const screen = await viewer("application/pdf", Promise.resolve(file));
  await waitFor(() =>
    expect(FileSystem.writeAsStringAsync).toHaveBeenCalledWith(
      PREVIEW,
      expect.anything(),
      expect.anything(),
    ),
  );
  expect(FileSystem.deleteAsync).not.toHaveBeenCalled();

  await screen.unmount();

  expect(FileSystem.deleteAsync).toHaveBeenCalledWith(PREVIEW, { idempotent: true });
});

it("deletes a preview that arrives after it closed", async () => {
  let arrive!: (response: Response) => void;
  const screen = await viewer(
    "application/pdf",
    new Promise((resolve) => {
      arrive = resolve;
    }),
  );
  await screen.unmount();
  expect(FileSystem.deleteAsync).not.toHaveBeenCalled();

  arrive(file);

  await waitFor(() =>
    expect(FileSystem.deleteAsync).toHaveBeenCalledWith(PREVIEW, { idempotent: true }),
  );
});

it("purges what earlier releases left in the cache directory, and nothing else there", async () => {
  jest
    .mocked(FileSystem.readDirectoryAsync)
    .mockResolvedValueOnce(["openkeep-preview-d-1.pdf", "openkeep-share-d-2", "openkeep-scan-1.pdf"]);

  await purgeExports();

  expect(jest.mocked(FileSystem.deleteAsync).mock.calls.map(([uri]) => uri)).toEqual([
    "file:///cache/exports/",
    "file:///cache/openkeep-preview-d-1.pdf",
    "file:///cache/openkeep-share-d-2",
  ]);
});
