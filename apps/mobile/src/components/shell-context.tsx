import { createContext, useContext } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { HomeTabParamList } from "../../App";

/** What sits above every shell screen, for keyboard avoidance. */
export const SHELL_HEADER_HEIGHT = 56;

/** The tab bar's own height, above the home indicator. */
export const SHELL_TAB_BAR_HEIGHT = 56;

export type Shell = {
  active: keyof HomeTabParamList;
  setActive: (route: keyof HomeTabParamList) => void;
  openDrawer: () => void;
  closeDrawer: () => void;
  drawerOpen: boolean;
  openOmnibar: () => void;
  omnibarOpen: boolean;
  closeOmnibar: () => void;
  /**
   * Whether the tab bar is under the screen. It steps aside while a list is in
   * selection mode, where the bulk action bar takes the bottom edge, and while
   * Android's keyboard is up, which would otherwise lift it over the composer.
   */
  tabBarVisible: boolean;
};

export const ShellContext = createContext<Shell | null>(null);

/** Is this screen a primary destination, inside the header and drawer? */
export function useInShell() {
  return useContext(ShellContext) !== null;
}

export function useShell() {
  const shell = useContext(ShellContext);
  if (!shell) throw new Error("useShell must be used inside ShellProvider");
  return shell;
}

/**
 * The bottom safe-area inset a bar pinned to the bottom of a screen has to clear.
 * Under the tab bar that is nothing: the tab bar already sits over the home
 * indicator. A sheet is a modal over everything and reads the real inset instead.
 */
export function useBottomInset() {
  const shell = useContext(ShellContext);
  const insets = useSafeAreaInsets();
  return shell?.tabBarVisible ? 0 : insets.bottom;
}
