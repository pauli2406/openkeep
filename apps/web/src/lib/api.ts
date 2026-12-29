import createApiClient from "openapi-fetch";
import type { paths } from "@openkeep/sdk";
import { withCrossTabLock } from "./cross-tab-lock";

const ACCESS_TOKEN_STORAGE_KEY = "openkeep.access-token";
const REFRESH_TOKEN_STORAGE_KEY = "openkeep.refresh-token";
const REFRESH_LOCK_NAME = "openkeep.refresh-lock";

export type ApiAuthMode = "browser" | "main-owned";
export type ApiFailure = "unauthorized" | "unavailable";

const DESKTOP_ERROR_HEADER = "x-openkeep-desktop-error";

function getBaseUrl() {
  if (typeof window === "undefined") {
    return "";
  }

  return new URL("/", window.location.href).toString();
}

function toApiUrl(input: string) {
  if (/^https?:\/\//.test(input)) {
    return input;
  }

  const baseUrl = getBaseUrl();
  if (!baseUrl) {
    return input;
  }

  return new URL(input, baseUrl).toString();
}

function fetchWithCurrentGlobal(input: RequestInfo | URL, init?: RequestInit) {
  return globalThis.fetch(input, init);
}

function readStoredToken(key: string): string | null {
  if (apiAuthMode === "main-owned" || typeof window === "undefined") {
    return null;
  }

  return window.localStorage.getItem(key);
}

function writeStoredToken(key: string, value: string | null) {
  if (apiAuthMode === "main-owned" || typeof window === "undefined") {
    return;
  }

  if (value === null) {
    window.localStorage.removeItem(key);
  } else {
    window.localStorage.setItem(key, value);
  }
}

let onAuthFailure: (() => void) | null = null;
let apiAuthMode: ApiAuthMode = "browser";
let apiFailureHandler: ((failure: ApiFailure) => void) | null = null;
const retryableRequests = new WeakMap<Request, Request>();

/**
 * Selects who owns authentication for API requests made by the shared UI.
 *
 * Browser mode keeps the existing local JWT and refresh-token flow. In
 * main-owned mode the host transport is responsible for authentication, so
 * renderer code neither accesses token storage nor retries 401 responses.
 */
export function configureApiAuthMode(mode: ApiAuthMode) {
  apiAuthMode = mode;
}

/**
 * Lets a native host leave the shared shell when its authenticated transport
 * is no longer usable. Browser auth remains unchanged and owns its refresh
 * flow independently.
 */
export function setApiFailureHandler(
  handler: ((failure: ApiFailure) => void) | null,
) {
  apiFailureHandler = handler;
}

function reportMainOwnedFailure(response: Response) {
  if (apiAuthMode !== "main-owned") return;
  if (response.status === 401) {
    apiFailureHandler?.("unauthorized");
  } else if (
    response.headers.get(DESKTOP_ERROR_HEADER) === "archive-unavailable"
  ) {
    apiFailureHandler?.("unavailable");
  }
}

// The tokens live in localStorage only. A copy per tab would go stale as soon as
// another tab refreshes, and presenting a rotated refresh token makes the API
// revoke every session.
export function setTokens(access: string, refresh: string) {
  writeStoredToken(ACCESS_TOKEN_STORAGE_KEY, access);
  // Last, because other tabs react to this key and then read both.
  writeStoredToken(REFRESH_TOKEN_STORAGE_KEY, refresh);
}

export function clearTokens() {
  writeStoredToken(ACCESS_TOKEN_STORAGE_KEY, null);
  writeStoredToken(REFRESH_TOKEN_STORAGE_KEY, null);
}

function getAccessToken() {
  return readStoredToken(ACCESS_TOKEN_STORAGE_KEY);
}

function getRefreshToken() {
  return readStoredToken(REFRESH_TOKEN_STORAGE_KEY);
}

export function setOnAuthFailure(handler: () => void) {
  onAuthFailure = handler;
}

export function hasTokens() {
  return getAccessToken() !== null && getRefreshToken() !== null;
}

function tokenUserId(token: string | null): string | null {
  try {
    const payload = token!.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/");
    return (JSON.parse(atob(payload)) as { sub?: string }).sub ?? null;
  } catch {
    return null;
  }
}

/** The user the stored session belongs to, or null when that is unknown. */
export function getSessionUserId() {
  return tokenUserId(getAccessToken());
}

/**
 * Calls `handler` when another tab signed in, signed out, or refreshed, and when
 * this page returns from the back/forward cache, where it missed such changes.
 */
export function onSessionChangedElsewhere(handler: () => void) {
  const onStorage = (event: StorageEvent) => {
    // The key is null when the whole storage was cleared.
    if (event.key === REFRESH_TOKEN_STORAGE_KEY || event.key === null) handler();
  };
  const onPageShow = (event: PageTransitionEvent) => {
    if (event.persisted) handler();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener("pageshow", onPageShow);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("pageshow", onPageShow);
  };
}

export function getApiErrorMessage(error: unknown, fallback: string) {
  if (!error || typeof error !== "object") {
    return fallback;
  }

  const message = (error as { message?: unknown }).message;
  if (typeof message === "string" && message.trim().length > 0) {
    return message;
  }
  if (
    Array.isArray(message) &&
    message.every((item) => typeof item === "string")
  ) {
    const joined = message.join(", ").trim();
    return joined.length > 0 ? joined : fallback;
  }

  return fallback;
}

/**
 * Reads a server error without exposing request headers or credentials. This
 * is used by the few auth flows that use raw fetch instead of the generated
 * client, so native and browser hosts present the same authorization detail.
 */
