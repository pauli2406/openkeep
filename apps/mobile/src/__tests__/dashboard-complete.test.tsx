import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, waitFor } from "@testing-library/react-native";
import { DashboardScreen } from "../screens/DashboardScreen";
import { testDocument } from "./offline-test-doubles";
import { renderThemed } from "./render";

const mockAuthFetch = jest.fn();

jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useNavigation: () => ({ navigate: jest.fn() }),
  useScrollToTop: () => undefined,
}));
jest.mock("../auth", () => ({
  useAuth: () => ({
    apiUrl: "https://archive.example.com",
    user: { id: "u-1", displayName: "Anna" },
    isOfflineSession: false,
    authFetch: mockAuthFetch,
  }),
}));
jest.mock("../offline-archive", () => ({
  useOfflineArchive: () => ({ shouldUseCache: false, cacheSummary: { revision: "r" } }),
}));

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

afterEach(async () => {
  await cleanup();
  client.clear();
});

it("keeps the task open and says why when its review cannot be resolved", async () => {
  const task = testDocument({ dueDate: "2026-03-31", reviewStatus: "pending" });
  const requests: string[] = [];
  mockAuthFetch.mockImplementation(async (path: string, init?: RequestInit) => {
    if (init?.method) requests.push(`${init.method} ${path}`);
    return path.endsWith("/review/resolve")
      ? { ok: false, status: 500, text: async () => '{"message":"Review is stuck"}' }
      : { ok: true, json: async () => ({ items: [task], total: 1, page: 1, pageSize: 100 }) };
  });
  const screen = await renderThemed(
    <QueryClientProvider client={client}>
      <DashboardScreen />
    </QueryClientProvider>,
  );
  const row = (await screen.findAllByText("Stromrechnung"))[0];

  await fireEvent(row, "accessibilityAction", { nativeEvent: { actionName: "done" } });

  await waitFor(() => expect(screen.getByText("Review is stuck")).toBeTruthy());
  expect(requests).toEqual([`POST /api/documents/${task.id}/review/resolve`]);
});
