import AsyncStorage from "@react-native-async-storage/async-storage";
import * as LocalAuthentication from "expo-local-authentication";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AppState, Image, Pressable, StyleSheet, Text, View, type AppStateStatus } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useI18n } from "./i18n";
import { createThemedStyles, radii, useColors } from "./theme";
import { text } from "./typography";

/**
 * A device setting, not an account one: it stays when you sign out, so the next
 * person to sign in on this phone finds it as it was.
 */
export const APP_LOCK_STORAGE_KEY = "openkeep.app-lock";

/**
 * How long the app may spend in the background before it asks again. Sharing a
 * file out or answering a message should not cost a Face ID scan; putting the
 * phone down should.
 */
export const RELOCK_AFTER_MS = 60_000;

export type UnlockMethod = "faceId" | "touchId" | "biometrics" | "passcode";

export type AppLock = {
  /** Whether the preference has been read; the app does not render content before. */
  isReady: boolean;
  enabled: boolean;
  /** This device can authenticate its owner at all: biometrics or at least a passcode. */
  available: boolean;
  method: UnlockMethod | null;
  locked: boolean;
  /** Content is hidden: locked, or the app is leaving the foreground with the lock on. */
  shielded: boolean;
  unlock: () => Promise<boolean>;
  /** Asks first in both directions, so the lock cannot be switched by someone else. */
  setEnabled: (enabled: boolean, prompt: string) => Promise<boolean>;
};

const NO_LOCK: AppLock = {
  isReady: true,
  enabled: false,
  available: false,
  method: null,
  locked: false,
  shielded: false,
  unlock: async () => true,
  setEnabled: async () => false,
};

const AppLockContext = createContext<AppLock>(NO_LOCK);

/** Whether coming back to the foreground has to ask again. */
export function shouldRelock(backgroundedAt: number | null, now: number) {
  return backgroundedAt !== null && now - backgroundedAt >= RELOCK_AFTER_MS;
}

async function detectMethod(): Promise<{ available: boolean; method: UnlockMethod | null }> {
  try {
    const level = await LocalAuthentication.getEnrolledLevelAsync();
    if (level === LocalAuthentication.SecurityLevel.NONE) {
      return { available: false, method: null };
    }
    if (level === LocalAuthentication.SecurityLevel.SECRET) {
      return { available: true, method: "passcode" };
    }
    const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
    if (types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)) {
      return { available: true, method: "faceId" };
    }
    if (types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) {
      return { available: true, method: "touchId" };
    }
    return { available: true, method: "biometrics" };
  } catch {
    // No native module, as in the browser build: there is nothing to lock with.
    return { available: false, method: null };
  }
}

async function authenticate(promptMessage: string, cancelLabel: string) {
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage,
      cancelLabel,
      // The passcode is the fallback when a face or finger is not recognised.
      disableDeviceFallback: false,
    });
    return result.success;
  } catch {
    return false;
  }
}

export function AppLockProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [isReady, setIsReady] = useState(false);
  const [enabled, setEnabledState] = useState(false);
  const [available, setAvailable] = useState(false);
  const [method, setMethod] = useState<UnlockMethod | null>(null);
  const [locked, setLocked] = useState(false);
  const [checking, setChecking] = useState(false);
  const [appState, setAppState] = useState<AppStateStatus>(AppState.currentState);
  const backgroundedAt = useRef<number | null>(null);
  const prompting = useRef(false);
  // Each lock asks once by itself; after a cancel the button asks again.
  const autoPrompted = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [stored, detected] = await Promise.all([
        AsyncStorage.getItem(APP_LOCK_STORAGE_KEY).catch(() => null),
        detectMethod(),
      ]);
      if (cancelled) return;
      const isOn = stored === "on";
      setEnabledState(isOn);
      setAvailable(detected.available);
      setMethod(detected.method);
      // Without a way to authenticate, a lock could never open again. The setting
      // is kept, and applies once a passcode is back.
      setLocked(isOn && detected.available);
      setIsReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      setAppState(next);
      if (next === "background") {
        backgroundedAt.current = Date.now();
        return;
      }
      if (next !== "active") return;
      const away = backgroundedAt.current;
      backgroundedAt.current = null;
      if (!enabled) return;
      // The passcode may have been removed or set up while the app was away, so
      // what can unlock it is asked again before deciding. Until then the archive
      // stays covered if a lock is due.
      const due = shouldRelock(away, Date.now());
      if (due) setChecking(true);
      void detectMethod()
        .then((detected) => {
          setAvailable(detected.available);
          setMethod(detected.method);
          if (!detected.available) {
            // Nothing could open it any more.
            setLocked(false);
          } else if (due) {
            autoPrompted.current = false;
            setLocked(true);
          }
        })
        .finally(() => setChecking(false));
    });
    return () => subscription.remove();
  }, [enabled]);

  const unlock = useCallback(async () => {
    if (prompting.current) return false;
    prompting.current = true;
    try {
      const ok = await authenticate(t("appLock.prompt"), t("settings.cancel"));
      if (ok) setLocked(false);
      return ok;
    } finally {
      prompting.current = false;
    }
  }, [t]);

  // Ask as soon as the lock is showing and the app is in front: a prompt raised
  // from the background is cancelled by the system.
  useEffect(() => {
    if (!locked) {
      autoPrompted.current = false;
      return;
    }
    if (appState !== "active" || autoPrompted.current) return;
    autoPrompted.current = true;
    void unlock();
  }, [locked, appState, unlock]);

  const setEnabled = useCallback(
    async (next: boolean, prompt: string) => {
      if (next && !available) return false;
      if (prompting.current) return false;
      prompting.current = true;
      try {
        // With nothing left to authenticate with, the lock is not applied anyway,
        // and asking would keep a dead setting switched on for good.
        const ok = available ? await authenticate(prompt, t("settings.cancel")) : true;
        if (!ok) return false;
        await AsyncStorage.setItem(APP_LOCK_STORAGE_KEY, next ? "on" : "off");
        setEnabledState(next);
        return true;
      } finally {
        prompting.current = false;
      }
    },
    [available, t],
  );

  const value = useMemo<AppLock>(
    () => ({
      isReady,
      enabled,
      available,
      method,
      locked,
      // iOS takes the app switcher's snapshot as the app goes inactive, so the
      // shield has to be up by then.
      shielded: locked || checking || (enabled && available && appState !== "active"),
      unlock,
      setEnabled,
    }),
    [isReady, enabled, available, method, locked, checking, appState, unlock, setEnabled],
  );

  return <AppLockContext.Provider value={value}>{children}</AppLockContext.Provider>;
}

