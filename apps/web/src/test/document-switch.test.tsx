import { act, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import type { Document } from "@openkeep/types";
import { apiUrl } from "./api-url";
import { makeDocument, makeHealthProvidersResponse } from "./fixtures";
import { server } from "./msw-server";
import { renderAuthenticatedApp } from "./render-app";

const ANNUAL = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BANK = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

let documents: Record<string, Document>;
let patches: Array<{ id: unknown; body: unknown }>;

beforeEach(() => {
  documents = {
    [ANNUAL]: makeDocument({
      id: ANNUAL,
      title: "Annual report",
      amount: 111,
      metadata: { intelligence: { summary: { value: "Summary of the annual report." } } },
    }),
    [BANK]: makeDocument({
      id: BANK,
      title: "Bank statement",
      amount: 222,
      metadata: { intelligence: { summary: { value: "Summary of the bank statement." } } },
    }),
  };
  patches = [];
  server.use(
    ...["tags", "correspondents", "document-types"].map((kind) =>
      http.get(apiUrl(`/api/taxonomies/${kind}`), () => HttpResponse.json([])),
    ),
    http.get(apiUrl("/api/health/providers"), () =>
      HttpResponse.json(makeHealthProvidersResponse()),
    ),
    http.get(apiUrl("/api/documents/:id"), ({ params }) =>
      HttpResponse.json(documents[params.id as string]),
    ),
    http.patch(apiUrl("/api/documents/:id"), async ({ params, request }) => {
      patches.push({ id: params.id, body: await request.json() });
      return HttpResponse.json(documents[params.id as string]);
    }),
    http.get(apiUrl("/api/documents/:id/text"), ({ params }) =>
      HttpResponse.json({ documentId: params.id, blocks: [] }),
    ),
    http.get(apiUrl("/api/documents/:id/history"), ({ params }) =>
      HttpResponse.json({ documentId: params.id, items: [] }),
    ),
    http.get(apiUrl("/api/documents/:id/download"), () =>
      new HttpResponse(new Uint8Array([1]), { headers: { "Content-Type": "application/pdf" } }),
    ),
  );
});

/** Opens the annual report with the bank statement already in the query cache. */
async function openAnnualReport() {
  const app = renderAuthenticatedApp({ route: `/documents/${BANK}` });
  const open = (documentId: string) =>
    act(() => app.router.navigate({ to: "/documents/$documentId", params: { documentId } }));
  await screen.findByRole("button", { name: /222/ });
  await open(ANNUAL);
  await screen.findByRole("button", { name: /111/ });
  return { ...app, open };
}

describe("switching between cached documents", () => {
  it("leaves unsaved edits behind", async () => {
    const { user, open } = await openAnnualReport();
    await user.click(screen.getByRole("button", { name: /111/ }));
    await user.clear(screen.getByRole("spinbutton"));
    await user.type(screen.getByRole("spinbutton"), "999{Enter}");
    expect(screen.getByText("Saving will lock Amount.")).toBeInTheDocument();

    await open(BANK);

    expect(await screen.findByRole("button", { name: /222/ })).toBeInTheDocument();
    expect(screen.queryByText("Saving will lock Amount.")).not.toBeInTheDocument();
  });

  it("shows the saved value on return when the save finished meanwhile", async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    server.use(
      http.patch(apiUrl("/api/documents/:id"), async ({ params, request }) => {
        await held;
        patches.push({ id: params.id, body: await request.json() });
        documents[ANNUAL] = { ...documents[ANNUAL]!, amount: 999 };
        return HttpResponse.json(documents[ANNUAL]);
      }),
    );
    const { user, open } = await openAnnualReport();
    await user.click(screen.getByRole("button", { name: /111/ }));
    await user.clear(screen.getByRole("spinbutton"));
    await user.type(screen.getByRole("spinbutton"), "999{Enter}");
    await user.click(screen.getByRole("button", { name: /^save$/i }));

    await open(BANK);
    release();
    await waitFor(() => expect(patches).toEqual([{ id: ANNUAL, body: { amount: 999 } }]));
    await open(ANNUAL);

    expect(await screen.findByRole("button", { name: /999/ })).toBeInTheDocument();
  });

  it("shows the summary of the document that is open", async () => {
    const { user, open } = await openAnnualReport();
    await user.click(screen.getByRole("tab", { name: "Intelligence" }));
    expect(screen.getByText("Summary of the annual report.")).toBeInTheDocument();

    await open(BANK);
    await user.click(screen.getByRole("tab", { name: "Intelligence" }));

    expect(await screen.findByText("Summary of the bank statement.")).toBeInTheDocument();
    expect(screen.queryByText("Summary of the annual report.")).not.toBeInTheDocument();
  });

  it("starts with a usable Q&A thread while an answer to the last document was streaming", async () => {
    server.use(
      http.get(apiUrl("/api/documents/:id/qa-history"), ({ params }) =>
        params.id === ANNUAL
          ? HttpResponse.json([
              { question: "Which year?", answer: "It covers 2025.", citations: [] },
            ])
          : new HttpResponse(null, { status: 500 }),
      ),
      http.post(apiUrl("/api/documents/:id/ask/stream"), () => new Promise<never>(() => {})),
    );
    const { user, open } = await openAnnualReport();
    await user.click(screen.getByRole("tab", { name: "Q&A" }));
    expect(await screen.findByText("It covers 2025.")).toBeInTheDocument();
    const question = "Ask a question about this document...";
    await user.type(screen.getByRole("textbox", { name: question }), "Any losses?{Enter}");

    await open(BANK);
    await user.click(screen.getByRole("tab", { name: "Q&A" }));
    await user.type(screen.getByRole("textbox", { name: question }), "Which account?");

    expect(screen.getByRole("button", { name: "Ask" })).toBeEnabled();
    expect(screen.queryByText("It covers 2025.")).not.toBeInTheDocument();
  });
});

it("keeps edits to a cached document when processing changes it", async () => {
  documents[ANNUAL] = { ...documents[ANNUAL]!, status: "processing" };
  const { user, open } = await openAnnualReport();
  await open(BANK);
  await screen.findByRole("button", { name: /222/ });
  await open(ANNUAL);
  await user.click(await screen.findByRole("button", { name: /111/ }));
  await user.clear(screen.getByRole("spinbutton"));
  await user.type(screen.getByRole("spinbutton"), "999{Enter}");

  documents[ANNUAL] = { ...documents[ANNUAL]!, status: "ready", referenceNumber: "REF-NEW" };

  expect(await screen.findByText("REF-NEW")).toBeInTheDocument();
  expect(
    within(screen.getByRole("main")).getByRole("button", { name: /999/ }),
  ).toBeInTheDocument();
});
