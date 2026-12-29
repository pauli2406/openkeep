---
title: Web Application
description: Web client structure, route model, auth flow, and testing approach.
---

# Web Application

This document describes the current structure of the web client.

## Stack

The web app uses:

- React
- TanStack Router
- TanStack Query
- a generated API client from `packages/sdk`

The app entry is `apps/web/src/app.tsx`.

In production-style deployments, the built web app is served by the API process from the compiled `apps/web/dist` output.

## App Shell

The root route in `apps/web/src/routes/__root.tsx` provides:

- authenticated shell layout
- a collapsible sidebar carrying primary navigation, and a workspace header
- redirect behavior for unauthenticated users

The shell is shadcn's `Sidebar` in its inset variant: a deep-blue field with the white
workspace floating on it. `components/layout/app-sidebar.tsx` holds the logo, the primary
navigation with its counts, settings and the account menu; it collapses to icons (Cmd/Ctrl+B)
and becomes a sheet on phones. The workspace header holds the sidebar toggle, a search field
that opens the omnibar (also reachable with Cmd/Ctrl+K), any host accessory, the theme toggle
and the Import action. Public routes (`/login`, `/setup`) render without the shell.

The look and its rules are in [Web Design System](./web-design-system.md).

Native hosts may provide their platform through the shared host-shell context, so
shortcut labels remain `Cmd` on macOS and `Ctrl` on Windows/Linux while the same
omnibar keyboard handler continues to accept either modifier.

Primary navigation surfaces:

- today
- documents
- review
- chat
- import
- settings
- account menu (opens the profile page)

Sign out moved off the account menu onto the profile page itself, next to the
identity header, so the destructive action sits with the account it affects
rather than one hover away from every screen.

`/profile` carries the identity header, four archive statistics, the archive
export, two-factor setup and API tokens. The statistics are derived from
`/api/dashboard/insights`: total documents, documents not awaiting review
(total minus pending — note this includes documents that never required
review, since the API exposes no resolved count), correspondents and document
types.

## Theming

Color lives entirely in `apps/web/src/theme.css`: `:root` carries the light values
and `[data-theme="dark"]` overrides them. `index.css` exposes them to Tailwind, so
components never name a color directly. See [Web Design System](./web-design-system.md).

`data-theme` is set on `<html>`. `/theme-bootstrap.js` applies it
before first paint — reading `localStorage["openkeep.theme"]`, falling back to
`prefers-color-scheme` — so a dark user never sees a light flash. `useTheme`
(`src/hooks/use-theme.ts`) keeps React in sync, persists an explicit choice, and
follows the OS until one is made.

Geist is bundled from the OFL-licensed `@fontsource-variable` packages, so the web and
Electron builds need no network hop for it.

When adding UI, note that document previews render on `bg-paper`, which stays white
in both themes.

## Auth Model

`AuthProvider` in `apps/web/src/hooks/use-auth.tsx` manages:

- current user
- login
- setup
- logout
- auth failure callback integration with the API client
- following a sign-in or sign-out in another tab

On startup, the app:

1. checks health
2. fetches `/api/auth/me` when tokens exist
3. updates authenticated state

### Several Tabs

All tabs of a browser share one session. The API rotates the refresh token on every
use and answers a replayed one by revoking all sessions of the user, so
`apps/web/src/lib/api.ts` follows these rules:

- The tokens live in `localStorage` only. No tab keeps its own copy.
- One tab refreshes at a time (`lib/cross-tab-lock.ts`). A tab that waited uses the
  tokens the other one stored instead of refreshing again. Web Locks do this where the
  browser offers them. They need a secure context, so an archive served over plain
  `http` on a local network uses a short lease in `localStorage` instead.
- An answer to a refresh is dropped when the stored session changed in the meantime.
- Only a 400, 401 or 403 ends the session. If the API is down or throttling, the
  tokens stay.
- A request is repeated after a refresh only for the same user.
- Signing out clears the tokens at once and then revokes the refresh session with
  `POST /api/auth/logout`, as far as the server can be reached. It waits for a refresh
  on its way, because revoking the token first would make that refresh look like a replay.

`AuthProvider` listens for `storage` events. A sign-out in one tab signs out the
others, and a different user signing in replaces the user and the query cache
everywhere. None of this runs in the desktop app, where main owns authentication.

If a tab is closed between the rotation on the server and storing the answer, the new
refresh token is lost and the next refresh ends the session.

## API Usage Model

The web app uses two related access paths:

- generated `api.*` methods for standard request/response endpoints
- `authFetch(...)` for direct fetch flows, especially streaming endpoints

`authFetch(...)` is the main path for:

- SSE summary streams
- SSE answer streams
- direct authenticated fetches where the generated client is not ideal

## Main Routes

### `/'`

Dashboard view powered by `GET /api/dashboard/insights`.

### `/documents`

Explorer surface with three views:

- list
- timeline
- groups

This route is backed by shared explorer components and filter state.

### `/explore`

Standalone semantic groups route using the same explorer surface in forced groups mode.

### `/correspondents/$slug`

Correspondent dossier view powered by correspondent insights plus filtered document listing.

### `/search`

Answer-first archive search interface with:

- hybrid keyword + semantic retrieval for exploratory questions
- structured operational answers for open deadlines, pending review items, and expiring contracts
- linked citations for semantic answers
- linked item cards for structured answers
- SSE answer streaming shared with the mobile client

### `/review`

Review queue interface with resolve and requeue actions.

### `/upload`

Manual ingestion UI with drag-and-drop and file queue handling.

### `/documents/$documentId`

Document detail page with the richest single-document surface in the app.

Current detail tabs and sections include:

- preview
- OCR text
- intelligence
- raw details
- history
- editable metadata panel
- review actions
- reprocess and delete actions
- document summary and Q&A area

### `/settings`

Administrative UI for:

- API tokens
- taxonomy management
- archive portability
- processing activity
- provider visibility
- system health

## Explorer Component Model

The explorer experience is centered around `ExplorerSurface`.

It is responsible for:

- shared filter state
- view switching
- search query input
- selection mode for list view
- bulk delete and bulk reprocess flows
- switching between list, timeline, and groups rendering

Supporting components include:

- `filter-sidebar.tsx`
- `timeline-view.tsx`
- `groups-view.tsx`
- shared explorer display primitives in `shared.tsx`

## Document Detail Interaction Model

The document detail page is a hybrid of CRUD, diagnostics, and AI tooling.

Important patterns:

- edits create sticky manual overrides
- override locks can be cleared per field
- document history is treated as an audit surface, not just UI state
- AI summary and Q&A use SSE streams and separate state machines
- intelligence output is exposed as a first-class diagnostic surface

## Testing Strategy in the Web App

The web app uses Vitest plus Testing Library.

The current smoke tests validate the main user journeys:

- auth
- dashboard
- search
- upload
- explorer
- review/settings
- document detail

MSW is used for most HTTP mocking, with targeted `globalThis.fetch` mocking for streaming edge cases such as SSE-based search answer tests.

## Related Documents

- [Testing and Validation](./testing-and-validation.md)
- [API and Data Flows](./api-and-data-flows.md)
- [Deployment Guide](../operations/deployment-guide.md)
