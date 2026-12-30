import { cleanup, fireEvent, waitFor } from "@testing-library/react-native";
import * as Sharing from "expo-sharing";
import { DocumentViewer } from "../components/DocumentViewer";
import { renderThemed } from "./render";

afterEach(cleanup);

it("shares an iPhone photo under a name other apps recognise", async () => {
  const screen = await renderThemed(
    <DocumentViewer
      documentId="d-1"
      mimeType="image/heic"
      searchablePdfAvailable={false}
      authFetch={async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) }) as Response}
    />,
  );

  await fireEvent.press(screen.getByText("Share to open"));

  await waitFor(() =>
    expect(Sharing.shareAsync).toHaveBeenCalledWith("file:///cache/openkeep-share-d-1.heic"),
  );
});
