import { screen, waitFor, within } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { apiUrl } from "./api-url";
import { renderAuthenticatedApp } from "./render-app";
import {
  makeDocument,
  makeUser,
    makeHealthProvidersResponse,
    makeHealthResponse,
    makeProcessingStatusResponse,
    makeReadinessResponse,
    makeSearchDocumentsResponse,
    makeWatchFolderScanResponse,
} from "./fixtures";
import { server } from "./msw-server";

describe("review smoke", () => {
  it("works one document at a time: confirm files the first, reprocess requeues the next", async () => {
    const resolveCalls: unknown[] = [];
    const requeueCalls: unknown[] = [];

    server.use(
      http.get(apiUrl("/api/documents/review"), () =>
        HttpResponse.json(
          makeSearchDocumentsResponse([
            makeDocument({
              id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
              title: "Review Invoice",
              reviewStatus: "pending",
              reviewReasons: ["classification_ambiguous"],
              metadata: {
                intelligence: {
                  routing: {
                    documentType: "invoice",
                  },
                  summary: {
                    value: "Supplier invoice with unclear classification confidence.",
                  },
                  validation: {
                    normalizedFields: {},
                    warnings: ["routing_low_confidence"],
                    errors: [],
                    duplicateSignals: {},
                  },
                },
              },
            }),
            makeDocument({
              id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
              title: "Requeue Invoice",
              reviewStatus: "pending",
              reviewReasons: ["missing_key_fields"],
              dueDate: null,
              referenceNumber: null,
              metadata: {
                reviewEvidence: {
                  documentClass: "invoice",
                  requiredFields: [
                    "correspondent",
                    "issueDate",
                    "dueDate",
                    "amount",
                    "currency",
                    "referenceNumber",
                  ],
                  missingFields: ["dueDate", "referenceNumber"],
                  extracted: {
                    correspondent: true,
                    issueDate: true,
                    dueDate: false,
                    amount: true,
                    currency: true,
                    referenceNumber: false,
                    expiryDate: false,
                    holderName: false,
                    issuingAuthority: false,
                  },
                  activeReasons: ["missing_key_fields"],
                  confidence: 0.66,
                  confidenceThreshold: 0.8,
                },
              },
            }),
          ]),
        ),
      ),
      http.post(apiUrl("/api/documents/:id/review/resolve"), async ({ params, request }) => {
        resolveCalls.push({
          id: params.id,
          body: await request.json(),
        });

        return HttpResponse.json(
          makeDocument({
            id: params.id as string,
            reviewStatus: "resolved",
            reviewReasons: [],
          }),
        );
      }),
      http.post(apiUrl("/api/documents/:id/review/requeue"), async ({ params, request }) => {
        requeueCalls.push({
          id: params.id,
          body: await request.json(),
        });

        return HttpResponse.json({
          queued: true,
          documentId: params.id,
          processingJobId: "cccccccc-cccc-cccc-cccc-cccccccccccc",
        });
      }),
    );

    const { user } = renderAuthenticatedApp({
      route: "/review",
    });

    // Queue on the left, the first document opened on the right.
    expect(await screen.findByText("Review Invoice")).toBeInTheDocument();
    expect(screen.getByText("Requeue Invoice")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /Acme Corp — Review Invoice/ }),
    ).toBeInTheDocument();
    expect(screen.getByText("Confirm fields")).toBeInTheDocument();
    expect(screen.getByText("Due date")).toBeInTheDocument();
    expect(screen.getByText("Reference number")).toBeInTheDocument();
    // The reason chips in the header strip filter the queue and toggle back.
    const [ambiguousChip] = screen.getAllByRole("button", {
      name: /classification ambiguous/i,
    });
    await user.click(ambiguousChip);
    expect(screen.queryByText("Requeue Invoice")).not.toBeInTheDocument();
    await user.click(ambiguousChip);
    expect(screen.getByText("Requeue Invoice")).toBeInTheDocument();

    // Confirm files the open document and moves on. Nothing was edited, so
    // only the resolve call goes out.
    await user.click(screen.getByRole("button", { name: /confirm and file/i }));
    await waitFor(() => {
      expect(resolveCalls).toEqual([
        { id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", body: {} },
      ]);
    });

    // The queue advances to the next document; Reprocess requeues that one.
    expect(
      await screen.findByRole("heading", { name: /Requeue Invoice/ }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^reprocess$/i }));
    await waitFor(() => {
      expect(requeueCalls).toEqual([
        {
          id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
          body: { force: true },
        },
      ]);
    });
  });

  it("shows how sure the type and correspondent are", async () => {
    server.use(
      http.get(apiUrl("/api/documents/review"), () =>
        HttpResponse.json(
          makeSearchDocumentsResponse([
            makeDocument({
              reviewStatus: "pending",
              reviewReasons: ["classification_ambiguous"],
              metadata: {
                intelligence: {
                  routing: { documentType: "invoice", confidence: 0.4 },
                  correspondentResolution: { resolvedName: "Acme Corp", confidence: 0.95 },
                  extraction: {
                    fields: {},
                    fieldConfidence: { correspondentName: 0.3, amount: 0.5 },
                    fieldProvenance: {},
                  },
                },
              },
            }),
          ]),
        ),
      ),
    );

    renderAuthenticatedApp({ route: "/review" });

    expect(await screen.findByLabelText("Document type")).toHaveAccessibleDescription(
      "low confidence",
    );
    expect(screen.getByLabelText("Correspondent")).toHaveAccessibleDescription("confident");
    expect(screen.getByLabelText("Amount")).toHaveAccessibleDescription("low confidence");
  });
});

