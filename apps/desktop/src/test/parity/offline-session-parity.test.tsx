import { screen } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { desktopApiUrl, desktopParityServer } from "./msw-server";
import { renderDesktopArchive } from "./render-desktop-app";

/**
 * Renderer behavior of a read-only offline session. The main-process side —
 * cache serving and the reconnect loop — is unit-tested; what parity asserts
 * is that the shared web shell, mounted exactly as Electron mounts it, tells
 * the truth about the mode and disables every mutating surface through the
 * one shared predicate.
 */

beforeAll(() => desktopParityServer.listen({ onUnhandledRequest: "bypass" }));
afterEach(() => desktopParityServer.resetHandlers());
afterAll(() => desktopParityServer.close());

describe("desktop offline session parity", () => {
  it("shows the read-only banner on every route of an offline session", async () => {
    renderDesktopArchive({ route: "/", sessionStatus: "offline" });

    expect(
      await screen.findByText(/Offline copy — read only/i),
    ).toBeInTheDocument();
  });

  it("keeps the banner out of a live session", async () => {
    renderDesktopArchive({ route: "/" });

    expect(await screen.findByRole("button", { name: /ask the archive/i })).toBeInTheDocument();
    expect(screen.queryByText(/Offline copy — read only/i)).not.toBeInTheDocument();
  });

  it("replaces the import drop zone with an explanation offline", async () => {
    renderDesktopArchive({ route: "/upload", sessionStatus: "offline" });

    expect(
      await screen.findByText(/Importing needs a live archive connection/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/browse/i, { selector: "span" }),
    ).not.toBeInTheDocument();
  });

  it("disables the ask composer offline", async () => {
    desktopParityServer.use(
      http.get(desktopApiUrl("/api/qa/history"), () => HttpResponse.json([])),
    );
    renderDesktopArchive({ route: "/search", sessionStatus: "offline" });

    const send = await screen.findByRole("button", {
      name: /AI answers need a live archive connection/i,
    });
    expect(send).toBeDisabled();
  });
});
