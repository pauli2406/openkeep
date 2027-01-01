import { act, screen, waitFor } from "@testing-library/react-native";
import * as FileSystem from "expo-file-system/legacy";
import type { ReactNode } from "react";
import { Text } from "react-native";
import { AuthFrame } from "../screens/AuthFrame";
import { ShareIntakeRouter, sharedFilesOf } from "../share-intake";
import { renderThemed } from "./render";

const mockNavigate = jest.fn();

jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useNavigation: () => ({ navigate: mockNavigate }),
}));

// The mocked library exposes its context so a test can hand the app a share.
const { __ShareIntentContext: ShareContext } = jest.requireMock("expo-share-intent") as {
  __ShareIntentContext: React.Context<unknown>;
};

function shareOf(files: Array<{ path: string; fileName: string; mimeType: string; size: number | null }> | null, text: string | null = null) {
  const reset = jest.fn();
  return {
    value: {
      isReady: true,
      hasShareIntent: Boolean(files?.length || text),
      shareIntent: { files, text, webUrl: null, type: files ? "file" : "text" },
      resetShareIntent: reset,
      error: null,
    },
    reset,
  };
}

function withShare(value: unknown, children: ReactNode) {
  return <ShareContext.Provider value={value}>{children}</ShareContext.Provider>;
}

const PDF = { path: "file:///group/Rechnung.pdf", fileName: "Rechnung.pdf", mimeType: "application/pdf", size: 4096 };
const PHOTO = { path: "/group/IMG_0001.HEIC", fileName: "IMG_0001.HEIC", mimeType: "image/heic", size: null };

beforeEach(() => {
  mockNavigate.mockReset();
  jest.mocked(FileSystem.copyAsync).mockClear();
});

describe("sharedFilesOf", () => {
  it("reads a share as the picker's files, with a bare path made a file URI", () => {
    expect(sharedFilesOf(shareOf([PDF, PHOTO]).value.shareIntent as never)).toEqual([
      { uri: "file:///group/Rechnung.pdf", name: "Rechnung.pdf", mimeType: "application/pdf", size: 4096 },
      { uri: "file:///group/IMG_0001.HEIC", name: "IMG_0001.HEIC", mimeType: "image/heic", size: null },
    ]);
  });

  it("finds nothing to import in shared text or a link", () => {
    expect(sharedFilesOf(shareOf(null, "https://example.com").value.shareIntent as never)).toEqual([]);
  });
});

describe("ShareIntakeRouter", () => {
  it("copies the shared files out of the extension's container and opens import with them", async () => {
    const share = shareOf([PDF, PHOTO]);
    await renderThemed(withShare(share.value, <ShareIntakeRouter />));

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    const [route, params] = mockNavigate.mock.calls[0];
    expect(route).toBe("Scan");
    expect(params.shared.files).toHaveLength(2);
    expect(params.shared.files[0]).toMatchObject({
      name: "Rechnung.pdf",
      uri: expect.stringMatching(/^file:\/\/\/cache\/shared\/\d+\/0-Rechnung\.pdf$/),
    });
    expect(FileSystem.copyAsync).toHaveBeenCalledWith({
      from: "file:///group/Rechnung.pdf",
      to: params.shared.files[0].uri,
    });
    expect(share.reset).toHaveBeenCalled();
  });

  it("drops a share with nothing to import", async () => {
    const share = shareOf(null, "Hello");
    await renderThemed(withShare(share.value, <ShareIntakeRouter />));

    await act(async () => {});
    expect(share.reset).toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});

describe("the connect screen", () => {
  it("says a share is waiting for a session", async () => {
    await renderThemed(
      withShare(
        shareOf([PDF, PHOTO]).value,
        <AuthFrame title="Sign in">
          <Text>form</Text>
        </AuthFrame>,
      ),
    );
    expect(screen.getByText("2 shared files are waiting. Sign in and they open in import.")).toBeTruthy();
  });

  it("says nothing when nothing was shared", async () => {
    await renderThemed(
      <AuthFrame title="Sign in">
        <Text>form</Text>
      </AuthFrame>,
    );
    expect(screen.queryByText(/shared file/)).toBeNull();
  });
});
