import { describe, expect, it, vi } from "vitest";

import { DocumentsController } from "../src/documents/documents.controller";
import { SearchController } from "../src/search/search.controller";

describe("document list endpoints", () => {
  it("apply the same filters on /search/documents as on /documents", async () => {
    const listDocuments = vi.fn();
    const documentsService = { listDocuments } as never;
    const filters = {
      year: 2025,
      statuses: ["ready"],
      correspondentIds: ["c1"],
      documentTypeIds: ["t1"],
      categoryIds: ["k1"],
      uncategorized: true,
      amountMin: 10,
      amountMax: 20,
      openTasksOnly: true,
    };
    const paging = { sort: "dueDate", direction: "asc", page: 2, pageSize: 50 };
    const query = { query: "Strom", ...filters, ...paging } as never;
    const principal = { userId: "user-1" } as never;

    await new SearchController(documentsService, {} as never).searchDocuments(query, principal);
    await new DocumentsController(documentsService).listDocuments(query, principal);

    const expected = [{ query: "Strom", filters, ...paging }, "user-1"];
    expect(listDocuments.mock.calls).toEqual([expected, expected]);
  });
});