export async function readApiErrorMessage(
  response: Response,
  fallback: string,
): Promise<string> {
  try {
    return getApiErrorMessage(await response.clone().json(), fallback);
  } catch {
    return fallback;
  }
}

// The API rotates refresh tokens and treats reuse as theft. Concurrent 401s
// (e.g. parallel uploads with an expired access token, or several restored tabs)
// must therefore share ONE refresh attempt — independent refreshes with the same
// token would revoke every session and log the user out mid-batch.
let refreshInFlight: Promise<void> | null = null;

/**
 * Finds a token to repeat a request with after `sentToken` was answered by a
 * 401. Returns null when the session is over or now belongs to someone else.
 */
async function renewAccessToken(sentToken: string | null): Promise<string | null> {
  if (!sentToken) {
    return null;
  }

  if (getAccessToken() === sentToken) {
    refreshInFlight ??= withCrossTabLock(
      REFRESH_LOCK_NAME,
      // Another tab may refresh or sign out while this one waits.
      () => getRefreshToken() !== null && getAccessToken() === sentToken,
      refreshTokens,
    ).finally(() => {
      refreshInFlight = null;
    });
    await refreshInFlight;
  }

  const current = getAccessToken();
  return current !== sentToken && tokenUserId(current) === tokenUserId(sentToken)
    ? current
    : null;
}

async function refreshTokens(): Promise<void> {
  const presented = getRefreshToken();
  const response = await fetchWithCurrentGlobal(toApiUrl("/api/auth/refresh"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken: presented }),
  });
  const tokens = response.ok
    ? ((await response.json()) as { accessToken: string; refreshToken: string })
    : null;

  // Signed out or signed in afresh meanwhile: this answer is about a session
  // that no longer exists.
  if (getRefreshToken() !== presented) {
    if (tokens) void revokeSession(tokens.refreshToken);
    return;
  }

  if (tokens) {
    setTokens(tokens.accessToken, tokens.refreshToken);
  } else if ([400, 401, 403].includes(response.status)) {
    // Any other status says nothing about the session, and clearing the tokens
    // would sign out every tab.
    clearTokens();
    onAuthFailure?.();
  }
}

/** Best effort: signing out must work with the server unreachable. */
async function revokeSession(refreshToken: string): Promise<void> {
  try {
    await fetchWithCurrentGlobal(toApiUrl("/api/auth/logout"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
      keepalive: true,
    });
  } catch {
    // The session then ends when its refresh token expires.
  }
}

/**
 * Signs this browser out at once and then, as far as the server can be reached,
 * revokes the session there, so that a copied refresh token dies with it.
 */
export function signOut() {
  const refreshToken = getRefreshToken();
  clearTokens();
  if (!refreshToken) return;

  // A refresh on its way still presents this token. Revoking it first would look
  // like a replay to the API, which then ends the sessions on all devices.
  withCrossTabLock(
    REFRESH_LOCK_NAME,
    () => true,
    () => revokeSession(refreshToken),
  ).catch(() => {});
}

function withBearerToken(init: RequestInit | undefined, token: string | null) {
  const headers = new Headers(init?.headers);
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  return { ...init, headers };
}

export async function authFetch(input: string, init?: RequestInit): Promise<Response> {
  if (apiAuthMode === "main-owned") {
    const response = await fetchWithCurrentGlobal(toApiUrl(input), init);
    reportMainOwnedFailure(response);
    return response;
  }

  const url = toApiUrl(input);
  const sentToken = getAccessToken();
  const response = await fetchWithCurrentGlobal(url, withBearerToken(init, sentToken));
  if (response.status !== 401) {
    return response;
  }

  const renewedToken = await renewAccessToken(sentToken);
  return renewedToken
    ? fetchWithCurrentGlobal(url, withBearerToken(init, renewedToken))
    : response;
}

const client = createApiClient<paths>({
  baseUrl: getBaseUrl(),
  fetch: fetchWithCurrentGlobal,
});

// Add auth middleware
client.use({
  async onRequest({ request }) {
    if (apiAuthMode === "main-owned") {
      return request;
    }

    const accessToken = getAccessToken();
    if (accessToken) {
      request.headers.set("Authorization", `Bearer ${accessToken}`);
    }
    retryableRequests.set(request, request.clone());
    return request;
  },
  async onResponse({ response, request }) {
    if (apiAuthMode === "main-owned") {
      reportMainOwnedFailure(response);
      return response;
    }

    // If we get a 401, try to refresh
    const isRefreshableAuthRequest =
      request.url.includes("/api/auth/me") || request.url.includes("/api/auth/tokens");
    const isBlockedAuthRequest =
      request.url.includes("/api/auth/login") ||
      request.url.includes("/api/auth/setup") ||
      request.url.includes("/api/auth/refresh");

    if (
      response.status === 401 &&
      (!request.url.includes("/api/auth/") || isRefreshableAuthRequest) &&
      !isBlockedAuthRequest
    ) {
      const sentToken =
        request.headers.get("Authorization")?.replace("Bearer ", "") ?? null;
      const renewedToken = await renewAccessToken(sentToken);
      if (renewedToken) {
        // Retry the original request with new token
        const retryRequest = new Request(retryableRequests.get(request) ?? request, {
          headers: new Headers(request.headers),
        });
        retryRequest.headers.set("Authorization", `Bearer ${renewedToken}`);
        return fetchWithCurrentGlobal(retryRequest);
      }
    }
    return response;
  },
});

export const api = client;
