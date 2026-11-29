import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import * as LocalAuthentication from "expo-local-authentication";
import { AppState, Text, type AppStateStatus } from "react-native";
import {
  APP_LOCK_STORAGE_KEY,
  AppLockOverlay,
  AppLockProvider,
  LockProtected,
  RELOCK_AFTER_MS,
  shouldRelock,
  useAppLock,
} from "../app-lock";
import { FullScreenModal } from "../components/ui";
import { renderThemed } from "./render";

const auth = jest.mocked(LocalAuthentication);

let appStateListener: ((state: AppStateStatus) => void) | null = null;
let now = 1_000_000;

beforeEach(() => {
  appStateListener = null;
  now = 1_000_000;
  jest.spyOn(Date, "now").mockImplementation(() => now);
  jest.spyOn(AppState, "addEventListener").mockImplementation(((
    _event: string,
    listener: (state: AppStateStatus) => void,
  ) => {
    appStateListener = listener;
    return { remove: () => {} };
  }) as never);
  Object.defineProperty(AppState, "currentState", { value: "active", configurable: true });
  auth.getEnrolledLevelAsync.mockResolvedValue(LocalAuthentication.SecurityLevel.BIOMETRIC_STRONG);
  auth.supportedAuthenticationTypesAsync.mockResolvedValue([
    LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION,
  ]);
  auth.authenticateAsync.mockReset();
  auth.authenticateAsync.mockResolvedValue({ success: true });
});

afterEach(() => {
  jest.restoreAllMocks();
});

/** What the archive would show; the test asserts whether the lock hides it. */
function Archive() {
  const lock = useAppLock();
  return (
    <>
      <Text>Archive</Text>
      <Text testID="state">{`${lock.enabled ? "on" : "off"}/${lock.locked ? "locked" : "open"}`}</Text>
      <AppLockOverlay />
    </>
  );
}

async function launch(stored: "on" | "off" | null) {
  // `renderThemed` clears storage before it seeds the appearance, so the lock's
  // own setting is written once that has happened, before the provider mounts.
  const result = await renderThemed(<Text>booting</Text>);
  if (stored) await AsyncStorage.setItem(APP_LOCK_STORAGE_KEY, stored);
  await act(async () =>
    result.rerender(
      <AppLockProvider>
        <Archive />
      </AppLockProvider>,
    ),
  );
  await waitFor(() => expect(screen.getByTestId("state", { includeHiddenElements: true })).toBeTruthy());
  return result;
}

/** The shield hides the archive from accessibility too, so the probe is read regardless. */
function stateText() {
  return screen.getByTestId("state", { includeHiddenElements: true }).props.children;
}

async function moveTo(state: AppStateStatus) {
  await act(async () => appStateListener?.(state));
}

describe("shouldRelock", () => {
  it("asks again only after a minute away", () => {
    expect(shouldRelock(null, 5_000)).toBe(false);
    expect(shouldRelock(0, RELOCK_AFTER_MS - 1)).toBe(false);
    expect(shouldRelock(0, RELOCK_AFTER_MS)).toBe(true);
  });
});

