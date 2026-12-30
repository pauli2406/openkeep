import { act, screen, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiUrl } from "./api-url";
import { makeDocument, makeHealthResponse, makeUser } from "./fixtures";
import { server } from "./msw-server";
import { renderApp } from "./render-app";

const ACCESS_KEY = "openkeep.access-token";
const REFRESH_KEY = "openkeep.refresh-token";
const ANNA = "11111111-1111-1111-1111-111111111111";
const BEN = "22222222-2222-2222-2222-222222222222";

function token(userId: string, id: string) {
  return `header.${btoa(JSON.stringify({ sub: userId, id }))}.signature`;
}

function storeSession(access: string, refresh: string) {
  localStorage.setItem(ACCESS_KEY, access);
  localStorage.setItem(REFRESH_KEY, refresh);
}

/** Every browser tab has its own copy of the module and shares localStorage. */
async function openTab() {
  vi.resetModules();
  return import("@/lib/api");
}

function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
}

/** Rotates refresh tokens and ends every session on a replay, like the API. */
function mockRotatingServer(userId = ANNA) {
  let generation = 0;
  const state = {
    access: token(userId, "access-0"),
    refresh: token(userId, "refresh-0") as string | null,
    refreshCalls: 0,
  };
  server.use(
    http.post(apiUrl("/api/auth/refresh"), async ({ request }) => {
      state.refreshCalls += 1;
      const { refreshToken } = (await request.json()) as { refreshToken: string };
      if (refreshToken !== state.refresh) {
        state.refresh = null;
        return new HttpResponse(null, { status: 401 });
      }
      generation += 1;
      state.access = token(userId, `access-${generation}`);
      state.refresh = token(userId, `refresh-${generation}`);
      return HttpResponse.json({
        accessToken: state.access,
        refreshToken: state.refresh,
      });
    }),
    http.get(apiUrl("/api/protected"), ({ request }) =>
      request.headers.get("authorization") === `Bearer ${state.access}`
        ? HttpResponse.json({ ok: true })
        : new HttpResponse(null, { status: 401 }),
    ),
  );
  return state;
}

/** Holds the refresh answer back until the returned gate opens. */
function mockHeldRefresh(respond: () => Response) {
  const reached = gate();
  const release = gate();
  server.use(
    http.get(apiUrl("/api/protected"), () => new HttpResponse(null, { status: 401 })),
    http.post(apiUrl("/api/auth/refresh"), async () => {
      reached.open();
      await release.opened;
      return respond();
    }),
  );
  return { reached: reached.opened, release: release.open };
}

function installWebLocks() {
  let tail: Promise<unknown> = Promise.resolve();
  const request = vi.fn(
    (_name: string, _options: LockOptions, run: () => Promise<unknown>) => {
      const result = tail.then(run);
      tail = result.catch(() => undefined);
      return result;
    },
  );
  Object.defineProperty(navigator, "locks", {
    value: { request },
    configurable: true,
  });
  return request;
}

afterEach(() => {
  Reflect.deleteProperty(navigator, "locks");
});

describe.each([
  { context: "with Web Locks", webLocks: true },
  { context: "on plain http without Web Locks", webLocks: false },
])("refreshing in several tabs $context", ({ webLocks }) => {
  let lockRequest: ReturnType<typeof installWebLocks> | null = null;

  beforeEach(() => {
    lockRequest = webLocks ? installWebLocks() : null;
  });

  it("spends the refresh token once when all tabs see a 401 together", async () => {
    const session = mockRotatingServer();
    storeSession(token(ANNA, "expired"), session.refresh!);
    const tabs = [await openTab(), await openTab(), await openTab()];

    const responses = await Promise.all(
      tabs.map((tab) => tab.authFetch("/api/protected")),
    );

    expect(responses.map((response) => response.status)).toEqual([200, 200, 200]);
    expect(session.refreshCalls).toBe(1);
    expect(localStorage.getItem(REFRESH_KEY)).toBe(session.refresh);
    expect(lockRequest?.mock.calls.length ?? 0).toBe(webLocks ? 3 : 0);
  });

  it("uses the tokens another tab has already rotated", async () => {
    const session = mockRotatingServer();
    storeSession(session.access, session.refresh!);
    const first = await openTab();
    const second = await openTab();
    await first.authFetch("/api/protected");
    await second.authFetch("/api/protected");

    session.access = "revoked-by-expiry";
    expect((await first.authFetch("/api/protected")).status).toBe(200);
    session.access = "revoked-by-expiry";
    expect((await second.authFetch("/api/protected")).status).toBe(200);

    expect(session.refresh).not.toBeNull();
    expect(session.refreshCalls).toBe(2);
  });
});