/** Common MSW handlers for the settings page */
function settingsHandlers(overrides?: {
  tags?: unknown[];
  correspondents?: unknown[];
  documentTypes?: unknown[];
  document?: ReturnType<typeof makeDocument>;
}) {
  return [
    http.get(apiUrl("/api/health"), () => HttpResponse.json(makeHealthResponse())),
    http.get(apiUrl("/api/archive/watch-folder"), () =>
      HttpResponse.json({
        configured: true,
        configuredPath: "/srv/openkeep/inbox",
        lastScan: null,
        lastImport: null,
        history: [],
      }),
    ),
    http.get(apiUrl("/api/auth/tokens"), () => HttpResponse.json([])),
    http.get(apiUrl("/api/taxonomies/tags"), () =>
      HttpResponse.json(
        overrides?.tags ?? [{ id: "1", name: "Important", slug: "important" }],
      ),
    ),
    http.get(apiUrl("/api/taxonomies/correspondents"), () =>
      HttpResponse.json(
        overrides?.correspondents ?? [{ id: "2", name: "Acme Corp", slug: "acme-corp" }],
      ),
    ),
    http.get(apiUrl("/api/taxonomies/document-types"), () =>
      HttpResponse.json(
        overrides?.documentTypes ?? [
          {
            id: "3",
            name: "Invoice",
            slug: "invoice",
            description: "Billing documents",
          },
        ],
      ),
    ),
    http.get(apiUrl("/api/health/status"), () =>
      HttpResponse.json(makeProcessingStatusResponse()),
    ),
    http.get(apiUrl("/api/health/ready"), () =>
      HttpResponse.json(makeReadinessResponse()),
    ),
    http.get(apiUrl("/api/health/providers"), () =>
      HttpResponse.json(makeHealthProvidersResponse()),
    ),
    http.get(apiUrl("/api/documents/facets"), () =>
      HttpResponse.json({
        years: [],
        correspondents: [{ id: "2", name: "Acme Corp", count: 4 }],
        documentTypes: [{ id: "3", name: "Invoice", count: 4 }],
        tags: [{ id: "1", name: "Important", count: 2 }],
        amountRange: { min: null, max: null },
        statuses: [],
      }),
    ),
    http.get(apiUrl("/api/documents/:id"), ({ params }) =>
      HttpResponse.json(
        makeDocument({
          id: params.id as string,
          title: "Watch Folder Invoice",
          issueDate: "2026-03-01",
          dueDate: null,
          amount: 123.45,
          currency: "EUR",
          referenceNumber: null,
          metadata: {
            detectedKeywords: ["invoice"],
            reviewReasons: ["missing_key_fields"],
            chunkCount: 2,
            pageCount: 1,
            reviewEvidence: {
              documentClass: "invoice",
              requiredFields: [
                "correspondent",
                "issueDate",
                "dueDate",
                "amount",
                "currency",
                "referenceNumber",
              ],
              missingFields: ["dueDate", "referenceNumber"],
              extracted: {
                correspondent: true,
                issueDate: true,
                dueDate: false,
                amount: true,
                currency: true,
                referenceNumber: false,
                expiryDate: false,
                holderName: false,
                issuingAuthority: false,
              },
              activeReasons: ["missing_key_fields"],
              confidence: 0.62,
              confidenceThreshold: 0.8,
            },
          },
          ...overrides?.document,
        }),
      ),
    ),
  ];
}