describe("AppLockProvider", () => {
  it("is off until it is turned on", async () => {
    await launch(null);
    expect(stateText()).toBe("off/open");
    expect(screen.queryByTestId("app-lock-shield")).toBeNull();
    expect(auth.authenticateAsync).not.toHaveBeenCalled();
  });

  it("locks on launch and asks by itself, with the passcode as the fallback", async () => {
    auth.authenticateAsync.mockResolvedValueOnce({ success: false, error: "user_cancel" });
    await launch("on");

    await waitFor(() => expect(auth.authenticateAsync).toHaveBeenCalledTimes(1));
    expect(auth.authenticateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ promptMessage: "Unlock OpenKeep", disableDeviceFallback: false }),
    );
    // Cancelled: the archive stays covered, and asking again is the user's call.
    expect(screen.getByText("OpenKeep is locked")).toBeTruthy();
    expect(stateText()).toBe("on/locked");

    await act(async () => {
      await fireEvent.press(screen.getByRole("button", { name: "Unlock with Face ID" }));
    });
    await waitFor(() => expect(stateText()).toBe("on/open"));
    expect(screen.queryByText("OpenKeep is locked")).toBeNull();
  });

  it("does not lock a phone that has nothing left to unlock it with", async () => {
    auth.getEnrolledLevelAsync.mockResolvedValue(LocalAuthentication.SecurityLevel.NONE);
    await launch("on");
    expect(stateText()).toBe("on/open");
    expect(auth.authenticateAsync).not.toHaveBeenCalled();
  });

  it("asks again after a minute in the background, not after a moment", async () => {
    await launch("on");
    await waitFor(() => expect(stateText()).toBe("on/open"));
    auth.authenticateAsync.mockClear();

    await moveTo("background");
    now += RELOCK_AFTER_MS - 1_000;
    await moveTo("active");
    expect(stateText()).toBe("on/open");
    expect(auth.authenticateAsync).not.toHaveBeenCalled();

    await moveTo("background");
    now += RELOCK_AFTER_MS;
    auth.authenticateAsync.mockResolvedValueOnce({ success: false, error: "user_cancel" });
    await moveTo("active");
    await waitFor(() => expect(auth.authenticateAsync).toHaveBeenCalledTimes(1));
    expect(stateText()).toBe("on/locked");
  });

  it("covers the archive for the app switcher while it leaves the foreground", async () => {
    await launch("on");
    await waitFor(() => expect(stateText()).toBe("on/open"));

    await moveTo("inactive");
    // Covered, but not locked: coming straight back does not ask.
    expect(screen.getByTestId("app-lock-shield")).toBeTruthy();
    expect(stateText()).toBe("on/open");
    expect(screen.queryByText("OpenKeep is locked")).toBeNull();

    await moveTo("active");
    expect(stateText()).toBe("on/open");
    expect(screen.queryByTestId("app-lock-shield")).toBeNull();
  });

  it("asks before it turns the lock on, and keeps it off when that fails", async () => {
    await launch(null);
    let api: ReturnType<typeof useAppLock> | null = null;
    function Grab() {
      api = useAppLock();
      return null;
    }
    await act(async () =>
      screen.rerender(
        <AppLockProvider>
          <Archive />
          <Grab />
        </AppLockProvider>,
      ),
    );
    await waitFor(() => expect(api?.isReady).toBe(true));

    auth.authenticateAsync.mockResolvedValueOnce({ success: false, error: "user_cancel" });
    await act(async () => {
      await expect(api!.setEnabled(true, "Turn on the app lock")).resolves.toBe(false);
    });
    expect(await AsyncStorage.getItem(APP_LOCK_STORAGE_KEY)).toBeNull();

    await act(async () => {
      await expect(api!.setEnabled(true, "Turn on the app lock")).resolves.toBe(true);
    });
    expect(auth.authenticateAsync).toHaveBeenLastCalledWith(
      expect.objectContaining({ promptMessage: "Turn on the app lock" }),
    );
    expect(await AsyncStorage.getItem(APP_LOCK_STORAGE_KEY)).toBe("on");
    // Turning it on is proof enough: the archive does not lock right away.
    expect(stateText()).toBe("on/open");

    await act(async () => {
      await expect(api!.setEnabled(false, "Turn off the app lock")).resolves.toBe(true);
    });
    expect(auth.authenticateAsync).toHaveBeenLastCalledWith(
      expect.objectContaining({ promptMessage: "Turn off the app lock" }),
    );
    expect(await AsyncStorage.getItem(APP_LOCK_STORAGE_KEY)).toBe("off");
  });

  it("takes the archive out of the accessibility tree while the shield is up", async () => {
    auth.authenticateAsync.mockResolvedValue({ success: false, error: "user_cancel" });
    const result = await renderThemed(<Text>booting</Text>);
    await AsyncStorage.setItem(APP_LOCK_STORAGE_KEY, "on");
    await act(async () =>
      result.rerender(
        <AppLockProvider>
          <LockProtected>
            <Text>Kontoauszug</Text>
          </LockProtected>
          <AppLockOverlay />
        </AppLockProvider>,
      ),
    );
    await waitFor(() => expect(screen.getByText("OpenKeep is locked")).toBeTruthy());

    const content = screen.getByTestId("app-lock-protected", { includeHiddenElements: true });
    // TalkBack honours the first, VoiceOver the second.
    expect(content.props.importantForAccessibility).toBe("no-hide-descendants");
    expect(content.props.accessibilityElementsHidden).toBe(true);
    expect(screen.queryByText("Kontoauszug")).toBeNull();

    auth.authenticateAsync.mockResolvedValueOnce({ success: true });
    await act(async () => {
      await fireEvent.press(screen.getByRole("button", { name: "Unlock with Face ID" }));
    });
    await waitFor(() => expect(screen.getByText("Kontoauszug")).toBeTruthy());
    expect(screen.getByTestId("app-lock-protected").props.importantForAccessibility).toBe("auto");
  });

  it("opens again by itself once the passcode is gone, rather than locking for good", async () => {
    await launch("on");
    await waitFor(() => expect(stateText()).toBe("on/open"));

    await moveTo("background");
    now += RELOCK_AFTER_MS;
    auth.getEnrolledLevelAsync.mockResolvedValue(LocalAuthentication.SecurityLevel.NONE);
    auth.authenticateAsync.mockClear();
    await moveTo("active");

    await waitFor(() => expect(screen.queryByTestId("app-lock-shield")).toBeNull());
    expect(stateText()).toBe("on/open");
    expect(auth.authenticateAsync).not.toHaveBeenCalled();
  });

  it("applies once a passcode is set up while the app is running", async () => {
    auth.getEnrolledLevelAsync.mockResolvedValue(LocalAuthentication.SecurityLevel.NONE);
    await launch("on");
    expect(stateText()).toBe("on/open");

    await moveTo("background");
    now += RELOCK_AFTER_MS;
    auth.getEnrolledLevelAsync.mockResolvedValue(LocalAuthentication.SecurityLevel.SECRET);
    auth.authenticateAsync.mockResolvedValue({ success: false, error: "user_cancel" });
    await moveTo("active");

    await waitFor(() => expect(stateText()).toBe("on/locked"));
    expect(screen.getByRole("button", { name: "Unlock with the device passcode" })).toBeTruthy();
  });

  it("draws the lock inside an open full-screen sheet as well", async () => {
    auth.authenticateAsync.mockResolvedValue({ success: false, error: "user_cancel" });
    const result = await renderThemed(<Text>booting</Text>);
    await AsyncStorage.setItem(APP_LOCK_STORAGE_KEY, "on");
    await act(async () =>
      result.rerender(
        <AppLockProvider>
          <FullScreenModal onRequestClose={() => {}}>
            <Text>Sheet content</Text>
          </FullScreenModal>
        </AppLockProvider>,
      ),
    );
    await waitFor(() => expect(screen.getByText("OpenKeep is locked")).toBeTruthy());
  });
});