export function useAppLock() {
  return useContext(AppLockContext);
}

const METHOD_KEYS = {
  faceId: "appLock.method.faceId",
  touchId: "appLock.method.touchId",
  biometrics: "appLock.method.biometrics",
  passcode: "appLock.method.passcode",
} as const;

const METHOD_ICONS = {
  faceId: "face-recognition",
  touchId: "fingerprint",
  biometrics: "fingerprint",
  passcode: "dialpad",
} as const;

export function useUnlockMethodLabel() {
  const { t } = useI18n();
  const lock = useAppLock();
  return lock.method ? t(METHOD_KEYS[lock.method]) : null;
}

/**
 * Wraps what the lock protects. Covering it is not enough for a screen reader:
 * TalkBack and VoiceOver would still walk into the content under the shield, so
 * while it is up the content is taken out of the accessibility tree as well.
 */
export function LockProtected({ children }: { children: ReactNode }) {
  const { shielded } = useAppLock();
  return (
    <View
      testID="app-lock-protected"
      style={protectedStyle}
      importantForAccessibility={shielded ? "no-hide-descendants" : "auto"}
      accessibilityElementsHidden={shielded}
    >
      {children}
    </View>
  );
}

const protectedStyle = { flex: 1 } as const;

/**
 * What covers the archive while it is locked. Every modal renders one as well:
 * iOS presents one modal at a time, so a lock raised over an open sheet has to
 * be drawn inside that sheet.
 */
export function AppLockOverlay() {
  return useAppLock().shielded ? <LockScreen /> : null;
}

function LockScreen() {
  const lock = useAppLock();
  const styles = useStyles();
  const colors = useColors();
  const { t } = useI18n();
  const methodLabel = useUnlockMethodLabel();
  const label = methodLabel ? `${t("appLock.unlockWith")} ${methodLabel}` : t("appLock.unlock");

  return (
    <View testID="app-lock-shield" style={styles.root} accessibilityViewIsModal>
      <Image source={require("../assets/icon.png")} style={styles.mark} />
      {lock.locked ? (
        <>
          <Text style={styles.title} accessibilityRole="header">
            {t("appLock.locked")}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={() => void lock.unlock()}
            style={({ pressed }) => [styles.button, pressed ? styles.buttonPressed : null]}
          >
            <MaterialCommunityIcons
              name={METHOD_ICONS[lock.method ?? "passcode"] as never}
              size={18}
              color={colors.accentFillInk}
            />
            <Text style={styles.buttonText}>{label}</Text>
          </Pressable>
        </>
      ) : null}
    </View>
  );
}

const useStyles = createThemedStyles((c) => ({
  root: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 1000,
    alignItems: "center",
    justifyContent: "center",
    gap: 20,
    padding: 32,
    backgroundColor: c.app,
  },
  mark: {
    width: 64,
    height: 64,
    borderRadius: radii.xl,
  },
  title: {
    ...text.screenTitle,
    color: c.ink,
    textAlign: "center",
  },
  button: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 20,
    borderRadius: radii.lg,
    backgroundColor: c.accentFill,
  },
  buttonPressed: {
    opacity: 0.85,
  },
  buttonText: {
    ...text.bodyStrong,
    color: c.accentFillInk,
  },
}));