describe("settings smoke", () => {
  it("renders the general settings page and its system health data", async () => {
    server.use(...settingsHandlers());

    renderAuthenticatedApp({
      route: "/settings",
    });

    // Settings is a shell with a left nav; the general page holds language,
    // archive and health. Taxonomy and providers are their own routes.
    expect(await screen.findByRole("link", { name: "General" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Tags & taxonomy" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "AI providers" })).toBeInTheDocument();

    expect(screen.getByText("Language Preferences")).toBeInTheDocument();
    expect(screen.getByText("Archive Portability")).toBeInTheDocument();
    expect(await screen.findByText("Server Watch Folder")).toBeInTheDocument();
    expect(screen.getByText("/srv/openkeep/inbox", { exact: false })).toBeInTheDocument();
    expect(await screen.findByText("Processing Activity")).toBeInTheDocument();
    expect(await screen.findByText("OCR Queue")).toBeInTheDocument();
    expect(screen.getByText("System Health")).toBeInTheDocument();
    expect(await screen.findByText("Readiness Checks")).toBeInTheDocument();
    expect(screen.queryByText("[object Object]")).not.toBeInTheDocument();
  });

  it("renders queue depth and provider rows on the AI providers page", async () => {
    server.use(...settingsHandlers());

    renderAuthenticatedApp({
      route: "/settings/providers",
    });

    expect(await screen.findByText("Processing queue")).toBeInTheDocument();
    // Scoped to the page: "Chat" is also a top-nav destination.
    const page = within(screen.getByRole("main"));
    expect(page.getByText("Embedding queue")).toBeInTheDocument();
    expect(page.getByText("Failed recently")).toBeInTheDocument();
    // One row per pipeline stage, each naming the provider actually in use.
    expect(page.getByText("Parsing")).toBeInTheDocument();
    expect(page.getByText("Embeddings")).toBeInTheDocument();
    expect(page.getByText("Chat")).toBeInTheDocument();
    expect(page.getAllByText("Local OCR").length).toBeGreaterThan(0);
    expect(page.getByText("Recent jobs")).toBeInTheDocument();
    expect(screen.queryByText("[object Object]")).not.toBeInTheDocument();
  });

  it("shows a stable error state when the provider status fails to load", async () => {
    server.use(
      http.get(apiUrl("/api/health"), () => HttpResponse.json(makeHealthResponse())),
      http.get(apiUrl("/api/auth/tokens"), () => HttpResponse.json([])),
      http.get(apiUrl("/api/health/providers"), () =>
        HttpResponse.json(makeHealthProvidersResponse()),
      ),
      http.get(apiUrl("/api/health/status"), () =>
        HttpResponse.json(
          { message: "Processing status failed" },
          { status: 500 },
        ),
      ),
      http.get(apiUrl("/api/health/ready"), () =>
        HttpResponse.json(makeReadinessResponse()),
      ),
    );

    renderAuthenticatedApp({
      route: "/settings/providers",
    });

    expect(
      await screen.findByText("Failed to load provider status."),
    ).toBeInTheDocument();
  });

  it("runs a watch-folder scan from settings", async () => {
    server.use(
      ...settingsHandlers(),
      http.post(apiUrl("/api/archive/watch-folder/scan"), async ({ request }) => {
        const body = (await request.json()) as { dryRun: boolean };
        expect(body).toEqual({ dryRun: true });
        return HttpResponse.json(makeWatchFolderScanResponse({ dryRun: true }));
      }),
    );

    const { user } = renderAuthenticatedApp({
      route: "/settings",
    });

    await user.click(
      await screen.findByRole("button", { name: /scan watch folder/i }),
    );

    expect(await screen.findByText("Watch Folder Scan")).toBeInTheDocument();
    expect(screen.getByText("Path: /watch-folder")).toBeInTheDocument();
    expect(screen.getByText("Current scan results")).toBeInTheDocument();
    expect(screen.getByText("/watch-folder/invoice.pdf")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /open document/i })).toHaveAttribute(
      "href",
      "/documents/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    );

    await user.click(screen.getByText(/inspect extracted fields/i));

    expect(await screen.findByText("Found values")).toBeInTheDocument();
    expect(screen.getByText("Acme Corp")).toBeInTheDocument();
    expect(screen.getByText("123.45 EUR")).toBeInTheDocument();
    expect(screen.getByText("Missing key fields")).toBeInTheDocument();
    expect(screen.getByText("Due Date")).toBeInTheDocument();
    expect(screen.getByText("Reference Number")).toBeInTheDocument();
    expect(screen.queryByText("None missing.")).not.toBeInTheDocument();
  });

  it("lists only the files a dry run would reject as issues", async () => {
    const planned = {
      action: "planned" as const,
      destinationPath: null,
      documentId: null,
      mimeType: "application/pdf",
      failureCode: null,
      detail: null,
    };
    server.use(
      ...settingsHandlers(),
      http.post(apiUrl("/api/archive/watch-folder/scan"), () =>
        HttpResponse.json(
          makeWatchFolderScanResponse({
            dryRun: true,
            items: [
              { ...planned, path: "/in/new.pdf", reason: "would_import" },
              { ...planned, path: "/in/known.pdf", reason: "would_skip_duplicate" },
              {
                ...planned,
                path: "/in/tool.exe",
                reason: "would_fail_unsupported",
                failureCode: "mime_type_not_allowed",
              },
            ],
          }),
        ),
      ),
    );
    const { user } = renderAuthenticatedApp({ route: "/settings" });
    await user.click(await screen.findByRole("button", { name: /scan watch folder/i }));

    // Issues repeat a file that the results above already list.
    expect(await screen.findAllByText("/in/tool.exe")).toHaveLength(2);
    expect(screen.getAllByText("/in/new.pdf")).toHaveLength(1);
    expect(screen.getAllByText("/in/known.pdf")).toHaveLength(1);
  });

  it("saves language preference changes from settings", async () => {
    server.use(...settingsHandlers());
    const updatePreferences = vi.fn().mockResolvedValue(undefined);

    const { user } = renderAuthenticatedApp({
      route: "/settings",
      authState: { updatePreferences },
    });

    const comboboxes = await screen.findAllByRole("combobox");
    await user.click(comboboxes[0]!);
    await user.click(await screen.findByRole("option", { name: "German" }));
    await user.click(await screen.findByRole("button", { name: /save preferences/i }));

    await waitFor(() => {
      expect(updatePreferences).toHaveBeenCalledWith({
        uiLanguage: "de",
        aiProcessingLanguage: "en",
        aiChatLanguage: "en",
      });
    });

    expect(screen.getByText("Preferences saved.")).toBeInTheDocument();
  });

  it("renders the settings screen in German when the UI preference is German", async () => {
    server.use(...settingsHandlers());

    renderAuthenticatedApp({
      route: "/settings",
      authState: {
        user: makeUser({
          preferences: {
            uiLanguage: "de" as const,
            aiProcessingLanguage: "en" as const,
            aiChatLanguage: "en" as const,
          },
        }) as never,
      },
    });

    expect(
      await screen.findByRole("link", { name: "Allgemein" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Tags & Taxonomie" })).toBeInTheDocument();
    expect(screen.getByText("Spracheinstellungen")).toBeInTheDocument();
    expect(screen.getByText("Archiv-Portabilität")).toBeInTheDocument();
  });

  it("creates a new tag via taxonomy management", async () => {
    const createCalls: unknown[] = [];

    server.use(
      ...settingsHandlers({ tags: [] }),
      http.post(apiUrl("/api/taxonomies/tags"), async ({ request }) => {
        const body = await request.json();
        createCalls.push(body);
        return HttpResponse.json({
          id: "new-tag-id",
          name: (body as { name: string }).name,
          slug: "urgent",
        });
      }),
    );

    const { user } = renderAuthenticatedApp({
      route: "/settings/taxonomy",
    });

    // One list with a kind switcher, not three stacked cards.
    expect(
      await screen.findByRole("tab", { name: "Correspondents" }),
    ).toBeInTheDocument();

    await user.type(await screen.findByPlaceholderText("New entry…"), "Urgent");
    await user.click(screen.getByRole("button", { name: /^add$/i }));

    await waitFor(() => {
      expect(createCalls).toEqual([{ name: "Urgent" }]);
    });
  });

  it("deletes a correspondent via taxonomy management", async () => {
    const deleteCalls: string[] = [];

    server.use(
      ...settingsHandlers(),
      http.delete(apiUrl("/api/taxonomies/correspondents/:id"), ({ params }) => {
        deleteCalls.push(params.id as string);
        return new HttpResponse(null, { status: 204 });
      }),
    );

    const { user } = renderAuthenticatedApp({
      route: "/settings/taxonomy",
    });

    // The list opens on tags; switch kinds, select the row, then act on the
    // selection through the bulk bar.
    await user.click(await screen.findByRole("tab", { name: "Correspondents" }));
    await user.click(await screen.findByRole("checkbox", { name: "Acme Corp" }));
    expect(screen.getByText("selected")).toHaveTextContent("1 selected");

    await user.click(screen.getByRole("button", { name: /^delete$/i }));

    // Bulk deletion is permanent, so it asks first and nothing has happened yet.
    const dialog = await screen.findByRole("alertdialog");
    expect(deleteCalls).toEqual([]);
    await user.click(within(dialog).getByRole("button", { name: /^delete$/i }));

    await waitFor(() => {
      expect(deleteCalls).toEqual(["2"]);
    });
  });

  describe("bulk merge target", () => {
    const tags = ["Bills", "Invoices", "Letters"].map((name) => ({
      id: name.toLowerCase(),
      name,
      slug: name.toLowerCase(),
    }));

    async function pickInvoicesAsTarget() {
      server.use(...settingsHandlers({ tags }));
      const { user } = renderAuthenticatedApp({ route: "/settings/taxonomy" });
      await user.click(await screen.findByRole("checkbox", { name: "Bills" }));
      await user.click(screen.getByRole("combobox"));
      await user.click(await screen.findByRole("option", { name: "Invoices" }));
      expect(screen.getByRole("combobox")).toHaveTextContent("Invoices");
      return user;
    }
    const mergeButton = () => screen.getByRole("button", { name: "Merge into…" });

    it("does not follow to another kind", async () => {
      const user = await pickInvoicesAsTarget();
      await user.click(screen.getByRole("tab", { name: "Correspondents" }));
      await user.click(await screen.findByRole("checkbox", { name: "Acme Corp" }));
      expect(mergeButton()).toBeDisabled();
    });

    it("is dropped once it is ticked itself", async () => {
      const user = await pickInvoicesAsTarget();
      expect(mergeButton()).toBeEnabled();
      await user.click(screen.getByRole("checkbox", { name: "Invoices" }));
      expect(mergeButton()).toBeDisabled();
    });

    it("stays visible when the filter does not match it", async () => {
      const user = await pickInvoicesAsTarget();
      await user.click(screen.getByRole("combobox"));
      const options = await screen.findByRole("listbox");
      await user.type(within(options).getByRole("textbox"), "lett");
      expect(within(options).getAllByRole("option").map((option) => option.textContent)).toEqual([
        "Invoices",
        "Letters",
      ]);
    });
  });

  it("exports and displays the archive snapshot", async () => {
    server.use(
      ...settingsHandlers(),
      http.get(apiUrl("/api/archive/export"), () =>
        HttpResponse.json({
          version: 1,
          exportedAt: "2026-03-22T12:00:00.000Z",
          documents: [{ id: "doc-1", title: "Test Document" }],
          taxonomies: { tags: [], correspondents: [], documentTypes: [] },
        }),
      ),
    );

    const { user } = renderAuthenticatedApp({
      route: "/settings",
    });

    expect(await screen.findByText("Archive Portability")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /export snapshot/i }));

    // The exported JSON should be displayed in the textarea
    await waitFor(() => {
      const textarea = screen.getByPlaceholderText(
        /export a snapshot or paste one here/i,
      ) as HTMLTextAreaElement;
      expect(textarea.value).toContain('"version": 1');
      expect(textarea.value).toContain('"Test Document"');
    });
  });

  it("delegates the settings archive export to a native host when available", async () => {
    server.use(...settingsHandlers());
    const fileSaver = vi.fn(async () => ({ status: "saved" as const }));
    const { user } = renderAuthenticatedApp({
      route: "/settings",
      fileSaver,
    });

    expect(await screen.findByText("Archive Portability")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /export snapshot/i }));

    await waitFor(() => {
      expect(fileSaver).toHaveBeenCalledWith({ kind: "archive-export" });
    });
  });

  it("replaces the archive only after a confirmation and shows the result", async () => {
    const importCalls: unknown[] = [];

    server.use(
      ...settingsHandlers(),
      http.post(apiUrl("/api/archive/import"), async ({ request }) => {
        const body = await request.json();
        importCalls.push(body);
        return HttpResponse.json({
          imported: true,
          mode: "replace",
          documentCount: 0,
          fileCount: 0,
        });
      }),
    );

    const { user } = renderAuthenticatedApp({
      route: "/settings",
    });

    expect(await screen.findByText("Archive Portability")).toBeInTheDocument();

    const textarea = screen.getByPlaceholderText(
      /export a snapshot or paste one here/i,
    ) as HTMLTextAreaElement;

    const snapshotJson = JSON.stringify({ version: 1, documents: [] });
    await user.clear(textarea);
    // user.type() interprets `{` as a keyboard modifier; use click + paste instead
    await user.click(textarea);
    await user.paste(snapshotJson);

    await user.click(screen.getByRole("button", { name: /import snapshot/i }));
    const question = await screen.findByRole("alertdialog", { name: "Replace the archive?" });
    await user.click(within(question).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(importCalls).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: /import snapshot/i }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Replace" }),
    );

    await waitFor(() => {
      expect(importCalls.length).toBe(1);
      expect((importCalls[0] as { mode: string }).mode).toBe("replace");
    });

    expect(await screen.findByText("Last Import Result")).toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: "Import mode" }));
    await user.click(await screen.findByRole("option", { name: "Merge" }));
    await user.click(screen.getByRole("button", { name: /import snapshot/i }));
    await waitFor(() => expect(importCalls).toHaveLength(2));
    expect(importCalls[1]).toMatchObject({ mode: "merge" });
  });
});
