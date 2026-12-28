import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { act, fireEvent, renderHook, screen } from "@testing-library/react-native";
import { useEffect, type ReactNode } from "react";
import { Keyboard, Platform, Text } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AppTabBar, ShellProvider } from "../components/shell";
import { useBottomInset } from "../components/shell-context";
import { SelectionModeProvider, useSelectionMode } from "../selection-mode";
import { renderThemed } from "./render";

let mockPendingReview = 0;

jest.mock("../auth", () => ({
  useAuth: () => ({ apiUrl: "https://archive.example.com", user: { id: "u-1" } }),
}));

jest.mock("../hooks/useDashboardInsights", () => ({
  useDashboardInsights: () => ({ data: { stats: { pendingReview: mockPendingReview } } }),
}));

jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useNavigation: () => ({ navigate: jest.fn() }),
}));

const ROUTES = ["Today", "Documents", "Review", "Taxes", "Chat", "Settings", "Profile"];

function tabBarProps(focused: string) {
  const parentNavigate = jest.fn();
  const navigation = {
    emit: jest.fn(() => ({ defaultPrevented: false })),
    navigate: jest.fn(),
    getParent: () => ({ navigate: parentNavigate }),
  };
  const state = {
    index: ROUTES.indexOf(focused),
    routeNames: ROUTES,
    routes: ROUTES.map((name) => ({ key: `${name}-key`, name })),
  };
  return {
    props: {
      state,
      navigation,
      insets: { top: 59, right: 0, bottom: 34, left: 0 },
      descriptors: {},
    } as unknown as BottomTabBarProps,
    navigation,
    parentNavigate,
  };
}

/** Stands in for the documents list entering selection mode. */
function Selecting({ on }: { on: boolean }) {
  const selection = useSelectionMode();
  useEffect(() => selection.setSelecting(on), [on, selection]);
  return null;
}

function Shell({ children, selecting = false }: { children: ReactNode; selecting?: boolean }) {
  return (
    <SelectionModeProvider>
      <ShellProvider>
        <Selecting on={selecting} />
        {children}
      </ShellProvider>
    </SelectionModeProvider>
  );
}

beforeEach(() => {
  mockPendingReview = 0;
});

describe("AppTabBar", () => {
  it("offers the four main destinations and the import in the middle", async () => {
    const { props } = tabBarProps("Today");
    await renderThemed(
      <Shell>
        <AppTabBar {...props} />
      </Shell>,
    );

    expect(screen.getAllByRole("tab").map((tab) => tab.props.accessibilityLabel)).toEqual([
      "Today",
      "Documents",
      "Review",
      "Chat",
    ]);
    expect(screen.getByRole("button", { name: "Scan & upload" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Today" }).props.accessibilityState).toEqual({
      selected: true,
    });
  });

  it("says how many documents wait for review", async () => {
    mockPendingReview = 7;
    const { props } = tabBarProps("Today");
    await renderThemed(
      <Shell>
        <AppTabBar {...props} />
      </Shell>,
    );

    expect(screen.getByRole("tab", { name: "Review 7" })).toBeTruthy();
    expect(screen.getByText("7")).toBeTruthy();
  });

  it("navigates to another tab, and leaves a second tap on the current one to the screen", async () => {
    const { props, navigation } = tabBarProps("Documents");
    await renderThemed(
      <Shell>
        <AppTabBar {...props} />
      </Shell>,
    );

    await fireEvent.press(screen.getByRole("tab", { name: "Chat" }));
    expect(navigation.emit).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: "tabPress", target: "Chat-key" }),
    );
    expect(navigation.navigate).toHaveBeenCalledWith("Chat");

    navigation.navigate.mockClear();
    await fireEvent.press(screen.getByRole("tab", { name: "Documents" }));
    // The emitted press is what scrolls the list to the top.
    expect(navigation.emit).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: "tabPress", target: "Documents-key" }),
    );
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  it("opens the scanner on the stack above the tabs", async () => {
    const { props, parentNavigate } = tabBarProps("Today");
    await renderThemed(
      <Shell>
        <AppTabBar {...props} />
      </Shell>,
    );

    await fireEvent.press(screen.getByRole("button", { name: "Scan & upload" }));
    expect(parentNavigate).toHaveBeenCalledWith("Scan");
  });

  it("steps aside while a list is in selection mode", async () => {
    const { props } = tabBarProps("Documents");
    await renderThemed(
      <Shell selecting>
        <Text>Bulk actions</Text>
        <AppTabBar {...props} />
      </Shell>,
    );

    expect(screen.getByText("Bulk actions")).toBeTruthy();
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "Scan & upload" })).toBeNull();
  });
});

describe("useBottomInset", () => {
  function wrapperFor(selecting: boolean) {
    return function Wrapper({ children }: { children: ReactNode }) {
      return (
        <SafeAreaProvider
          initialMetrics={{
            frame: { x: 0, y: 0, width: 393, height: 852 },
            insets: { top: 59, left: 0, right: 0, bottom: 34 },
          }}
        >
          <Shell selecting={selecting}>{children}</Shell>
        </SafeAreaProvider>
      );
    };
  }

  it("is nothing above the tab bar, which already clears the home indicator", async () => {
    const { result } = await renderHook(() => useBottomInset(), { wrapper: wrapperFor(false) });
    expect(result.current).toBe(0);
  });

  it("is the home indicator once the tab bar has stepped aside", async () => {
    const { result } = await renderHook(() => useBottomInset(), { wrapper: wrapperFor(true) });
    expect(result.current).toBe(34);
  });

  it("is the home indicator outside the shell", async () => {
    const { result } = await renderHook(() => useBottomInset(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <SafeAreaProvider
          initialMetrics={{
            frame: { x: 0, y: 0, width: 393, height: 852 },
            insets: { top: 59, left: 0, right: 0, bottom: 34 },
          }}
        >
          {children}
        </SafeAreaProvider>
      ),
    });
    expect(result.current).toBe(34);
  });

  it("gives Android's keyboard the bottom edge", async () => {
    const original = Platform.OS;
    Object.defineProperty(Platform, "OS", { value: "android", configurable: true });
    const listeners = new Map<string, () => void>();
    const spy = jest.spyOn(Keyboard, "addListener").mockImplementation(((
      event: string,
      listener: () => void,
    ) => {
      listeners.set(event, listener);
      return { remove: () => listeners.delete(event) };
    }) as never);

    try {
      const { result } = await renderHook(() => useBottomInset(), { wrapper: wrapperFor(false) });
      expect(result.current).toBe(0);
      await act(async () => listeners.get("keyboardDidShow")?.());
      expect(result.current).toBe(34);
      await act(async () => listeners.get("keyboardDidHide")?.());
      expect(result.current).toBe(0);
    } finally {
      spy.mockRestore();
      Object.defineProperty(Platform, "OS", { value: original, configurable: true });
    }
  });
});