it("does not queue for the lock once another tab has refreshed", async () => {
  const session = mockRotatingServer();
  storeSession(token(ANNA, "expired"), session.refresh!);
  localStorage.setItem(
    "openkeep.refresh-lock",
    JSON.stringify({ owner: "other-tab", expiresAt: Date.now() + 15_000 }),
  );
  const tab = await openTab();
  const pending = tab.authFetch("/api/protected");

  storeSession(session.access, session.refresh!);

  expect((await pending).status).toBe(200);
  expect(session.refreshCalls).toBe(0);
});

it("takes over the lock of a tab that was closed while refreshing", async () => {
  const session = mockRotatingServer();
  storeSession(token(ANNA, "expired"), session.refresh!);
  localStorage.setItem(
    "openkeep.refresh-lock",
    JSON.stringify({ owner: "closed-tab", expiresAt: Date.now() + 300 }),
  );
  const tab = await openTab();

  const pending = tab.authFetch("/api/protected");
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(session.refreshCalls).toBe(0);

  expect((await pending).status).toBe(200);
  expect(localStorage.getItem("openkeep.refresh-lock")).toBeNull();
});

describe("a refresh answer that arrives late", () => {
  it("does not sign a tab back in after a logout elsewhere", async () => {
    server.use(
      http.post(apiUrl("/api/auth/logout"), () => HttpResponse.json({ success: true })),
    );
    storeSession(token(ANNA, "expired"), token(ANNA, "refresh"));
    const held = mockHeldRefresh(() =>
      HttpResponse.json({
        accessToken: token(ANNA, "late"),
        refreshToken: token(ANNA, "late-refresh"),
      }),
    );
    const tab = await openTab();
    const pending = tab.authFetch("/api/protected");
    await held.reached;
    (await openTab()).clearTokens();
    held.release();

    expect((await pending).status).toBe(401);
    expect(localStorage.getItem(ACCESS_KEY)).toBeNull();
    expect(localStorage.getItem(REFRESH_KEY)).toBeNull();
  });

  it("does not sign out a newer login when it is a rejection", async () => {
    storeSession(token(ANNA, "expired"), token(ANNA, "refresh"));
    const held = mockHeldRefresh(() => new HttpResponse(null, { status: 401 }));
    const tab = await openTab();
    const onAuthFailure = vi.fn();
    tab.setOnAuthFailure(onAuthFailure);
    const pending = tab.authFetch("/api/protected");
    await held.reached;
    (await openTab()).setTokens(token(ANNA, "new"), token(ANNA, "new-refresh"));
    held.release();
    await pending;

    expect(onAuthFailure).not.toHaveBeenCalled();
    expect(localStorage.getItem(REFRESH_KEY)).toBe(token(ANNA, "new-refresh"));
  });
});

describe("signing out", () => {
  function mockLogout() {
    const revoked: string[] = [];
    server.use(
      http.post(apiUrl("/api/auth/logout"), async ({ request }) => {
        revoked.push(((await request.json()) as { refreshToken: string }).refreshToken);
        return HttpResponse.json({ success: true });
      }),
    );
    return revoked;
  }

  it("revokes the session on the server", async () => {
    const revoked = mockLogout();
    storeSession(token(ANNA, "access"), token(ANNA, "refresh"));
    const tab = await openTab();

    tab.signOut();

    expect(localStorage.getItem(ACCESS_KEY)).toBeNull();
    expect(localStorage.getItem(REFRESH_KEY)).toBeNull();
    await waitFor(() => expect(revoked).toEqual([token(ANNA, "refresh")]));
  });

  it("waits for a refresh on its way and revokes the token that one brings", async () => {
    const revoked = mockLogout();
    storeSession(token(ANNA, "expired"), token(ANNA, "refresh"));
    const held = mockHeldRefresh(() =>
      HttpResponse.json({
        accessToken: token(ANNA, "late"),
        refreshToken: token(ANNA, "late-refresh"),
      }),
    );
    const tab = await openTab();
    const pending = tab.authFetch("/api/protected");
    await held.reached;

    tab.signOut();
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(revoked).toEqual([]);
    held.release();

    expect((await pending).status).toBe(401);
    await waitFor(() =>
      expect([...revoked].sort()).toEqual(
        [token(ANNA, "late-refresh"), token(ANNA, "refresh")].sort(),
      ),
    );
  });
});

it("does not repeat a request as a different user", async () => {
  const sentTokens: (string | null)[] = [];
  server.use(
    http.post(apiUrl("/api/protected"), ({ request }) => {
      sentTokens.push(request.headers.get("authorization"));
      // The other tab signs in while this request is on its way.
      storeSession(token(BEN, "access"), token(BEN, "refresh"));
      return new HttpResponse(null, { status: 401 });
    }),
    http.post(apiUrl("/api/auth/refresh"), () =>
      HttpResponse.json({
        accessToken: token(BEN, "access-1"),
        refreshToken: token(BEN, "refresh-1"),
      }),
    ),
  );
  storeSession(token(ANNA, "access"), token(ANNA, "refresh"));
  const tab = await openTab();

  const response = await tab.authFetch("/api/protected", { method: "POST" });

  expect(response.status).toBe(401);
  expect(sentTokens).toEqual([`Bearer ${token(ANNA, "access")}`]);
});

