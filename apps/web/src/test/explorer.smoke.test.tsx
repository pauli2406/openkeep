import { screen, waitFor, within } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { apiUrl } from "./api-url";
import { renderAuthenticatedApp } from "./render-app";
import { makeDocument, makeSearchDocumentsResponse } from "./fixtures";
import { server } from "./msw-server";

describe("explorer smoke", () => {
  it("renders the documents explorer with list and facet sidebar", async () => {
    server.use(
      http.get(apiUrl("/api/documents/facets"), () =>
        HttpResponse.json({
          years: [{ year: 2026, count: 2 }],
          correspondents: [
            {
              id: "22222222-2222-2222-2222-222222222222",
              name: "Adidas",
              slug: "adidas",
              count: 2,
            },
          ],
          documentTypes: [
            {
              id: "33333333-3333-3333-3333-333333333333",
              name: "Invoice",
              slug: "invoice",
              count: 2,
            },
          ],
          tags: [],
          amountRange: { min: 10, max: 200 },
          statuses: [{ status: "ready", count: 2 }],
        }),
      ),
      http.get(apiUrl("/api/documents"), () =>
        HttpResponse.json({
          items: [
            makeDocument({ title: "Adidas Invoice March" }),
            makeDocument({
              id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
              title: "Adidas Receipt February",
            }),
          ],
          total: 2,
          page: 1,
          pageSize: 20,
          appliedFilters: {},
        }),
      ),
    );

    renderAuthenticatedApp({ route: "/documents" });

    expect(await screen.findByRole("heading", { name: /documents/i })).toBeInTheDocument();
    expect(screen.getByText("Filters")).toBeInTheDocument();
    expect(await screen.findByText("Adidas Invoice March")).toBeInTheDocument();
    expect(screen.getByText("Adidas")).toBeInTheDocument();
  });

  it("renders the correspondent detail page while its summary is pending", async () => {
    server.use(
      http.get(apiUrl("/api/correspondents/adidas/insights"), () => {
        return HttpResponse.json({
          correspondent: {
            id: "22222222-2222-2222-2222-222222222222",
            name: "Adidas",
            slug: "adidas",
            summaryGeneratedAt: null,
            intelligenceGeneratedAt: null,
          },
          summaryStatus: "pending",
          summary: null,
          intelligenceStatus: "pending",
          intelligence: null,
          stats: {
            documentCount: 2,
            totalAmount: 239.49,
            currency: "EUR",
            dateRange: { from: "2026-02-18", to: "2026-03-10" },
            avgConfidence: 0.92,
          },
          documentTypeBreakdown: [{ name: "Invoice", count: 2 }],
          timeline: [{ month: "2026-03", count: 2 }],
          recentDocuments: [],
          upcomingDeadlines: [],
        });
      }),
      http.get(apiUrl("/api/documents"), () =>
        HttpResponse.json({
          items: [makeDocument({ title: "Adidas Invoice March" })],
          total: 1,
          page: 1,
          pageSize: 20,
          appliedFilters: {},
        }),
      ),
    );

    renderAuthenticatedApp({ route: "/correspondents/adidas" });

    expect(await screen.findByRole("heading", { name: /^adidas$/i })).toBeInTheDocument();
    expect(
      await screen.findByText(/intelligence generation is in progress/i),
    ).toBeInTheDocument();
  });

  it("polls the explorer while visible documents are still processing", async () => {
    let hits = 0;

    server.use(
      http.get(apiUrl("/api/documents/facets"), () =>
        HttpResponse.json({
          years: [{ year: 2026, count: 1 }],
          correspondents: [],
          documentTypes: [],
          tags: [],
          amountRange: { min: null, max: null },
          statuses: [{ status: "processing", count: 1 }],
        }),
      ),
      // The poll runs every 25ms under test, so the document has to stay
      // processing for a few reads — otherwise a slow first render can land
      // after it already flipped and the processing state is never observable.
      http.get(apiUrl("/api/documents"), () => {
        hits += 1;
        const done = hits > 3;
        return HttpResponse.json({
          items: [
            makeDocument({
              title: done ? "Processed Invoice" : "Processing Invoice",
              status: done ? "ready" : "processing",
              latestProcessingJob: {
                ...makeDocument().latestProcessingJob!,
                status: done ? "completed" : "running",
              },
            }),
          ],
          total: 1,
          page: 1,
          pageSize: 20,
          appliedFilters: {},
        });
      }),
    );

    renderAuthenticatedApp({ route: "/documents" });

    expect(await screen.findByText("Processing Invoice")).toBeInTheDocument();

    await waitFor(() => expect(screen.getByText("Processed Invoice")).toBeInTheDocument());
    expect(hits).toBeGreaterThan(1);
  });

  it("renders timeline buckets even when the API returns an invalid month", async () => {
    server.use(
      http.get(apiUrl("/api/documents/facets"), () =>
        HttpResponse.json({
          years: [{ year: 2026, count: 1 }],
          correspondents: [],
          documentTypes: [],
          tags: [],
          amountRange: { min: null, max: null },
          statuses: [],
        }),
      ),
      http.get(apiUrl("/api/documents/timeline"), () =>
        HttpResponse.json({
          years: [
            {
              year: 2026,
              count: 1,
              months: [
                {
                  month: 13,
                  count: 1,
                  topCorrespondents: ["Adidas"],
                  topTypes: ["Invoice"],
                },
              ],
            },
          ],
        }),
      ),
    );

    renderAuthenticatedApp({ route: "/documents?view=timeline" });

    expect(await screen.findByRole("heading", { name: /documents/i })).toBeInTheDocument();
    // the out-of-range month is skipped; nothing valid remains
    expect(
      await screen.findByText("No dated documents match the current filters."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/undefined/)).not.toBeInTheDocument();
  });

  it("requests the correct month end when expanding a timeline bucket", async () => {
    let requestedDateTo: string | null = null;

    server.use(
      http.get(apiUrl("/api/documents/facets"), () =>
        HttpResponse.json({
          years: [{ year: 2026, count: 1 }],
          correspondents: [],
          documentTypes: [],
          tags: [],
          amountRange: { min: null, max: null },
          statuses: [],
        }),
      ),
      http.get(apiUrl("/api/documents/timeline"), () =>
        HttpResponse.json({
          years: [
            {
              year: 2026,
              count: 1,
              months: [
                {
                  month: 4,
                  count: 1,
                  topCorrespondents: ["Adidas"],
                  topTypes: ["Invoice"],
                },
              ],
            },
          ],
        }),
      ),
      http.get(apiUrl("/api/documents"), ({ request }) => {
        const url = new URL(request.url);
        // the timeline's unpaid-marker query also hits this endpoint
        // (sorted by dueDate, no dateTo) — only record the month expansion
        const dateTo = url.searchParams.get("dateTo");
        if (dateTo) requestedDateTo = dateTo;
        if (dateTo === "2026-04-30") {
          return HttpResponse.json({
            items: [makeDocument({ issueDate: "2026-04-15", dueDate: "2026-04-30" })],
            total: 1,
            page: 1,
            pageSize: 8,
            appliedFilters: {},
          });
        }
        return HttpResponse.json({
          items: [],
          total: 0,
          page: 1,
          pageSize: 100,
          appliedFilters: {},
        });
      }),
    );

    const { user } = renderAuthenticatedApp({ route: "/documents?view=timeline" });

    expect(await screen.findByRole("heading", { name: /documents/i })).toBeInTheDocument();
    expect(await screen.findByText(/Apr 2026/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /apr 2026/i }));

    await waitFor(() => {
      expect(requestedDateTo).toBe("2026-04-30");
    });
  });

  it("supports selecting multiple documents and deleting them in batch", async () => {
    let documents = [
      makeDocument({ id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", title: "Adidas Invoice March" }),
      makeDocument({
        id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
        title: "Adidas Receipt February",
      }),
      makeDocument({
        id: "cccccccc-cccc-cccc-cccc-cccccccccccc",
        title: "Archive Export",
      }),
    ];

    server.use(
      http.get(apiUrl("/api/documents/facets"), () =>
        HttpResponse.json({
          years: [{ year: 2026, count: documents.length }],
          correspondents: [
            {
              id: "22222222-2222-2222-2222-222222222222",
              name: "Adidas",
              slug: "adidas",
              count: 2,
            },
          ],
          documentTypes: [
            {
              id: "33333333-3333-3333-3333-333333333333",
              name: "Invoice",
              slug: "invoice",
              count: 2,
            },
          ],
          tags: [],
          amountRange: { min: 10, max: 200 },
          statuses: [{ status: "ready", count: documents.length }],
        }),
      ),
      http.get(apiUrl("/api/documents"), () =>
        HttpResponse.json({
          items: documents,
          total: documents.length,
          page: 1,
          pageSize: 20,
          appliedFilters: {},
        }),
      ),
      http.delete(apiUrl("/api/documents/:id"), ({ params }) => {
        documents = documents.filter((document) => document.id !== params.id);
        return HttpResponse.json({ deleted: true });
      }),
    );

    const { user } = renderAuthenticatedApp({ route: "/documents" });

    expect(await screen.findByText("Adidas Invoice March")).toBeInTheDocument();

    // row checkboxes drive selection directly; no separate mode toggle
    await user.click(screen.getByRole("checkbox", { name: "Adidas Invoice March" }));
    await user.click(screen.getByRole("checkbox", { name: "Adidas Receipt February" }));

    expect(screen.getByText(/^selected$/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^delete$/i }));
    expect(
      await screen.findByRole("heading", { name: /delete 2 documents/i }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /delete now/i }));

    await waitFor(() => {
      expect(screen.queryByText("Adidas Invoice March")).not.toBeInTheDocument();
      expect(screen.queryByText("Adidas Receipt February")).not.toBeInTheDocument();
    });
    expect(screen.getByText("Archive Export")).toBeInTheDocument();
  });

  it("lets the dossier fix the category, and the hint flips to set-by-you", async () => {
    let categorySource: string | null = "deterministic";
    let categoryId: string | null = "44444444-4444-4444-4444-444444444444";
    const patches: Array<{ categoryId: string | null }> = [];

    server.use(
      http.get(apiUrl("/api/taxonomies/categories"), () =>
        HttpResponse.json([
          {
            id: "44444444-4444-4444-4444-444444444444",
            name: "Housing",
            slug: "housing",
            builtin: true,
          },
          {
            id: "55555555-5555-5555-5555-555555555555",
            name: "Insurance",
            slug: "insurance",
            builtin: true,
          },
        ]),
      ),
      http.patch(apiUrl("/api/taxonomies/correspondents/:id"), async ({ request }) => {
        const body = (await request.json()) as { categoryId: string | null };
        patches.push({ categoryId: body.categoryId });
        categoryId = body.categoryId;
        categorySource = "manual";
        return HttpResponse.json({ id: "22222222-2222-2222-2222-222222222222" });
      }),
      http.get(apiUrl("/api/correspondents/adidas/insights"), () =>
        HttpResponse.json({
          correspondent: {
            id: "22222222-2222-2222-2222-222222222222",
            name: "Adidas",
            slug: "adidas",
            categoryId,
            categoryName: categoryId === null ? null : "Housing",
            categorySource,
            summaryGeneratedAt: null,
            intelligenceGeneratedAt: null,
          },
          summaryStatus: "ready",
          summary: "Adidas is a recurring retailer in your archive.",
          intelligenceStatus: "ready",
          intelligence: null,
          stats: {
            documentCount: 2,
            totalAmount: null,
            currency: null,
            dateRange: { from: "2026-01-01", to: "2026-03-01" },
            avgConfidence: null,
          },
          documentTypeBreakdown: [],
          timeline: [],
        }),
      ),
      http.get(apiUrl("/api/documents"), () =>
        HttpResponse.json(makeSearchDocumentsResponse([])),
      ),
    );

    const { user } = renderAuthenticatedApp({ route: "/correspondents/adidas" });

    // The automatic assignment is visible with its source.
    const picker = await screen.findByLabelText(/category/i);
    expect(screen.getByText("assigned automatically")).toBeInTheDocument();

    // Fixing it stamps manual and the hint flips.
    await user.click(picker);
    await user.click(await screen.findByRole("option", { name: "Insurance" }));
    expect(await screen.findByText("set by you")).toBeInTheDocument();
    expect(patches).toEqual([
      { categoryId: "55555555-5555-5555-5555-555555555555" },
    ]);
  });

  it("groups by category, and a block click filters the list", async () => {
    server.use(
      http.get(apiUrl("/api/documents/facets"), () =>
        HttpResponse.json({
          years: [{ year: 2026, count: 3 }],
          correspondents: [],
          documentTypes: [],
          tags: [],
          categories: [
            {
              id: "44444444-4444-4444-4444-444444444444",
              name: "Housing",
              slug: "housing",
              count: 2,
              topCorrespondents: ["Stadtwerke"],
            },
            {
              id: "55555555-5555-5555-5555-555555555555",
              name: "Insurance",
              slug: "insurance",
              count: 1,
              topCorrespondents: ["HUK"],
            },
          ],
          uncategorizedCount: 1,
          amountRange: { min: null, max: null },
          statuses: [],
        }),
      ),
      http.get(apiUrl("/api/documents"), ({ request }) => {
        const url = new URL(request.url);
        return HttpResponse.json(
          makeSearchDocumentsResponse(
            url.searchParams.get("categoryIds")
              ? [makeDocument({ title: "Stromabrechnung" })]
              : [],
          ),
        );
      }),
    );

    const { user } = renderAuthenticatedApp({
      route: "/documents?view=groups&groupBy=categories",
    });

    // Category blocks with counts and top correspondents. "Housing" also
    // appears in the sidebar facet, so target the block by its full label.
    const housingBlock = await screen.findByRole("button", { name: /Housing 2 Stadtwerke/ });
    expect(housingBlock).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Insurance 1 HUK/ })).toBeInTheDocument();
    // The uncategorized bucket is honest, not hidden.
    expect(screen.getByRole("button", { name: /Uncategorized 1/ })).toBeInTheDocument();

    // Clicking a block opens the filtered list.
    await user.click(housingBlock);
    expect(await screen.findByText("Stromabrechnung")).toBeInTheDocument();
  });

  it("sends the active filters to the facets endpoint and labels groups with the dominant type", async () => {
    const facetUrls: string[] = [];

    server.use(
      http.get(apiUrl("/api/documents/facets"), ({ request }) => {
        facetUrls.push(new URL(request.url).search);
        return HttpResponse.json({
          years: [{ year: 2026, count: 2 }],
          correspondents: [
            {
              id: "22222222-2222-2222-2222-222222222222",
              name: "Stadtwerke",
              slug: "stadtwerke",
              count: 84,
              dominantTypeName: "Utility Bill",
            },
            {
              id: "44444444-4444-4444-4444-444444444444",
              name: "Finanzamt",
              slug: "finanzamt",
              count: 12,
              // Correspondents with no typed documents still render (#74).
              dominantTypeName: null,
            },
          ],
          documentTypes: [],
          tags: [],
          amountRange: { min: null, max: null },
          statuses: [],
        });
      }),
      http.get(apiUrl("/api/documents"), () =>
        HttpResponse.json({
          items: [],
          total: 0,
          page: 1,
          pageSize: 20,
          appliedFilters: {},
        }),
      ),
    );

    renderAuthenticatedApp({
      route: "/documents?view=groups&statuses=ready",
    });

    // The sidebar lists correspondents too, so scope to the groups blocks.
    const block = (await screen.findAllByRole("button", { name: /Stadtwerke/ })).find(
      (candidate) => candidate.textContent?.includes("84"),
    );
    expect(block).toBeDefined();
    // #74: the dominant type is shown per block, no longer capped at four.
    expect(block!.textContent).toContain("Utility Bill");
    expect(
      screen.getAllByRole("button", { name: /Finanzamt/ }).some((candidate) =>
        candidate.textContent?.includes("12"),
      ),
    ).toBe(true);

    // #73: facet counts are scoped to the active filters, so the request has
    // to carry them. Paging is meaningless for an aggregate and is stripped.
    await waitFor(() => expect(facetUrls.length).toBeGreaterThan(0));
    expect(facetUrls[0]).toContain("statuses=ready");
    expect(facetUrls[0]).not.toContain("pageSize");
  });

  it("pages through the document list and returns when the last page empties", async () => {
    let total = 45;
    const facets = {
      years: [],
      correspondents: [],
      documentTypes: [],
      tags: [],
      amountRange: { min: null, max: null },
      statuses: [],
    };
    server.use(
      http.get(apiUrl("/api/documents/facets"), () => HttpResponse.json(facets)),
      http.get(apiUrl("/api/documents"), ({ request }) => {
        const page = Number(new URL(request.url).searchParams.get("page") ?? 1);
        const first = (page - 1) * 20 + 1;
        const count = Math.max(0, Math.min(20, total - first + 1));
        return HttpResponse.json({
          items: Array.from({ length: count }, (_, index) =>
            makeDocument({
              id: `00000000-0000-4000-8000-${String(first + index).padStart(12, "0")}`,
              title: `Letter ${first + index}`,
            }),
          ),
          total,
          page,
          pageSize: 20,
          appliedFilters: {},
        });
      }),
      http.delete(apiUrl("/api/documents/:id"), () => {
        total -= 1;
        return HttpResponse.json({ deleted: true });
      }),
    );
    const { user } = renderAuthenticatedApp({ route: "/documents" });

    expect(await screen.findByText("Showing 1–20 of 45")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous page" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(await screen.findByText("Showing 21–40 of 45")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(await screen.findByText("Showing 41–45 of 45")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled();

    await user.click(screen.getByRole("checkbox", { name: "Select all" }));
    await user.click(screen.getByRole("button", { name: /^delete/i }));
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: /delete/i }),
    );
    expect(await screen.findByText("Showing 21–40 of 40")).toBeInTheDocument();
  });
});
