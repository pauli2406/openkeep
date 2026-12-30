import type { SearchDocumentsRequest } from "@openkeep/types";

import type { SearchDocumentsQueryDto } from "./dto/document.dto";

/** Every query parameter that is not about order or paging is a filter. */
export const toListDocumentsRequest = ({
  query,
  sort,
  direction,
  page,
  pageSize,
  ...filters
}: SearchDocumentsQueryDto): SearchDocumentsRequest => ({
  query,
  filters,
  sort,
  direction,
  page,
  pageSize,
});