it("keeps the session of all tabs when the server cannot answer a refresh", async () => {
  server.use(
    http.get(apiUrl("/api/protected"), () => new HttpResponse(null, { status: 401 })),
    http.post(apiUrl("/api/auth/refresh"), () => new HttpResponse(null, { status: 503 })),
  );
  storeSession(token(ANNA, "expired"), token(ANNA, "refresh"));
  const tab = await openTab();

  expect((await tab.authFetch("/api/protected")).status).toBe(401);
  expect(localStorage.getItem(REFRESH_KEY)).toBe(token(ANNA, "refresh"));
});

describe("following the session of another tab", () => {
  const people: Record<string, ReturnType<typeof makeUser>> = {
    [ANNA]: makeUser({ id: ANNA, displayName: "Anna", email: "anna@example.com" }),
    [BEN]: makeUser({ id: BEN, displayName: "Ben", email: "ben@example.com" }),
  };
  let meCalls = 0;

  function userOf(request: Request) {
    const payload = request.headers.get("authorization")?.split(".")[1];
    return payload ? (JSON.parse(atob(payload)) as { sub: string }).sub : null;
  }

  beforeEach(() => {
    meCalls = 0;
    server.use(
      http.get(apiUrl("/api/health"), () => HttpResponse.json(makeHealthResponse())),
      http.get(apiUrl("/api/auth/me"), ({ request }) => {
        meCalls += 1;
        const id = userOf(request);
        return id
          ? HttpResponse.json(people[id])
          : new HttpResponse(null, { status: 401 });
      }),
      http.get(apiUrl("/api/documents"), ({ request }) =>
        HttpResponse.json({
          items: [
            makeDocument({
              title: userOf(request) === ANNA ? "Letter to Anna" : "Letter to Ben",
              dueDate: "2026-03-31",
            }),
          ],
          total: 1,
          page: 1,
          pageSize: 100,
        }),
      ),
      http.get(apiUrl("/api/documents/:id"), () => new HttpResponse(null, { status: 404 })),
      http.get(
        apiUrl("/api/dashboard/insights"),
        () => new HttpResponse(null, { status: 404 }),
      ),
    );
  });

  /** What a tab sees after another one changed the stored session. */
  function changeSessionElsewhere(change: () => void) {
    act(() => {
      change();
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: REFRESH_KEY,
          newValue: localStorage.getItem(REFRESH_KEY),
        }),
      );
    });
  }

  function openApp() {
    return renderApp({
      route: "/",
      accessToken: token(ANNA, "access"),
      refreshToken: token(ANNA, "refresh"),
    });
  }

  it("signs out when another tab signs out", async () => {
    openApp();
    expect((await screen.findAllByText("Letter to Anna")).length).toBeGreaterThan(0);

    changeSessionElsewhere(() => {
      localStorage.removeItem(ACCESS_KEY);
      localStorage.removeItem(REFRESH_KEY);
    });

    expect(
      await screen.findByText("Your archive runs on this machine."),
    ).toBeInTheDocument();
  });

  it("switches to the user who signed in elsewhere without showing old data", async () => {
    openApp();
    expect((await screen.findAllByText("Letter to Anna")).length).toBeGreaterThan(0);

    changeSessionElsewhere(() =>
      storeSession(token(BEN, "access"), token(BEN, "refresh")),
    );

    expect((await screen.findAllByText("Letter to Ben")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("ben@example.com").length).toBeGreaterThan(0);
    expect(screen.queryByText("Letter to Anna")).not.toBeInTheDocument();
  });

  it("stays as it is when another tab only refreshed the tokens", async () => {
    openApp();
    expect((await screen.findAllByText("Letter to Anna")).length).toBeGreaterThan(0);
    const callsBefore = meCalls;

    changeSessionElsewhere(() =>
      storeSession(token(ANNA, "access-1"), token(ANNA, "refresh-1")),
    );
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));

    expect(screen.getAllByText("Letter to Anna").length).toBeGreaterThan(0);
    expect(meCalls).toBe(callsBefore);
  });

  it("catches up when the page returns from the back/forward cache", async () => {
    openApp();
    expect((await screen.findAllByText("Letter to Anna")).length).toBeGreaterThan(0);

    act(() => {
      localStorage.clear();
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    });

    await waitFor(() =>
      expect(screen.getByText("Your archive runs on this machine.")).toBeInTheDocument(),
    );
  });
});
