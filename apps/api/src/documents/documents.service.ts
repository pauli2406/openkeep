import {
  BadRequestException,
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import {
  auditEvents,
  correspondents,
  documentFiles,
  documentTagLinks,
  documentTextBlocks,
  documentTypes,
  documents,
  processingJobs,
  tags,
  users,
} from "@openkeep/db";
import type {
  AnswerQueryRequest,
  AnswerQueryResponse,
  AuditEvent,
  BatchReprocessDocumentsRequest,
  BatchReprocessDocumentsResponse,
  DeleteDocumentResponse,
  Document,
  UploadDocumentResponse,
  DocumentMetadata,
  DocumentTextBlock,
  DocumentHistoryResponse,
  EmbeddingProvider,
  EmbeddingStatus,
  ListReviewDocumentsRequest,
  ManualOverrideField,
  ManualOverrides,
  ProcessingJobSummary,
  ReindexEmbeddingsRequest,
  ResolveReviewRequest,
  RequeueDocumentProcessingRequest,
  ReviewReason,
  SemanticMatchedChunk,
  SemanticSearchRequest,
  SemanticSearchResponse,
  SearchDocumentsRequest,
  SearchDocumentsResponse,
  UpdateDocumentInput,
  UploadDocumentMetadata,
  BulkDocumentsResponse,
  BulkSetDocumentTypeRequest,
  BulkTagDocumentsRequest,
} from "@openkeep/types";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { createHash } from "crypto";
import { lookup as lookupMimeType } from "mime-types";
import type { Readable } from "stream";

import { type AuthenticatedPrincipal } from "../auth/auth.types";
import { shareArchive } from "../common/db/archive-lock";
import { DatabaseService, type DatabaseTransaction } from "../common/db/database.service";
import { MetricsService } from "../common/metrics/metrics.service";
import { ObjectStorageService } from "../common/storage/storage.service";
import { CorrespondentIntelligenceService } from "../explorer/correspondent-intelligence.service";
import { BossService } from "../processing/boss.service";
import { annotateCitationUsage, buildCitationQuote } from "../processing/citation-usage.util";
import { DOCUMENT_PROCESSING_QUEUE } from "../processing/constants";
import { padEmbedding, serializeHalfVector } from "../processing/embedding.util";
import { LlmAnswerProvider } from "../processing/llm-answer.provider";
import { LlmService } from "../processing/llm.service";
import { dateToIso, normalizeCurrencyCode, parseDateOnly } from "../processing/normalization.util";
import { ProcessingService } from "../processing/processing.service";
import {
  CITATION_MIN_SCORE,
  DOCUMENT_QA_HISTORY_TURNS,
  shouldUseFullDocumentContext,
} from "../processing/relevance.constants";
import { rankHybridResults } from "../search/semantic-ranking.util";

interface UploadDocumentInput {
  /** Makes the upload repeatable: a second one with the same id finishes the first. */
  id?: string;
  principal: AuthenticatedPrincipal;
  buffer: Buffer;
  filename: string;
  mimeType?: string;
  metadata?: Partial<UploadDocumentMetadata>;
}

interface DocumentRow {
  id: string;
  title: string;
  source: Document["source"];
  mimeType: string;
  status: Document["status"];
  language: string | null;
  issueDate: Date | null;
  dueDate: Date | null;
  taskCompletedAt: Date | null;
  expiryDate: Date | null;
  amount: string | number | null;
  currency: string | null;
  referenceNumber: string | null;
  holderName: string | null;
  issuingAuthority: string | null;
  confidence: string | number | null;
  reviewStatus: Document["reviewStatus"];
  reviewReasons: ReviewReason[];
  reviewedAt: Date | null;
  reviewNote: string | null;
  searchablePdfStorageKey: string | null;
  parseProvider: Document["parseProvider"];
  chunkCount: number;
  embeddingStatus: EmbeddingStatus;
  embeddingProvider: EmbeddingProvider | null;
  embeddingModel: string | null;
  lastProcessingError: string | null;
  metadata: Record<string, unknown>;
  createdAt: Date;
  processedAt: Date | null;
  checksum: string;
  storageKey: string;
  correspondentId: string | null;
  correspondentName: string | null;
  correspondentSlug: string | null;
  documentTypeId: string | null;
  documentTypeName: string | null;
  documentTypeSlug: string | null;
  documentTypeDescription: string | null;
  documentTypeRequiredFields: Document["documentType"] extends infer T
    ? T extends { requiredFields: infer Fields }
      ? Fields | null
      : null
    : null;
}

/** Where the original with this SHA-256 is stored. */
export const contentKey = (checksum: string): string => `documents/${checksum}`;

/** Document candidates ranked by their nearest chunk distance per query. */
const VECTOR_CANDIDATE_LIMIT = 200;
/** Lower bound for keyword candidates when the caller requests a small page. */
const KEYWORD_CANDIDATE_MIN_LIMIT = 50;

const MANUAL_OVERRIDE_FIELDS: ManualOverrideField[] = [
  "issueDate",
  "dueDate",
  "expiryDate",
  "amount",
  "currency",
  "referenceNumber",
  "holderName",
  "issuingAuthority",
  "correspondentId",
  "documentTypeId",
  "tagIds",
];

@Injectable()
export class DocumentsService {
  private readonly logger = new Logger(DocumentsService.name);

  constructor(
    @Inject(DatabaseService) private readonly databaseService: DatabaseService,
    @Inject(ObjectStorageService) private readonly storageService: ObjectStorageService,
    @Inject(forwardRef(() => ProcessingService))
    private readonly processingService: ProcessingService,
    @Inject(BossService) private readonly bossService: BossService,
    @Inject(MetricsService) private readonly metricsService: MetricsService,
    @Inject(forwardRef(() => CorrespondentIntelligenceService))
    private readonly correspondentIntelligenceService: CorrespondentIntelligenceService,
    @Inject(LlmService) private readonly llmService: LlmService,
    @Inject(LlmAnswerProvider) private readonly llmAnswerProvider: LlmAnswerProvider,
  ) {}

  async uploadDocument(input: UploadDocumentInput): Promise<UploadDocumentResponse> {
    if (input.buffer.length === 0) {
      throw new BadRequestException("Uploaded file is empty");
    }

    if (input.id && (await this.resumeUpload(input.id))) {
      return { ...(await this.getDocument(input.id)), duplicateOf: null };
    }

    const checksum = this.computeChecksum(input.buffer);
    const mimeType =
      input.mimeType ||
      lookupMimeType(input.filename) ||
      "application/octet-stream";
    const title = input.metadata?.title?.trim() || input.filename;
    const source = input.metadata?.source ?? "upload";

    const file = { checksum, buffer: input.buffer, filename: input.filename, mimeType };

    // Store first, without a database connection, so slow storage cannot use up
    // the pool. The transaction then only checks that the object is still there.
    // If it fails, the object stays behind without a record, which is harmless:
    // its key is the checksum, so the next upload of these bytes picks it up.
    const recorded = await this.findFileByChecksum(this.databaseService.db, checksum);
    await this.ensureObject(recorded?.storageKey ?? contentKey(checksum), file);

    const { document, duplicateOf } = await this.databaseService.db.transaction(async (tx) => {
      await shareArchive(tx);
      await this.lockFileChecksum(tx, checksum);
      const fileRecord = await this.ensureStoredFile(tx, file);

      // Any document already pointing at this file record means the same bytes
      // are in the archive. We still create a new document — that is deliberate,
      // a file can legitimately be filed twice — but the caller has no other way
      // to know, so the response says so (#92).
      const [existingDocument] = await tx
        .select({
          id: documents.id,
          title: documents.title,
          createdAt: documents.createdAt,
        })
        .from(documents)
        .where(eq(documents.fileId, fileRecord.id))
        .orderBy(asc(documents.createdAt), asc(documents.id))
        .limit(1);

      const [created] = await tx
        .insert(documents)
        .values({
          id: input.id,
          ownerUserId: input.principal.userId,
          fileId: fileRecord.id,
          title,
          source,
          mimeType,
        })
        .returning();

      return { document: created, duplicateOf: existingDocument };
    });

    this.metricsService.incrementUploadsTotal();
    await this.recordAuditEvent({
      actorUserId: input.principal.userId,
      documentId: document.id,
      eventType: "document.uploaded",
      payload: {
        source,
        filename: input.filename,
        mimeType,
        checksum,
      },
    });
    await this.processingService.enqueueDocumentProcessing(document.id, false);
    return {
      ...(await this.getDocument(document.id)),
      duplicateOf: duplicateOf
        ? {
            id: duplicateOf.id,
            title: duplicateOf.title,
            createdAt: duplicateOf.createdAt.toISOString(),
          }
        : null,
    };
  }

  /** False if no document has this id yet. */
  private async resumeUpload(documentId: string): Promise<boolean> {
    const [existing] = await this.databaseService.db
      .select({ status: documents.status })
      .from(documents)
      .where(eq(documents.id, documentId))
      .limit(1);
    if (
      existing?.status === "pending" &&
      !(await this.bossService.hasActiveJobForDocument(DOCUMENT_PROCESSING_QUEUE, documentId))
    ) {
      await this.processingService.enqueueDocumentProcessing(documentId, false);
    }
    return existing !== undefined;
  }

  async listDocuments(
    request: SearchDocumentsRequest,
    ownerUserId?: string,
  ): Promise<SearchDocumentsResponse> {
    const filters = request.filters ?? {};
    const sort = request.sort ?? "createdAt";
    const direction = request.direction === "asc" ? "asc" : "desc";
    const page = request.page ?? 1;
    const pageSize = request.pageSize ?? 20;
    const { whereSql, params } = this.buildDocumentFilterQuery(filters, ownerUserId);
    const hasTextQuery = Boolean(request.query?.trim());

    const langRegconfig = `CASE d.language WHEN 'de' THEN 'german'::regconfig WHEN 'en' THEN 'english'::regconfig ELSE 'simple'::regconfig END`;

    let snippetSql = "NULL::text AS snippet";
    let rankSql = "0::float AS rank";
    if (hasTextQuery) {
      params.push(request.query!.trim());
      const placeholder = `$${params.length}`;
      snippetSql = `ts_headline(${langRegconfig}, coalesce(d.full_text, ''), websearch_to_tsquery('simple', ${placeholder}), 'MaxFragments=2, MaxWords=18, MinWords=5') AS snippet`;
      rankSql = `ts_rank_cd(to_tsvector(${langRegconfig}, coalesce(d.full_text, '')), websearch_to_tsquery('simple', ${placeholder})) AS rank`;
    }

    const baseWhere = hasTextQuery
      ? `${whereSql} AND to_tsvector('simple', coalesce(d.full_text, '')) @@ websearch_to_tsquery('simple', $${params.length})`
      : whereSql;

    const normalizedFilters = {
      ...filters,
      correspondentIds:
        filters.correspondentIds && filters.correspondentIds.length > 0
          ? filters.correspondentIds
          : filters.correspondentId
            ? [filters.correspondentId]
            : undefined,
      documentTypeIds:
        filters.documentTypeIds && filters.documentTypeIds.length > 0
          ? filters.documentTypeIds
          : filters.documentTypeId
            ? [filters.documentTypeId]
            : undefined,
      statuses:
        filters.statuses && filters.statuses.length > 0
          ? filters.statuses
          : filters.status
            ? [filters.status]
            : undefined,
    };

    if (normalizedFilters.correspondentIds?.length === 0) {
      delete normalizedFilters.correspondentIds;
    }
    if (normalizedFilters.documentTypeIds?.length === 0) {
      delete normalizedFilters.documentTypeIds;
    }
    if (normalizedFilters.statuses?.length === 0) {
      delete normalizedFilters.statuses;
    }

    if (
      normalizedFilters.correspondentIds &&
      normalizedFilters.correspondentIds.length === 1 &&
      !filters.correspondentId
    ) {
      normalizedFilters.correspondentId = normalizedFilters.correspondentIds[0];
    }
    if (
      normalizedFilters.documentTypeIds &&
      normalizedFilters.documentTypeIds.length === 1 &&
      !filters.documentTypeId
    ) {
      normalizedFilters.documentTypeId = normalizedFilters.documentTypeIds[0];
    }
    if (
      normalizedFilters.statuses &&
      normalizedFilters.statuses.length === 1 &&
      !filters.status
    ) {
      normalizedFilters.status = normalizedFilters.statuses[0];
    }

    const orderColumns = {
      createdAt: "d.created_at",
      issueDate: "d.issue_date",
      dueDate: "d.due_date",
      title: "d.title",
    } as const;
    const orderColumn = orderColumns[sort];

    // Default to relevance sorting when a text query is present and no explicit sort was requested
    const useRelevanceSort = hasTextQuery && !request.sort;
    const orderBySql = useRelevanceSort
      ? `rank DESC, d.id DESC`
      : `${orderColumn} ${direction}, d.id DESC`;

    const totalResult = await this.databaseService.pool.query<{ total: string }>(
      `SELECT count(*)::int AS total FROM documents d WHERE ${baseWhere}`,
      params,
    );

    const listResult = await this.databaseService.pool.query<{
      id: string;
      snippet: string | null;
    }>(
      `SELECT d.id, ${snippetSql}, ${rankSql}
       FROM documents d
       WHERE ${baseWhere}
       ORDER BY ${orderBySql}
       LIMIT $${params.length + 1}
       OFFSET $${params.length + 2}`,
      [...params, pageSize, (page - 1) * pageSize],
    );

    const documentsById = await this.getDocumentsByIds(
      listResult.rows.map((row) => row.id),
      request.query,
    );
    const snippetMap = new Map(
      listResult.rows
        .filter((row) => row.snippet)
        .map((row) => [row.id, [row.snippet as string]]),
    );

    return {
      items: documentsById.map((document) => ({
        ...document,
        snippets: snippetMap.get(document.id) ?? document.snippets,
      })),
      total: Number(totalResult.rows[0]?.total ?? 0),
      page,
      pageSize,
      appliedFilters: normalizedFilters,
    };
  }

  async listReviewDocuments(
    request: ListReviewDocumentsRequest,
  ): Promise<SearchDocumentsResponse> {
    const page = request.page ?? 1;
    const pageSize = request.pageSize ?? 20;
    const params: unknown[] = ["pending"];
    const clauses: string[] = ["d.review_status = $1"];

    if (request.processingStatus) {
      params.push(request.processingStatus);
      clauses.push(`d.status = $${params.length}`);
    }

    if (request.reason) {
      params.push(request.reason);
      clauses.push(`d.review_reasons ? $${params.length}`);
    }

    const totalResult = await this.databaseService.pool.query<{ total: string }>(
      `SELECT count(*)::int AS total
       FROM documents d
       WHERE ${clauses.join(" AND ")}`,
      params,
    );

    const listResult = await this.databaseService.pool.query<{ id: string }>(
      `SELECT d.id
       FROM documents d
       WHERE ${clauses.join(" AND ")}
       ORDER BY d.updated_at DESC, d.id DESC
       LIMIT $${params.length + 1}
       OFFSET $${params.length + 2}`,
      [...params, pageSize, (page - 1) * pageSize],
    );

    return {
      items: await this.getDocumentsByIds(listResult.rows.map((row) => row.id)),
      total: Number(totalResult.rows[0]?.total ?? 0),
      page,
      pageSize,
      appliedFilters: {
        status: request.processingStatus,
      },
    };
  }

  async listExpiringDocuments(input: {
    expiryDateFrom?: string | null;
    expiryDateTo?: string | null;
    limit?: number;
  }): Promise<SearchDocumentsResponse> {
    const page = 1;
    const pageSize = input.limit ?? 20;
    const params: unknown[] = [];
    const clauses: string[] = [
      "d.expiry_date IS NOT NULL",
      "d.status <> 'failed'",
      "(lower(coalesce(dt.slug, '')) LIKE '%contract%' OR lower(coalesce(dt.name, '')) LIKE '%contract%' OR lower(coalesce(dt.name, '')) LIKE '%agreement%' OR lower(coalesce(dt.name, '')) LIKE '%vertrag%')",
    ];

    if (input.expiryDateFrom) {
      params.push(input.expiryDateFrom);
      clauses.push(`d.expiry_date >= $${params.length}::date`);
    }

    if (input.expiryDateTo) {
      params.push(input.expiryDateTo);
      clauses.push(`d.expiry_date <= $${params.length}::date`);
    }

    const totalResult = await this.databaseService.pool.query<{ total: string }>(
      `SELECT count(*)::int AS total
       FROM documents d
       LEFT JOIN document_types dt ON dt.id = d.document_type_id
       WHERE ${clauses.join(" AND ")}`,
      params,
    );

    const listResult = await this.databaseService.pool.query<{ id: string }>(
      `SELECT d.id
       FROM documents d
       LEFT JOIN document_types dt ON dt.id = d.document_type_id
       WHERE ${clauses.join(" AND ")}
       ORDER BY d.expiry_date ASC, d.id DESC
       LIMIT $${params.length + 1}
       OFFSET $${params.length + 2}`,
      [...params, pageSize, 0],
    );

    return {
      items: await this.getDocumentsByIds(listResult.rows.map((row) => row.id)),
      total: Number(totalResult.rows[0]?.total ?? 0),
      page,
      pageSize,
      appliedFilters: {},
    };
  }

  /**
   * Facet counts for the browse UI.
   *
   * Counts respect the caller's active filters, with the usual faceting
   * exception: a dimension never constrains its own counts. Filtering by
   * correspondent A still returns every correspondent's count, so the sidebar
   * can offer B — but it does narrow the type, tag, year and status counts to
   * A's documents. Without that exception, selecting a value would collapse
   * its own group to a single row.
   */
  async getBrowseFacets(
    filters: SearchDocumentsRequest["filters"] = {},
    ownerUserId?: string,
  ) {
    // `d` is the alias every clause from buildDocumentFilterQuery expects.
    const scope = (omit?: keyof NonNullable<SearchDocumentsRequest["filters"]>) => {
      const applied = { ...(filters ?? {}) };
      if (omit === "correspondentIds") {
        delete applied.correspondentIds;
        delete applied.correspondentId;
      } else if (omit === "documentTypeIds") {
        delete applied.documentTypeIds;
        delete applied.documentTypeId;
      } else if (omit === "statuses") {
        delete applied.statuses;
        delete applied.status;
      } else if (omit === "tags") {
        delete applied.tags;
      } else if (omit === "categoryIds") {
        delete applied.categoryIds;
        delete applied.uncategorized;
      } else if (omit === "year") {
        delete applied.year;
      }
      return this.buildDocumentFilterQuery(applied, ownerUserId);
    };

    const yearScope = scope("year");
    const correspondentScope = scope("correspondentIds");
    const typeScope = scope("documentTypeIds");
    const tagScope = scope("tags");
    const categoryScope = scope("categoryIds");
    const statusScope = scope("statuses");
    const amountScope = scope();

    const [
      years,
      correspondentFacets,
      typeFacets,
      tagFacets,
      categoryFacets,
      uncategorizedCount,
      amountRange,
      statusFacets,
    ] =
      await Promise.all([
        this.databaseService.pool.query<{ year: string; count: string }>(
          `SELECT extract(year from coalesce(d.issue_date, d.created_at::date))::int AS year,
                  count(*)::int AS count
           FROM documents d
           WHERE ${yearScope.whereSql}
           GROUP BY year
           ORDER BY year DESC`,
          yearScope.params,
        ),
        // The dominant type per correspondent comes from the same filtered set
        // rather than the dashboard's top-4 list, so every block can be
        // labelled (#74).
        this.databaseService.pool.query<{
          id: string;
          name: string;
          slug: string;
          count: string;
          dominant_type_name: string | null;
        }>(
          `WITH filtered AS (
             SELECT d.correspondent_id, d.document_type_id
             FROM documents d
             WHERE ${correspondentScope.whereSql} AND d.correspondent_id IS NOT NULL
           ),
           ranked AS (
             SELECT correspondent_id,
                    document_type_id,
                    row_number() OVER (
                      PARTITION BY correspondent_id
                      ORDER BY count(*) DESC, document_type_id ASC
                    ) AS rn
             FROM filtered
             WHERE document_type_id IS NOT NULL
             GROUP BY correspondent_id, document_type_id
           )
           SELECT c.id, c.name, c.slug, count(*)::int AS count, dt.name AS dominant_type_name
           FROM filtered f
           INNER JOIN correspondents c ON c.id = f.correspondent_id
           LEFT JOIN ranked r ON r.correspondent_id = c.id AND r.rn = 1
           LEFT JOIN document_types dt ON dt.id = r.document_type_id
           GROUP BY c.id, c.name, c.slug, dt.name
           ORDER BY count DESC, c.name ASC`,
          correspondentScope.params,
        ),
        this.databaseService.pool.query<{
          id: string;
          name: string;
          slug: string;
          count: string;
        }>(
          `SELECT dt.id, dt.name, dt.slug, count(*)::int AS count
           FROM documents d
           INNER JOIN document_types dt ON dt.id = d.document_type_id
           WHERE ${typeScope.whereSql}
           GROUP BY dt.id
           ORDER BY count DESC, dt.name ASC`,
          typeScope.params,
        ),
        this.databaseService.pool.query<{
          id: string;
          name: string;
          slug: string;
          count: string;
        }>(
          `SELECT t.id, t.name, t.slug, count(*)::int AS count
           FROM documents d
           INNER JOIN document_tag_links dtl ON dtl.document_id = d.id
           INNER JOIN tags t ON t.id = dtl.tag_id
           WHERE ${tagScope.whereSql}
           GROUP BY t.id
           ORDER BY count DESC, t.name ASC`,
          tagScope.params,
        ),
        this.databaseService.pool.query<{
          id: string;
          name: string;
          slug: string;
          count: string;
          top_correspondents: string[] | null;
        }>(
          `SELECT cat.id, cat.name, cat.slug, count(*)::int AS count,
                  (array_agg(DISTINCT c.name))[1:3] AS top_correspondents
           FROM documents d
           INNER JOIN correspondents c ON c.id = d.correspondent_id
           INNER JOIN categories cat ON cat.id = c.category_id
           WHERE ${categoryScope.whereSql}
           GROUP BY cat.id, cat.name, cat.slug
           ORDER BY count(*) DESC, cat.name ASC`,
          categoryScope.params,
        ),
        this.databaseService.pool.query<{ count: string }>(
          `SELECT count(*)::int AS count
           FROM documents d
           LEFT JOIN correspondents c ON c.id = d.correspondent_id
           WHERE ${categoryScope.whereSql}
             AND (d.correspondent_id IS NULL OR c.category_id IS NULL)`,
          categoryScope.params,
        ),
        this.databaseService.pool.query<{
          min_amount: string | null;
          max_amount: string | null;
        }>(
          `SELECT min(d.amount)::text AS min_amount,
                  max(d.amount)::text AS max_amount
           FROM documents d
           WHERE ${amountScope.whereSql} AND d.amount IS NOT NULL`,
          amountScope.params,
        ),
        this.databaseService.pool.query<{ status: string; count: string }>(
          `SELECT d.status::text AS status, count(*)::int AS count
           FROM documents d
           WHERE ${statusScope.whereSql}
           GROUP BY d.status
           ORDER BY d.status ASC`,
          statusScope.params,
        ),
      ]);

    return {
      years: years.rows.map((row) => ({
        year: Number(row.year),
        count: Number(row.count),
      })),
      correspondents: correspondentFacets.rows.map((row) => ({
        id: row.id,
        name: row.name,
        slug: row.slug,
        count: Number(row.count),
        dominantTypeName: row.dominant_type_name,
      })),
      documentTypes: typeFacets.rows.map((row) => ({
        id: row.id,
        name: row.name,
        slug: row.slug,
        count: Number(row.count),
      })),
      tags: tagFacets.rows.map((row) => ({
        id: row.id,
        name: row.name,
        slug: row.slug,
        count: Number(row.count),
      })),
      categories: categoryFacets.rows.map((row) => ({
        id: row.id,
        name: row.name,
        slug: row.slug,
        count: Number(row.count),
        topCorrespondents: row.top_correspondents ?? [],
      })),
      uncategorizedCount: Number(uncategorizedCount.rows[0]?.count ?? 0),
      amountRange: {
        min:
          amountRange.rows[0]?.min_amount === null
            ? null
            : Number(amountRange.rows[0]?.min_amount ?? 0),
        max:
          amountRange.rows[0]?.max_amount === null
            ? null
            : Number(amountRange.rows[0]?.max_amount ?? 0),
      },
      statuses: statusFacets.rows.map((row) => ({
        status: row.status,
        count: Number(row.count),
      })),
    };
  }

  async getDocument(documentId: string): Promise<Document> {
    const docs = await this.getDocumentsByIds([documentId]);
    const document = docs[0];

    if (!document) {
      throw new NotFoundException("Document not found");
    }

    return document;
  }

  async getDocumentText(documentId: string): Promise<{
    documentId: string;
    blocks: DocumentTextBlock[];
  }> {
    await this.getDocument(documentId);
    const blocks = await this.databaseService.db
      .select({
        documentId: documentTextBlocks.documentId,
        page: documentTextBlocks.pageNumber,
        lineIndex: documentTextBlocks.lineIndex,
        boundingBox: documentTextBlocks.boundingBox,
        text: documentTextBlocks.text,
      })
      .from(documentTextBlocks)
      .where(eq(documentTextBlocks.documentId, documentId))
      .orderBy(documentTextBlocks.pageNumber, documentTextBlocks.lineIndex);

    return { documentId, blocks };
  }

  async downloadDocument(documentId: string): Promise<{
    filename: string;
    mimeType: string;
    stream: Readable;
  }> {
    const [row] = await this.databaseService.db
      .select({
        storageKey: documentFiles.storageKey,
        originalFilename: documentFiles.originalFilename,
        mimeType: documentFiles.mimeType,
      })
      .from(documents)
      .innerJoin(documentFiles, eq(documents.fileId, documentFiles.id))
      .where(eq(documents.id, documentId))
      .limit(1);

    if (!row) {
      throw new NotFoundException("Document not found");
    }

    const stream = await this.storageService.getObjectStream(row.storageKey);
    if (!stream) {
      throw new NotFoundException("Document file missing from storage");
    }

    return {
      filename: row.originalFilename,
      mimeType: row.mimeType,
      stream: stream as unknown as Readable,
    };
  }

  async downloadSearchableDocument(documentId: string): Promise<{
    filename: string;
    mimeType: string;
    stream: Readable;
  }> {
    const [row] = await this.databaseService.db
      .select({
        searchablePdfStorageKey: documents.searchablePdfStorageKey,
        originalFilename: documentFiles.originalFilename,
      })
      .from(documents)
      .innerJoin(documentFiles, eq(documents.fileId, documentFiles.id))
      .where(eq(documents.id, documentId))
      .limit(1);

    if (!row) {
      throw new NotFoundException("Document not found");
    }

    if (!row.searchablePdfStorageKey) {
      throw new NotFoundException("Searchable PDF not available");
    }

    const stream = await this.storageService.getObjectStream(row.searchablePdfStorageKey);
    if (!stream) {
      throw new NotFoundException("Searchable PDF missing from storage");
    }

    return {
      filename: this.toSearchablePdfFilename(row.originalFilename),
      mimeType: "application/pdf",
      stream: stream as unknown as Readable,
    };
  }

  async updateDocument(
    documentId: string,
    request: UpdateDocumentInput,
    principal: AuthenticatedPrincipal,
  ): Promise<Document> {
    const input = this.withIsoDates(request);
    const existing = await this.getDocument(documentId);
    const previousCorrespondentId = existing.correspondent?.id ?? null;
    const manualOverrides = this.buildManualOverrides(
      existing.metadata.manual,
      input,
      principal.userId,
    );

    await this.databaseService.db.transaction(async (tx) => {
      await tx
        .update(documents)
        .set({
          title: input.title,
          dueDate:
            input.dueDate === undefined
              ? undefined
              : input.dueDate === null
                ? null
                : parseDateOnly(input.dueDate),
          taskCompletedAt:
            input.taskCompletedAt === undefined
              ? undefined
              : input.taskCompletedAt === null
                ? null
                : new Date(input.taskCompletedAt),
          expiryDate:
            input.expiryDate === undefined
              ? undefined
              : input.expiryDate === null
                ? null
                : parseDateOnly(input.expiryDate),
          issueDate:
            input.issueDate === undefined
              ? undefined
              : input.issueDate === null
                ? null
                : parseDateOnly(input.issueDate),
          amount:
            typeof input.amount === "number"
              ? input.amount.toFixed(2)
              : input.amount === null
                ? null
                : undefined,
          currency:
            input.currency === undefined
              ? undefined
              : input.currency === null
                ? null
                : normalizeCurrencyCode(input.currency),
          referenceNumber: input.referenceNumber,
          holderName: input.holderName,
          issuingAuthority: input.issuingAuthority,
          correspondentId:
            input.correspondentId === null ? null : input.correspondentId ?? undefined,
          documentTypeId:
            input.documentTypeId === null ? null : input.documentTypeId ?? undefined,
          status: input.status,
          metadata: this.withManualMetadata(existing.metadata, manualOverrides),
          updatedAt: new Date(),
        })
        .where(eq(documents.id, documentId));

      if (input.tagIds) {
        // The UPDATE on documents above already holds this document's row
        // lock for the rest of the transaction, so two concurrent PATCHes
        // run their delete-then-insert strictly one after the other: the
        // second one's DELETE sees the first one's committed links and the
        // last request's set wins, never the union. onConflictDoNothing
        // below only covers duplicates within a single request.
        await tx.delete(documentTagLinks).where(eq(documentTagLinks.documentId, documentId));
        if (input.tagIds.length > 0) {
          await tx
            .insert(documentTagLinks)
            .values(
              [...new Set(input.tagIds)].map((tagId) => ({
                documentId,
                tagId,
              })),
            )
            .onConflictDoNothing();
        }
      }
    });

    await this.recordAuditEvent({
      actorUserId: principal.userId,
      documentId,
      eventType: "document.metadata_updated",
      payload: {
        changedFields: Object.keys(input).filter((key) => key !== "clearLockedFields"),
        clearLockedFields: input.clearLockedFields ?? [],
      },
    });

    const updated = await this.getDocument(documentId);

    if (typeof input.correspondentId === "string") {
      await this.processingService.persistManualCorrespondentAlias({
        documentId,
        correspondentId: input.correspondentId,
        canonicalName: updated.correspondent?.name ?? null,
        metadata: updated.metadata,
      });
    }

    const currentCorrespondentId = updated.correspondent?.id ?? null;
    if (previousCorrespondentId && previousCorrespondentId !== currentCorrespondentId) {
      await this.correspondentIntelligenceService.enqueueRefresh(previousCorrespondentId);
    }
    if (currentCorrespondentId) {
      await this.correspondentIntelligenceService.enqueueRefresh(currentCorrespondentId);
    }

    return updated;
  }

  async deleteDocument(
    documentId: string,
    principal: AuthenticatedPrincipal,
  ): Promise<DeleteDocumentResponse> {
    const [target] = await this.databaseService.db
      .select({
        id: documents.id,
        title: documents.title,
        status: documents.status,
        fileId: documents.fileId,
        checksum: documentFiles.checksum,
        storageKey: documentFiles.storageKey,
        searchablePdfStorageKey: documents.searchablePdfStorageKey,
      })
      .from(documents)
      .innerJoin(documentFiles, eq(documents.fileId, documentFiles.id))
      .where(eq(documents.id, documentId))
      .limit(1);

    if (!target) {
      throw new NotFoundException("Document not found");
    }

    if (target.status === "processing") {
      throw new BadRequestException("Document is currently processing and cannot be deleted");
    }

    let deleteOriginalFile = false;

    await this.databaseService.db.transaction(async (tx) => {
      await shareArchive(tx);
      await this.lockFileChecksum(tx, target.checksum);
      await tx.delete(documents).where(eq(documents.id, documentId));

      const [{ count }] = await tx
        .select({
          count: sql<number>`count(*)::int`,
        })
        .from(documents)
        .where(eq(documents.fileId, target.fileId));

      if (count === 0) {
        await tx.delete(documentFiles).where(eq(documentFiles.id, target.fileId));
        deleteOriginalFile = true;
      }
    });

    await this.deleteUnreferencedObjects(target).catch((error: unknown) => {
      this.logger.warn(`Stored files of document ${documentId} were not removed: ${String(error)}`);
    });

    await this.recordAuditEvent({
      actorUserId: principal.userId,
      eventType: "document.deleted",
      payload: {
        documentId,
        title: target.title,
        deletedOriginalFile: deleteOriginalFile,
        deletedSearchablePdf: Boolean(target.searchablePdfStorageKey),
      },
    });

    return { deleted: true };
  }

  async resolveReview(
    documentId: string,
    input: ResolveReviewRequest,
    principal: AuthenticatedPrincipal,
  ): Promise<Document> {
    await this.getDocument(documentId);
    await this.databaseService.db
      .update(documents)
      .set({
        reviewStatus: "resolved",
        reviewNote: input.reviewNote ?? null,
        reviewedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(documents.id, documentId));

    await this.recordAuditEvent({
      actorUserId: principal.userId,
      documentId,
      eventType: "document.review_resolved",
      payload: {
        reviewNote: input.reviewNote ?? null,
      },
    });

    return this.getDocument(documentId);
  }

  async requeueReview(
    documentId: string,
    input: RequeueDocumentProcessingRequest,
    principal: AuthenticatedPrincipal,
  ): Promise<{ queued: true; documentId: string; processingJobId: string }> {
    const document = await this.getDocument(documentId);
    if (document.status === "processing") {
      const stale = await this.processingService.isDocumentProcessingStale(documentId);
      if (!stale) {
        throw new BadRequestException("Document is already processing");
      }
    }

    await this.databaseService.db
      .update(documents)
      .set({
        reviewStatus: "not_required",
        reviewReasons: [],
        reviewedAt: null,
        reviewNote: null,
        lastProcessingError: null,
        updatedAt: new Date(),
      })
      .where(eq(documents.id, documentId));

    const queued = await this.processingService.enqueueDocumentProcessing(documentId, input.force);
    await this.recordAuditEvent({
      actorUserId: principal.userId,
      documentId,
      eventType: "document.review_requeued",
      payload: {
        force: input.force,
        processingJobId: queued.processingJobId,
      },
    });

    return queued;
  }

  async reprocessDocument(
    documentId: string,
    principal: AuthenticatedPrincipal,
    parseProvider?: string,
  ) {
    const document = await this.getDocument(documentId);
    if (document.status === "processing") {
      const stale = await this.processingService.isDocumentProcessingStale(documentId);
      if (!stale) {
        throw new BadRequestException("Document is already processing");
      }
    }

    const queued = await this.processingService.enqueueDocumentProcessing(
      documentId,
      true,
      parseProvider,
    );
    await this.recordAuditEvent({
      actorUserId: principal.userId,
      documentId,
      eventType: "document.reprocess_requested",
      payload: {
        parseProvider: parseProvider ?? null,
        processingJobId: queued.processingJobId,
      },
    });

    return queued;
  }

  async batchReprocessDocuments(
    input: BatchReprocessDocumentsRequest,
    principal: AuthenticatedPrincipal,
  ): Promise<BatchReprocessDocumentsResponse> {
    const targetDocumentIds = await this.resolveBatchReprocessDocumentIds(input);
    const queuedDocumentIds: string[] = [];
    const skippedDocumentIds: string[] = [];

    if (targetDocumentIds.length === 0) {
      return {
        queued: true,
        queuedCount: 0,
        skippedCount: 0,
        queuedDocumentIds,
        skippedDocumentIds,
      };
    }

    const rows = await this.databaseService.db
      .select({
        id: documents.id,
        status: documents.status,
      })
      .from(documents)
      .where(inArray(documents.id, targetDocumentIds));

    const statusById = new Map(rows.map((row) => [row.id, row.status]));

    for (const documentId of targetDocumentIds) {
      if (statusById.get(documentId) === "processing") {
        // Same stale-recovery escape hatch as the single-document endpoint:
        // without it, bulk recovery of stuck documents skips exactly the rows
        // it is meant to rescue until the periodic reaper happens to run.
        const stale = await this.processingService.isDocumentProcessingStale(documentId);
        if (!stale) {
          skippedDocumentIds.push(documentId);
          continue;
        }
      }

      const queued = await this.processingService.enqueueDocumentProcessing(
        documentId,
        true,
        input.parseProvider,
      );

      queuedDocumentIds.push(documentId);
      await this.recordAuditEvent({
        actorUserId: principal.userId,
        documentId,
        eventType: "document.reprocess_requested",
        payload: {
          parseProvider: input.parseProvider ?? null,
          processingJobId: queued.processingJobId,
          bulk: true,
        },
      });
    }

    await this.recordAuditEvent({
      actorUserId: principal.userId,
      eventType: "document.bulk_reprocess_requested",
      payload: {
        scope: input.scope,
        parseProvider: input.parseProvider ?? null,
        requestedCount: targetDocumentIds.length,
        queuedCount: queuedDocumentIds.length,
        skippedCount: skippedDocumentIds.length,
      },
    });

    return {
      queued: true,
      queuedCount: queuedDocumentIds.length,
      skippedCount: skippedDocumentIds.length,
      queuedDocumentIds,
      skippedDocumentIds,
    };
  }

  async reembedDocument(documentId: string, principal: AuthenticatedPrincipal) {
    if (!this.processingService.isSemanticIndexingConfigured()) {
      throw new ConflictException("Semantic indexing is not configured");
    }

    const document = await this.getDocument(documentId);
    if (document.status !== "ready") {
      throw new BadRequestException("Only ready documents can be embedded");
    }

    const queued = await this.processingService.enqueueDocumentEmbedding(documentId, true);
    if (!queued) {
      throw new BadRequestException("Document has no chunks to embed");
    }

    await this.recordAuditEvent({
      actorUserId: principal.userId,
      documentId,
      eventType: "document.reembed_requested",
      payload: {
        embeddingJobId: queued.embeddingJobId,
      },
    });

    return queued;
  }

  async reindexEmbeddings(request: ReindexEmbeddingsRequest) {
    if (!this.processingService.isSemanticIndexingConfigured()) {
      throw new ConflictException("Semantic indexing is not configured");
    }

    const candidateIds = request.documentIds?.length
      ? request.documentIds
      : await this.listDocumentIdsByFilters(request.filters);
    const targetIds =
      request.scope === "all"
        ? candidateIds
        : await this.filterStaleDocumentIds(candidateIds);

    let queued = 0;
    let skipped = 0;
    const embeddingJobIds: string[] = [];

    for (const documentId of targetIds) {
      const result = await this.processingService.enqueueDocumentEmbedding(documentId, true);
      if (result) {
        queued += 1;
        embeddingJobIds.push(result.embeddingJobId);
      } else {
        skipped += 1;
      }
    }

    return {
      queued,
      skipped,
      totalCandidates: candidateIds.length,
      totalTargets: targetIds.length,
      scope: request.scope ?? "stale",
      embeddingJobIds,
    };
  }

  async semanticSearch(
    request: SemanticSearchRequest,
    ownerUserId?: string,
  ): Promise<SemanticSearchResponse> {
    if (!this.processingService.isSemanticIndexingConfigured()) {
      throw new ConflictException("Semantic indexing is not configured");
    }

    const { provider, model } = this.processingService.getActiveEmbeddingConfiguration();
    if (!provider || !model) {
      throw new ConflictException("Semantic indexing is not configured");
    }

    const queryText = request.query.trim();
    const page = request.page ?? 1;
    const pageSize = request.pageSize ?? 20;
    const maxChunkMatches = request.maxChunkMatches ?? 3;
    const filters = request.filters ?? {};
    const startedAt = Date.now();
    const semanticEmbedding = await this.processingService.embedQuery(queryText);
    const embeddingLiteral = serializeHalfVector(padEmbedding(semanticEmbedding.embeddings[0]!));
    const { whereSql, params } = this.buildDocumentFilterQuery(filters, ownerUserId);
    // Cover the requested result window: a fixed cap would truncate candidates
    // before pagination, understating `total` and making later pages unreachable
    // for requests with a large pageSize.
    const keywordCandidateLimit = Math.max(KEYWORD_CANDIDATE_MIN_LIMIT, page * pageSize);

    // Filter and ranking must use the SAME language-aware regconfig: filtering with
    // 'simple' while ranking with 'german'/'english' meant a stemmed German query
    // ("Rechnungen") never matched a document containing only "Rechnung" — the
    // unstemmed filter silently capped recall before ranking ever ran.
    const langRegconfig = `CASE d.language WHEN 'de' THEN 'german'::regconfig WHEN 'en' THEN 'english'::regconfig ELSE 'simple'::regconfig END`;
    const buildKeywordMatchSql = (placeholder: number) =>
      `to_tsvector(${langRegconfig}, coalesce(d.full_text, '')) @@ websearch_to_tsquery(${langRegconfig}, $${placeholder})`;
    const keywordMatchSql = buildKeywordMatchSql(params.length + 1);
    const [keywordRows, keywordTotalRows] = await Promise.all([
      this.databaseService.pool.query<{
        id: string;
        rank: string;
      }>(
        `SELECT d.id, ts_rank_cd(
            to_tsvector(${langRegconfig}, coalesce(d.full_text, '')),
            websearch_to_tsquery(${langRegconfig}, $${params.length + 1})
         ) AS rank
         FROM documents d
         WHERE ${whereSql}
           AND ${keywordMatchSql}
         ORDER BY rank DESC, d.id DESC
         LIMIT ${keywordCandidateLimit}`,
        [...params, queryText],
      ),
      // Counted independently of the fetched window: deriving `total` from the
      // truncated candidate list made it grow with the requested page, so a
      // conventional paginator could never discover later pages.
      this.databaseService.pool.query<{ total: string }>(
        `SELECT COUNT(*)::text AS total
         FROM documents d
         WHERE ${whereSql}
           AND ${keywordMatchSql}`,
        [...params, queryText],
      ),
    ]);
    const keywordTotal = Number(keywordTotalRows.rows[0]?.total ?? 0);

    // Document ranking needs exactly one number per document: the distance of its
    // nearest chunk. The lateral probe computes that per FILTERED document over the
    // composite primary key (document_id, chunk_index, provider, model), so work is
    // bounded by each document's own chunk rows, diversity is perfect (every
    // eligible document is considered once — a 300-page file cannot crowd out other
    // matches), and the result is exact rather than an approximate index scan that
    // the provider/model predicates would thin out. MIN() rather than
    // `ORDER BY ... LIMIT 1` on purpose: the latter is an ANN-shaped query, so the
    // planner may answer it from the HNSW index, where the document/provider/model
    // predicates degrade to post-filters — a document whose chunks fall outside the
    // visit window would then return no row at all and silently drop out of the
    // results. An aggregate cannot use that index, so exactness does not depend on
    // the planner. Revisit with a global ANN pre-filter once the archive approaches
    // ~50k chunks (documented trigger point).
    const semanticRows = await this.databaseService.pool.query<{
      id: string;
      distance: string;
    }>(
      `SELECT d.id, l.distance::text AS distance
       FROM documents d
       CROSS JOIN LATERAL (
         SELECT MIN(e.embedding <=> $${params.length + 1}::halfvec) AS distance
         FROM document_chunk_embeddings e
         WHERE e.document_id = d.id
           AND e.provider = $${params.length + 2}::embedding_provider
           AND e.model = $${params.length + 3}
       ) l
       WHERE ${whereSql}
         AND l.distance IS NOT NULL
       ORDER BY l.distance ASC, d.id DESC
       LIMIT ${VECTOR_CANDIDATE_LIMIT}`,
      [...params, embeddingLiteral, provider, model],
    );

    // `total` must not depend on the requested page, so it is derived from the two
    // page-independent quantities: the exact keyword count and the vector candidate
    // window (capped at VECTOR_CANDIDATE_LIMIT). Counting how many vector candidates
    // the keyword arm does NOT match makes the union exact instead of a lower bound
    // that would jump around as `keywordCandidateLimit` grows with the page.
    const vectorCandidateIds = semanticRows.rows.map((row) => row.id);
    let vectorOnlyTotal = 0;
    if (vectorCandidateIds.length > 0) {
      const vectorOnlyRows = await this.databaseService.pool.query<{ total: string }>(
        `SELECT COUNT(*)::text AS total
         FROM documents d
         WHERE d.id = ANY($1::uuid[])
           AND NOT (${buildKeywordMatchSql(2)})`,
        [vectorCandidateIds, queryText],
      );
      vectorOnlyTotal = Number(vectorOnlyRows.rows[0]?.total ?? 0);
    }

    const keywordRankMap = new Map<string, number>();
    const keywordScoreMap = new Map<string, number>();
    keywordRows.rows.forEach((row, index) => {
      keywordRankMap.set(row.id, index + 1);
      keywordScoreMap.set(row.id, Number(row.rank));
    });

    const semanticRankMap = new Map<string, number>();
    const semanticScoreMap = new Map<string, number>();
    semanticRows.rows.forEach((row, index) => {
      semanticRankMap.set(row.id, index + 1);
      semanticScoreMap.set(row.id, 1 - Number(row.distance));
    });

    const candidateIds = [...new Set([...keywordRankMap.keys(), ...semanticRankMap.keys()])];
    const combined = rankHybridResults(
      candidateIds.map((id) => ({
        id,
        keywordRank: keywordRankMap.get(id),
        semanticRank: semanticRankMap.get(id),
        semanticScore: semanticScoreMap.get(id) ?? null,
        keywordScore: keywordScoreMap.get(id) ?? null,
      })),
    );

    // Page-independent by construction: every keyword match plus the vector
    // candidates the keyword arm misses. `combined` (the fetched window) can never
    // exceed it, so deeper pages stay discoverable without the count drifting.
    const total = keywordTotal + vectorOnlyTotal;
    const paged = combined.slice((page - 1) * pageSize, page * pageSize);
    const documentsById = await this.getDocumentsByIds(
      paged.map((item) => item.id),
      queryText,
    );
    const documentMap = new Map(documentsById.map((document) => [document.id, document]));
    const matchedChunksByDocument = await this.loadSemanticMatchedChunks(
      paged.map((item) => item.id),
      provider,
      model,
      embeddingLiteral,
      maxChunkMatches,
    );

    this.metricsService.incrementSemanticQueriesTotal();
    this.metricsService.observeSemanticQueryDuration((Date.now() - startedAt) / 1000);

    return {
      items: paged
        .map((item) => {
          const document = documentMap.get(item.id);
          if (!document) {
            return null;
          }

          return {
            document,
            score: item.score,
            semanticScore: item.semanticScore,
            keywordScore: item.keywordScore,
            matchedChunks: matchedChunksByDocument.get(item.id) ?? [],
          };
        })
        .filter(Boolean) as SemanticSearchResponse["items"],
      total,
      page,
      pageSize,
      appliedFilters: filters,
    };
  }

  async answerQuery(
    request: AnswerQueryRequest,
    principal: AuthenticatedPrincipal,
  ): Promise<AnswerQueryResponse> {
    const responseLanguage = await this.getUserAiChatLanguage(principal.userId);
    const results = await this.semanticSearch(
      {
        query: request.query,
        filters: request.filters,
        page: 1,
        pageSize: request.maxDocuments,
        maxChunkMatches: request.maxChunkMatches,
      },
      principal.userId,
    );

    const answered = await this.processingService.answerQuestion({
      question: request.query,
      results: results.items,
      maxCitations: request.maxCitations,
      responseLanguage,
    });

    return {
      route: "semantic",
      ...answered,
      results: results.items,
      structuredData: null,
    };
  }

  // ---------------------------------------------------------------------------
  // Streaming answer (for unified search)
  // ---------------------------------------------------------------------------

  async *streamAnswer(
    request: AnswerQueryRequest,
    principal: AuthenticatedPrincipal,
    signal?: AbortSignal,
  ): AsyncGenerator<string> {
    const responseLanguage = await this.getUserAiChatLanguage(principal.userId);
    const results = await this.semanticSearch(
      {
        query: request.query,
        filters: request.filters,
        page: 1,
        pageSize: request.maxDocuments,
        maxChunkMatches: request.maxChunkMatches,
      },
      principal.userId,
    );

    // Send search results first
    yield `event: search-results\ndata: ${JSON.stringify({ results: results.items })}\n\n`;

    const stream = this.llmAnswerProvider.streamAnswer({
      question: request.query,
      results: results.items,
      maxCitations: request.maxCitations,
      responseLanguage,
      signal,
    });

    let fullAnswer = "";
    let citations: unknown[] = [];
    let streamError: string | undefined;
    let streamStatus: "answered" | "insufficient_evidence" | undefined;
    let lowConfidence = false;

    for await (const chunk of stream) {
      if (chunk.done) {
        if (chunk.citations) {
          citations = chunk.citations;
        }
        if (chunk.error) {
          streamError = chunk.error;
        }
        if (chunk.status) {
          streamStatus = chunk.status;
        }
        if (chunk.lowConfidence) {
          lowConfidence = true;
        }

        break;
      }

      fullAnswer += chunk.text;
      yield `event: answer-token\ndata: ${JSON.stringify({ text: chunk.text })}\n\n`;
    }

    if (streamError) {
      yield `event: error\ndata: ${JSON.stringify({ message: streamError })}\n\n`;
      return;
    }

    yield `event: done\ndata: ${JSON.stringify({
      status: streamStatus ?? (fullAnswer.length > 0 ? "answered" : "insufficient_evidence"),
      route: "semantic",
      fullAnswer: fullAnswer || null,
      citations,
      lowConfidence,
      structuredData: null,
    })}\n\n`;
  }

  // ---------------------------------------------------------------------------
  // Per-document AI: Summary
  // ---------------------------------------------------------------------------

  async *streamDocumentSummary(
    documentId: string,
    principal: AuthenticatedPrincipal,
    force = false,
    signal?: AbortSignal,
  ): AsyncGenerator<string> {
    const document = await this.getDocument(documentId);
    const responseLanguage = await this.getUserAiChatLanguage(principal.userId);

    if (!force) {
      const metadata = document.metadata as Record<string, unknown>;
      if (metadata.summary && typeof metadata.summary === "string") {
        yield `event: cached\ndata: ${JSON.stringify({
          summary: metadata.summary,
          provider: metadata.summaryProvider ?? "unknown",
          model: metadata.summaryModel ?? "unknown",
          generatedAt: metadata.summaryGeneratedAt ?? new Date().toISOString(),
        })}\n\n`;
        return;
      }
    }

    if (!this.llmService.isConfigured()) {
      yield `event: error\ndata: ${JSON.stringify({ message: "No LLM provider configured" })}\n\n`;
      return;
    }

    const fullText = await this.getDocumentFullText(documentId);
    if (!fullText || fullText.trim().length < 20) {
      yield `event: error\ndata: ${JSON.stringify({ message: "Document has insufficient text for summarization" })}\n\n`;
      return;
    }

    // Truncate to fit context (approx 12k chars for safety)
    const truncatedText = fullText.slice(0, 12_000);
    const providerInfo = this.llmService.getProviderInfo()!;

    const docContext = [
      document.title ? `Title: ${document.title}` : null,
      document.correspondent?.name ? `Correspondent: ${document.correspondent.name}` : null,
      document.documentType?.name ? `Type: ${document.documentType.name}` : null,
      document.issueDate ? `Issue Date: ${document.issueDate}` : null,
      document.language ? `Language: ${document.language}` : null,
    ]
      .filter(Boolean)
      .join(" | ");

    const stream = this.llmService.streamWithFallback({
      messages: [
        {
          role: "system",
          content: [
            "You are a document summarization assistant. Produce a concise, high-level summary.",
            "",
            "Rules:",
            "- Start with 1-2 sentences describing what the document is and its main purpose.",
            "- Then use a short bullet list (5-10 bullets max) for the most important facts: key dates, monetary amounts, parties involved, obligations, and deadlines.",
            "- Do NOT list every single field or data point from the document. Focus on what matters most.",
            "- Use markdown formatting: **bold** for emphasis, `code` for reference numbers/IDs.",
            "- Keep the total summary under 200 words.",
            responseLanguage === "de"
              ? "- Write the summary in German."
              : "- Write the summary in English.",
            "- Do NOT invent information not present in the document.",
          ].join("\n"),
        },
        {
          role: "user",
          content: `${docContext ? `[${docContext}]\n\n` : ""}${truncatedText}`,
        },
      ],
      temperature: 0.1,
      maxTokens: 800,
      signal,
    });

    let fullSummary = "";
    let streamError: string | undefined;
    // Default to the first configured provider; overwritten by the terminal chunk
    // with the provider that actually streamed (differs after a failover).
    let streamedProvider = providerInfo.provider;
    let streamedModel = providerInfo.model;

    for await (const chunk of stream) {
      if (chunk.done) {
        streamError = chunk.error;
        if (chunk.provider) {
          streamedProvider = chunk.provider;
        }
        if (chunk.model) {
          streamedModel = chunk.model;
        }
        break;
      }

      fullSummary += chunk.text;
      yield `event: summary-token\ndata: ${JSON.stringify({ text: chunk.text })}\n\n`;
    }

    // A truncated summary (client abort or provider failure mid-stream) must not
    // be cached — future requests would keep serving the partial text.
    if (signal?.aborted) {
      return;
    }
    if (streamError) {
      yield `event: error\ndata: ${JSON.stringify({ message: streamError })}\n\n`;
      return;
    }

    // If the LLM returned nothing (e.g. API error, empty response), surface it
    if (fullSummary.trim().length === 0) {
      yield `event: error\ndata: ${JSON.stringify({ message: "LLM returned an empty summary. Check your API key and provider configuration." })}\n\n`;
      return;
    }

    const now = new Date().toISOString();
    await this.databaseService.pool.query(
      `UPDATE documents SET metadata = jsonb_set(
        jsonb_set(
          jsonb_set(
            jsonb_set(
              coalesce(metadata, '{}'::jsonb),
              '{summary}', $2::jsonb
            ),
            '{summaryProvider}', $3::jsonb
          ),
          '{summaryModel}', $4::jsonb
        ),
        '{summaryGeneratedAt}', $5::jsonb
      ) WHERE id = $1`,
      [
        documentId,
        JSON.stringify(fullSummary.trim()),
        JSON.stringify(streamedProvider),
        JSON.stringify(streamedModel),
        JSON.stringify(now),
      ],
    );

    yield `event: done\ndata: ${JSON.stringify({
      summary: fullSummary.trim(),
      provider: streamedProvider,
      model: streamedModel,
      generatedAt: new Date().toISOString(),
    })}\n\n`;
  }

  // ---------------------------------------------------------------------------
  // Per-document AI: Q&A
  // ---------------------------------------------------------------------------

  async *streamDocumentAnswer(
    documentId: string,
    question: string,
    principal: AuthenticatedPrincipal,
    signal?: AbortSignal,
  ): AsyncGenerator<string> {
    const document = await this.getDocument(documentId);
    const responseLanguage = await this.getUserAiChatLanguage(principal.userId);

    if (!this.llmService.isConfigured()) {
      yield `event: error\ndata: ${JSON.stringify({ message: "No LLM provider configured" })}\n\n`;
      return;
    }

    let contextChunks: Array<{
      chunkIndex: number;
      text: string;
      heading: string | null;
      pageFrom: number | null;
      pageTo: number | null;
      score: number;
    }> = [];

    // Full-text mode: most archive items are short letters/invoices. When the whole
    // document fits the context budget, skip vector retrieval and give the model ALL
    // chunks with their page labels — no retrieval miss can hide the answer, page-cited
    // answers are preserved, and it works with every provider (the provider-agnostic
    // equivalent of Mistral's Document QnA). Mode selection uses an aggregate query
    // so large documents never transfer their entire OCR text just to be measured.
    const chunkStats = await this.databaseService.pool.query<{
      total_chars: string;
      heading_chars: string;
      chunk_count: string;
    }>(
      `SELECT COALESCE(SUM(LENGTH(dc.text)), 0)::text AS total_chars,
              COALESCE(SUM(LENGTH(COALESCE(dc.heading, ''))), 0)::text AS heading_chars,
              COUNT(*)::text AS chunk_count
       FROM document_chunks dc
       INNER JOIN documents d ON d.id = dc.document_id AND d.owner_user_id = $2
       WHERE dc.document_id = $1`,
      [documentId, principal.userId],
    );
    const totalChunkChars = Number(chunkStats.rows[0]?.total_chars ?? 0);
    const headingChars = Number(chunkStats.rows[0]?.heading_chars ?? 0);
    const chunkCount = Number(chunkStats.rows[0]?.chunk_count ?? 0);
    let fullTextMode = shouldUseFullDocumentContext(
      totalChunkChars,
      chunkCount,
      headingChars,
    );

    const loadChunksByPosition = async (limit?: number) => {
      const rows = await this.databaseService.pool.query<{
        chunk_index: number;
        heading: string | null;
        text: string;
        page_from: number | null;
        page_to: number | null;
      }>(
        `SELECT dc.chunk_index, dc.heading, dc.text, dc.page_from, dc.page_to
         FROM document_chunks dc
         INNER JOIN documents d ON d.id = dc.document_id AND d.owner_user_id = $2
         WHERE dc.document_id = $1
         ORDER BY dc.chunk_index ASC
         ${limit ? `LIMIT ${limit}` : ""}`,
        [documentId, principal.userId],
      );
      return rows.rows.map((row) => ({
        chunkIndex: row.chunk_index,
        text: row.text,
        heading: row.heading,
        pageFrom: row.page_from,
        pageTo: row.page_to,
        score: 0,
      }));
    };

    if (fullTextMode) {
      // The aggregate above and this load are separate statements, so a reprocess
      // in between can swap a small chunk set for a large one. Revalidate the
      // rows we actually loaded and fall back to bounded retrieval when they no
      // longer fit the budget.
      const loaded = await loadChunksByPosition();
      const loadedChars = loaded.reduce((total, chunk) => total + chunk.text.length, 0);
      const loadedHeadingChars = loaded.reduce(
        (total, chunk) => total + (chunk.heading?.length ?? 0),
        0,
      );

      if (shouldUseFullDocumentContext(loadedChars, loaded.length, loadedHeadingChars)) {
        contextChunks = loaded;
      } else {
        this.logger.warn(
          `Document ${documentId} changed between context sizing and loading; using bounded retrieval`,
        );
        fullTextMode = false;
      }
    }

    if (
      !fullTextMode &&
      this.processingService.isSemanticIndexingConfigured() &&
      document.embeddingStatus === "ready"
    ) {
      const { provider, model } = this.processingService.getActiveEmbeddingConfiguration();
      if (provider && model) {
        const queryEmbedding = await this.processingService.embedQuery(question);
        const embeddingLiteral = serializeHalfVector(padEmbedding(queryEmbedding.embeddings[0]!));

        const result = await this.databaseService.pool.query<{
          chunk_index: number;
          heading: string | null;
          text: string;
          page_from: number | null;
          page_to: number | null;
          distance: string;
        }>(
          `SELECT dc.chunk_index, dc.heading, dc.text, dc.page_from, dc.page_to,
                  (e.embedding <=> $1::halfvec)::float8 AS distance
           FROM document_chunks dc
           INNER JOIN documents d
             ON d.id = dc.document_id
            AND d.owner_user_id = $5
           INNER JOIN document_chunk_embeddings e
             ON e.document_id = dc.document_id
            AND e.chunk_index = dc.chunk_index
            AND e.provider = $3::embedding_provider
            AND e.model = $4
           WHERE dc.document_id = $2
           ORDER BY e.embedding <=> $1::halfvec ASC
           LIMIT 6`,
          [embeddingLiteral, documentId, provider, model, principal.userId],
        );

        contextChunks = result.rows.map((row) => ({
          chunkIndex: row.chunk_index,
          text: row.text,
          heading: row.heading,
          pageFrom: row.page_from,
          pageTo: row.page_to,
          score: 1 - Number(row.distance),
        }));
      }
    }

    // Fallback for large documents without usable embeddings: first chunks by
    // position. These carry no relevance signal, so they must not surface as
    // scored citations.
    let positionalFallback = false;
    if (!fullTextMode && contextChunks.length === 0 && chunkCount > 0) {
      positionalFallback = true;
      contextChunks = await loadChunksByPosition(8);
    }

    if (contextChunks.length === 0) {
      yield `event: error\ndata: ${JSON.stringify({ message: "Document has no text chunks for Q&A" })}\n\n`;
      return;
    }

    const contextSections = contextChunks.map((chunk, i) => {
      const pageLabel =
        chunk.pageFrom && chunk.pageTo && chunk.pageFrom !== chunk.pageTo
          ? `Pages ${chunk.pageFrom}-${chunk.pageTo}`
          : chunk.pageFrom
            ? `Page ${chunk.pageFrom}`
            : "Unknown page";

      return `[Excerpt ${i + 1}, ${pageLabel}${chunk.heading ? `, Section: ${chunk.heading}` : ""}]\n${chunk.text}`;
    });

    // Multi-turn: replay the last few Q&A pairs so follow-ups ("and what about
    // the notice period I asked about?") resolve against prior turns. The table
    // already holds everything; no migration needed.
    const history = await this.getDocumentQaHistory(documentId, principal.userId);
    const historyMessages = history.slice(-DOCUMENT_QA_HISTORY_TURNS).flatMap((entry) => [
      { role: "user" as const, content: entry.question },
      { role: "assistant" as const, content: entry.answer },
    ]);

    const stream = this.llmService.streamWithFallback({
      messages: [
        {
          role: "system",
          content: [
            `You are answering a question about the document "${document.title}".`,
            "Base your answer ONLY on the provided excerpts.",
            "If the excerpts don't contain enough information, say so clearly.",
            "Cite the excerpts you use inline with their bracketed number, e.g. [2]. Mention pages when helpful (e.g., 'On page 3 [2]...').",
            ...(fullTextMode
              ? ["Note: the excerpts cover the COMPLETE document text in order."]
              : []),
            ...(positionalFallback
              ? [
                  "Note: the excerpts are the beginning of the document, not passages selected for relevance to the question.",
                ]
              : []),
            ...(historyMessages.length > 0
              ? ["Earlier questions and answers about this document precede the current question."]
              : []),
            responseLanguage === "de"
              ? "Be concise and direct. Answer in German."
              : "Be concise and direct. Answer in English.",
          ].join("\n"),
        },
        ...historyMessages,
        {
          role: "user",
          content: `## Document Excerpts\n\n${contextSections.join("\n\n---\n\n")}\n\n---\n\n## Question\n${question}`,
        },
      ],
      temperature: 0.1,
      maxTokens: 1024,
      signal,
    });

    // Every prompted excerpt is a citation candidate, numbered exactly like its
    // [Excerpt n] label, so any [n] the model emits resolves to a real entry.
    // Which candidates actually reach the client is decided AFTER the stream,
    // from the markers in the answer — full-text mode previously returned zero
    // citations because its chunks carry no retrieval score.
    const citationCandidates = contextChunks.map((chunk, i) => ({
      chunkIndex: chunk.chunkIndex,
      pageFrom: chunk.pageFrom,
      pageTo: chunk.pageTo,
      index: i + 1,
      quote: buildCitationQuote(chunk.text),
      score: chunk.score,
    }));

    let fullAnswer = "";
    let streamError: string | undefined;

    for await (const chunk of stream) {
      if (chunk.done) {
        streamError = chunk.error;
        break;
      }

      fullAnswer += chunk.text;
      yield `event: answer-token\ndata: ${JSON.stringify({ text: chunk.text })}\n\n`;
    }

    // A provider failure mid-answer must not present the truncated text as a
    // successfully completed answer — and must not be persisted as history, or
    // later turns would replay the partial answer as an authoritative response.
    if (streamError) {
      yield `event: error\ndata: ${JSON.stringify({ message: streamError })}\n\n`;
      return;
    }

    const annotated = annotateCitationUsage(citationCandidates, fullAnswer);
    let citations = annotated.filter((citation) => citation.used);
    if (citations.length === 0 && !positionalFallback && !fullTextMode) {
      // The model cited nothing — fall back to the top scored retrieval hits so
      // vector-mode answers keep their evidence trail. Full-text/positional
      // chunks carry no relevance signal and would only add noise here.
      citations = annotated
        .filter((citation) => citation.score >= CITATION_MIN_SCORE)
        .slice(0, 4);
    }

    yield `event: citations\ndata: ${JSON.stringify({ citations })}\n\n`;

    // Persist server-side with the server-accumulated answer. The previous
    // client-side write was lost when the tab closed mid-stream and let clients
    // store arbitrary answer text.
    let historyEntryId: string | null = null;
    const normalizedAnswer = fullAnswer.trim();
    if (normalizedAnswer.length > 0 && !signal?.aborted) {
      try {
        const saved = await this.saveDocumentQaEntry(
          documentId,
          principal.userId,
          question,
          normalizedAnswer,
          citations,
        );
        historyEntryId = saved.id;
      } catch (error) {
        this.logger.warn(
          `Failed to persist QA history entry for document ${documentId}: ${error instanceof Error ? error.message : error}`,
        );
      }
    }

    yield `event: done\ndata: ${JSON.stringify({
      // Report the SAME normalized answer that was persisted: a legacy client
      // posts this value back verbatim, and an untrimmed copy would miss the
      // exact-match dedup and create the duplicate row it is meant to prevent.
      status: normalizedAnswer.length > 0 ? "answered" : "insufficient_evidence",
      answer: normalizedAnswer || null,
      citations,
      historyEntryId,
    })}\n\n`;
  }

  // ---------------------------------------------------------------------------
  // Per-document AI: Q&A History
  // ---------------------------------------------------------------------------

  async getDocumentQaHistory(documentId: string, userId: string) {
    const result = await this.databaseService.pool.query<{
      id: string;
      question: string;
      answer: string;
      citations: string;
      created_at: string;
    }>(
      `SELECT id, question, answer, citations, created_at
       FROM document_qa_history
       WHERE document_id = $1 AND user_id = $2
       ORDER BY created_at ASC`,
      [documentId, userId],
    );

    return result.rows.map((row) => ({
      id: row.id,
      question: row.question,
      answer: row.answer,
      citations: typeof row.citations === "string" ? JSON.parse(row.citations) : row.citations,
      createdAt: row.created_at,
    }));
  }

  async saveDocumentQaEntry(
    documentId: string,
    userId: string,
    question: string,
    answer: string,
    citations: Array<{
      chunkIndex: number;
      pageFrom: number | null;
      pageTo: number | null;
      quote: string;
      score: number;
    }>,
    // Deduplication applies ONLY to the deprecated compatibility endpoint: a
    // legacy client posts the answer the server already persisted at stream end.
    // Server-generated completions always create a turn, so a user deliberately
    // repeating a question keeps both turns in the conversation.
    options: { deduplicateRecent?: boolean } = {},
  ) {
    if (!options.deduplicateRecent) {
      return this.insertDocumentQaEntry(documentId, userId, question, answer, citations);
    }

    const existing = await this.databaseService.pool.query<{ id: string; created_at: string }>(
      `SELECT id, created_at
       FROM document_qa_history
       WHERE document_id = $1
         AND user_id = $2
         AND question = $3
         AND answer = $4
         AND created_at > now() - interval '10 minutes'
       ORDER BY created_at DESC
       LIMIT 1`,
      [documentId, userId, question, answer],
    );

    if (existing.rows[0]) {
      return {
        id: existing.rows[0].id,
        question,
        answer,
        citations,
        createdAt: existing.rows[0].created_at,
      };
    }

    return this.insertDocumentQaEntry(documentId, userId, question, answer, citations);
  }

  private async insertDocumentQaEntry(
    documentId: string,
    userId: string,
    question: string,
    answer: string,
    citations: Array<{
      chunkIndex: number;
      pageFrom: number | null;
      pageTo: number | null;
      quote: string;
      score: number;
    }>,
  ) {
    const result = await this.databaseService.pool.query<{ id: string; created_at: string }>(
      `INSERT INTO document_qa_history (document_id, user_id, question, answer, citations)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       RETURNING id, created_at`,
      [documentId, userId, question, answer, JSON.stringify(citations)],
    );

    return {
      id: result.rows[0].id,
      question,
      answer,
      citations,
      createdAt: result.rows[0].created_at,
    };
  }

  async deleteDocumentQaHistory(documentId: string, userId: string) {
    await this.databaseService.pool.query(
      `DELETE FROM document_qa_history WHERE document_id = $1 AND user_id = $2`,
      [documentId, userId],
    );
  }

  private async getDocumentFullText(documentId: string): Promise<string | null> {
    const result = await this.databaseService.pool.query<{ full_text: string | null }>(
      `SELECT full_text FROM documents WHERE id = $1`,
      [documentId],
    );

    return result.rows[0]?.full_text ?? null;
  }

  async getDocumentHistory(documentId: string): Promise<DocumentHistoryResponse> {
    await this.getDocument(documentId);
    const rows = await this.databaseService.db
      .select({
        id: auditEvents.id,
        actorUserId: auditEvents.actorUserId,
        actorDisplayName: users.displayName,
        actorEmail: users.email,
        documentId: auditEvents.documentId,
        eventType: auditEvents.eventType,
        payload: auditEvents.payload,
        createdAt: auditEvents.createdAt,
      })
      .from(auditEvents)
      .leftJoin(users, eq(auditEvents.actorUserId, users.id))
      .where(eq(auditEvents.documentId, documentId))
      .orderBy(desc(auditEvents.createdAt), desc(auditEvents.id));

    return {
      documentId,
      items: rows.map((row) => ({
        id: row.id,
        actorUserId: row.actorUserId,
        actorDisplayName: row.actorDisplayName,
        actorEmail: row.actorEmail,
        documentId: row.documentId,
        eventType: row.eventType,
        payload: row.payload,
        createdAt: row.createdAt.toISOString(),
      }) satisfies AuditEvent),
    };
  }

  async countPendingReviewDocuments(): Promise<number> {
    const result = await this.databaseService.pool.query<{ count: string }>(
      `SELECT count(*)::int AS count
       FROM documents
       WHERE review_status = 'pending'`,
    );

    return Number(result.rows[0]?.count ?? 0);
  }

  async countPendingReviewDocumentsByReason(): Promise<Array<{ reason: ReviewReason; count: number }>> {
    const result = await this.databaseService.pool.query<{
      reason: ReviewReason;
      count: string;
    }>(
      `SELECT review_reason AS reason, count(*)::int AS count
       FROM (
         SELECT jsonb_array_elements_text(review_reasons) AS review_reason
         FROM documents
         WHERE review_status = 'pending'
       ) expanded
       GROUP BY review_reason
       ORDER BY review_reason ASC`,
    );

    return result.rows.map((row) => ({
      reason: row.reason,
      count: Number(row.count),
    }));
  }

  async countStaleEmbeddingDocuments(): Promise<number> {
    if (!this.processingService.isSemanticIndexingConfigured()) {
      return 0;
    }

    const readyDocumentIds = await this.listDocumentIdsByFilters({ status: "ready" });
    const staleIds = await this.filterStaleDocumentIds(readyDocumentIds);
    return staleIds.length;
  }

  /**
   * ownerUserId scopes results to one user's documents. User-facing surfaces
   * (list, search, chat) pass the authenticated principal; background jobs
   * (explorer aggregation, correspondent intelligence) operate on the whole
   * single-owner archive and pass none. Fine today with one user — mandatory
   * before a second user ever exists.
   */
  buildDocumentFilterQuery(
    filters: SearchDocumentsRequest["filters"] = {},
    ownerUserId?: string,
  ) {
    const clauses: string[] = ["1=1"];
    const params: unknown[] = [];

    const push = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };

    if (ownerUserId) {
      const placeholder = push(ownerUserId);
      clauses.push(`d.owner_user_id = ${placeholder}`);
    }

    if (filters?.year) {
      const placeholder = push(filters.year);
      clauses.push(
        `extract(year from coalesce(d.issue_date, d.created_at::date)) = ${placeholder}`,
      );
    }

    this.assertValidDateFilter(filters?.dateFrom, "dateFrom");
    this.assertValidDateFilter(filters?.dateTo, "dateTo");

    if (filters?.dateFrom) {
      const placeholder = push(filters.dateFrom);
      clauses.push(`coalesce(d.issue_date, d.created_at::date) >= ${placeholder}::date`);
    }

    if (filters?.dateTo) {
      const placeholder = push(filters.dateTo);
      clauses.push(`coalesce(d.issue_date, d.created_at::date) <= ${placeholder}::date`);
    }

    this.assertValidDateFilter(filters?.dueDateFrom, "dueDateFrom");
    this.assertValidDateFilter(filters?.dueDateTo, "dueDateTo");
    this.assertValidDateFilter(filters?.expiryDateFrom, "expiryDateFrom");
    this.assertValidDateFilter(filters?.expiryDateTo, "expiryDateTo");

    if (filters?.dueDateFrom) {
      const placeholder = push(filters.dueDateFrom);
      clauses.push(`d.due_date >= ${placeholder}::date`);
    }

    if (filters?.dueDateTo) {
      const placeholder = push(filters.dueDateTo);
      clauses.push(`d.due_date <= ${placeholder}::date`);
    }

    if (filters?.expiryDateFrom) {
      const placeholder = push(filters.expiryDateFrom);
      clauses.push(`d.expiry_date >= ${placeholder}::date`);
    }

    if (filters?.expiryDateTo) {
      const placeholder = push(filters.expiryDateTo);
      clauses.push(`d.expiry_date <= ${placeholder}::date`);
    }

    if (filters?.openTasksOnly) {
      clauses.push(`d.due_date IS NOT NULL AND d.task_completed_at IS NULL`);
    }

    if (filters?.reviewStatus) {
      const placeholder = push(filters.reviewStatus);
      clauses.push(`d.review_status = ${placeholder}::review_status`);
    }

    const correspondentIds = filters?.correspondentIds?.length
      ? filters.correspondentIds
      : filters?.correspondentId
        ? [filters.correspondentId]
        : undefined;
    if (correspondentIds?.length) {
      const placeholder = push(correspondentIds);
      clauses.push(`d.correspondent_id = ANY(${placeholder}::uuid[])`);
    }

    const documentTypeIds = filters?.documentTypeIds?.length
      ? filters.documentTypeIds
      : filters?.documentTypeId
        ? [filters.documentTypeId]
        : undefined;
    if (documentTypeIds?.length) {
      const placeholder = push(documentTypeIds);
      clauses.push(`d.document_type_id = ANY(${placeholder}::uuid[])`);
    }

    const statuses = filters?.statuses?.length
      ? filters.statuses
      : filters?.status
        ? [filters.status]
        : undefined;
    if (statuses?.length) {
      const placeholder = push(statuses);
      clauses.push(`d.status = ANY(${placeholder}::document_status[])`);
    }

    if (filters?.tags && filters.tags.length > 0) {
      const placeholder = push(filters.tags);
      clauses.push(
        `exists (
          select 1
          from document_tag_links dtl
          where dtl.document_id = d.id and dtl.tag_id = any(${placeholder}::uuid[])
        )`,
      );
    }

    if (filters?.categoryIds && filters.categoryIds.length > 0) {
      const placeholder = push(filters.categoryIds);
      clauses.push(
        `d.correspondent_id IN (
          SELECT id FROM correspondents WHERE category_id = ANY(${placeholder}::uuid[])
        )`,
      );
    }

    if (filters?.uncategorized) {
      clauses.push(
        `(d.correspondent_id IS NULL OR d.correspondent_id IN (
          SELECT id FROM correspondents WHERE category_id IS NULL
        ))`,
      );
    }

    if (filters?.amountMin !== undefined) {
      const placeholder = push(filters.amountMin);
      clauses.push(`d.amount IS NOT NULL AND d.amount >= ${placeholder}::numeric`);
    }

    if (filters?.amountMax !== undefined) {
      const placeholder = push(filters.amountMax);
      clauses.push(`d.amount IS NOT NULL AND d.amount <= ${placeholder}::numeric`);
    }

    return {
      whereSql: clauses.join(" AND "),
      params,
    };
  }

  private assertValidDateFilter(value: string | undefined, fieldName: string) {
    if (!value) {
      return;
    }

    if (!parseDateOnly(value)) {
      throw new BadRequestException(`Invalid ${fieldName}; expected YYYY-MM-DD`);
    }
  }

  private async listDocumentIdsByFilters(filters: SearchDocumentsRequest["filters"] = {}) {
    const { whereSql, params } = this.buildDocumentFilterQuery(filters);
    const result = await this.databaseService.pool.query<{ id: string }>(
      `SELECT d.id
       FROM documents d
       WHERE ${whereSql}
       ORDER BY d.id ASC`,
      params,
    );

    return result.rows.map((row) => row.id);
  }

  private async resolveBatchReprocessDocumentIds(
    input: BatchReprocessDocumentsRequest,
  ): Promise<string[]> {
    if (input.scope === "all") {
      return this.listDocumentIdsByFilters({});
    }

    if (input.scope === "filtered") {
      return this.listDocumentIdsByFilters(input.filters ?? {});
    }

    return [...new Set((input.documentIds ?? []).filter(Boolean))];
  }

  private async filterStaleDocumentIds(documentIds: string[]) {
    if (documentIds.length === 0) {
      return [];
    }

    const embeddingState = await this.loadEmbeddingStateByDocument(documentIds);
    return documentIds.filter((documentId) => embeddingState.get(documentId)?.stale ?? false);
  }

  async getDocumentsByIds(ids: string[], searchTerm?: string): Promise<Document[]> {
    if (ids.length === 0) {
      return [];
    }

    const rows = await this.databaseService.db
      .select({
        id: documents.id,
        title: documents.title,
        source: documents.source,
        mimeType: documents.mimeType,
        status: documents.status,
        language: documents.language,
        issueDate: documents.issueDate,
        dueDate: documents.dueDate,
        taskCompletedAt: documents.taskCompletedAt,
        expiryDate: documents.expiryDate,
        amount: documents.amount,
        currency: documents.currency,
        referenceNumber: documents.referenceNumber,
        holderName: documents.holderName,
        issuingAuthority: documents.issuingAuthority,
        confidence: documents.confidence,
        reviewStatus: documents.reviewStatus,
        reviewReasons: documents.reviewReasons,
        reviewedAt: documents.reviewedAt,
        reviewNote: documents.reviewNote,
        searchablePdfStorageKey: documents.searchablePdfStorageKey,
        parseProvider: documents.parseProvider,
        chunkCount: documents.chunkCount,
        embeddingStatus: documents.embeddingStatus,
        embeddingProvider: documents.embeddingProvider,
        embeddingModel: documents.embeddingModel,
        lastProcessingError: documents.lastProcessingError,
        metadata: documents.metadata,
        createdAt: documents.createdAt,
        processedAt: documents.processedAt,
        checksum: documentFiles.checksum,
        storageKey: documentFiles.storageKey,
        correspondentId: correspondents.id,
        correspondentName: correspondents.name,
        correspondentSlug: correspondents.slug,
        documentTypeId: documentTypes.id,
        documentTypeName: documentTypes.name,
        documentTypeSlug: documentTypes.slug,
        documentTypeDescription: documentTypes.description,
        documentTypeRequiredFields: documentTypes.requiredFields,
      })
      .from(documents)
      .innerJoin(documentFiles, eq(documents.fileId, documentFiles.id))
      .leftJoin(correspondents, eq(documents.correspondentId, correspondents.id))
      .leftJoin(documentTypes, eq(documents.documentTypeId, documentTypes.id))
      .where(inArray(documents.id, ids));

    const tagsByDocument = await this.loadTagsByDocument(ids);
    const linesByDocument = await this.loadMatchingLines(ids, searchTerm);
    const latestProcessingJobsByDocument = await this.loadLatestJobsByDocument(
      ids,
      "document.process",
    );
    const latestEmbeddingJobsByDocument = await this.loadLatestJobsByDocument(
      ids,
      "document.embed",
    );
    const embeddingStateByDocument = await this.loadEmbeddingStateByDocument(ids);

    const map = new Map(
      rows.map((row) => [
        row.id,
        this.toDocument(
          row as DocumentRow,
          tagsByDocument.get(row.id) ?? [],
          latestProcessingJobsByDocument.get(row.id) ?? null,
          latestEmbeddingJobsByDocument.get(row.id) ?? null,
          embeddingStateByDocument.get(row.id) ?? {
            stale: false,
            indexedChunkCount: 0,
            totalChunkCount: row.chunkCount ?? 0,
          },
          linesByDocument.get(row.id),
        ),
      ]),
    );

    return ids.map((id) => map.get(id)).filter(Boolean) as Document[];
  }

  /**
   * Whether these bytes are already filed: a document points at them and the
   * object exists. A record left over from a failed upload does not count.
   */
  async isArchived(checksum: string): Promise<boolean> {
    const [file] = await this.databaseService.db
      .select({ storageKey: documentFiles.storageKey })
      .from(documentFiles)
      .innerJoin(documents, eq(documents.fileId, documentFiles.id))
      .where(eq(documentFiles.checksum, checksum))
      .limit(1);

    return file ? this.storageService.objectExists(file.storageKey) : false;
  }

  /**
   * Serialises everything that creates or removes the stored binary of one
   * checksum until the transaction ends. Row locks cannot do this: while the
   * object is being written or deleted there may be no row to lock.
   */
  private async lockFileChecksum(tx: DatabaseTransaction, checksum: string): Promise<void> {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`document_files:${checksum}`}, 0))`,
    );
  }

  private async findFileByChecksum(
    db: Pick<DatabaseTransaction, "select">,
    checksum: string,
  ): Promise<typeof documentFiles.$inferSelect | undefined> {
    const [file] = await db
      .select()
      .from(documentFiles)
      .where(eq(documentFiles.checksum, checksum))
      .limit(1);
    return file;
  }

  private async ensureObject(
    storageKey: string,
    file: { buffer: Buffer; mimeType: string },
  ): Promise<void> {
    if (!(await this.storageService.objectExists(storageKey))) {
      await this.storageService.uploadBuffer(storageKey, file.buffer, file.mimeType);
    }
  }

  /**
   * Returns the file record for these bytes and guarantees that its object
   * exists. That also repairs records left without one by versions that
   * committed the record before storing.
   */
  private async ensureStoredFile(
    tx: DatabaseTransaction,
    file: { checksum: string; buffer: Buffer; filename: string; mimeType: string },
  ) {
    const existing = await this.findFileByChecksum(tx, file.checksum);
    const storageKey = existing?.storageKey ?? contentKey(file.checksum);
    await this.ensureObject(storageKey, file);
    if (existing) {
      return existing;
    }

    const [inserted] = await tx
      .insert(documentFiles)
      .values({
        checksum: file.checksum,
        storageKey,
        originalFilename: file.filename,
        mimeType: file.mimeType,
        sizeBytes: file.buffer.length,
      })
      .returning();
    return inserted;
  }

  /**
   * Runs after a deletion committed, so a failed commit can never leave a
   * record without bytes. An upload or an import may refer to the objects again
   * since then; those stay.
   */
  private async deleteUnreferencedObjects(target: {
    checksum: string;
    storageKey: string;
    searchablePdfStorageKey: string | null;
  }): Promise<void> {
    await this.databaseService.db.transaction(async (tx) => {
      await shareArchive(tx);
      await this.lockFileChecksum(tx, target.checksum);

      if (target.searchablePdfStorageKey) {
        const [document] = await tx
          .select({ id: documents.id })
          .from(documents)
          .where(eq(documents.searchablePdfStorageKey, target.searchablePdfStorageKey))
          .limit(1);
        if (!document) {
          await this.storageService.deleteObject(target.searchablePdfStorageKey);
        }
      }

      const [file] = await tx
        .select({ id: documentFiles.id })
        .from(documentFiles)
        .where(eq(documentFiles.storageKey, target.storageKey))
        .limit(1);
      if (!file) {
        await this.storageService.deleteObject(target.storageKey);
      }
    });
  }

  private async loadTagsByDocument(ids: string[]) {
    const rows = await this.databaseService.db
      .select({
        documentId: documentTagLinks.documentId,
        id: tags.id,
        name: tags.name,
        slug: tags.slug,
      })
      .from(documentTagLinks)
      .innerJoin(tags, eq(documentTagLinks.tagId, tags.id))
      .where(inArray(documentTagLinks.documentId, ids));

    const map = new Map<string, Array<{ id: string; name: string; slug: string }>>();
    for (const row of rows) {
      const existing = map.get(row.documentId) ?? [];
      existing.push({
        id: row.id,
        name: row.name,
        slug: row.slug,
      });
      map.set(row.documentId, existing);
    }

    return map;
  }

  private async loadLatestJobsByDocument(
    ids: string[],
    queueName: "document.process" | "document.embed",
  ): Promise<Map<string, ProcessingJobSummary>> {
    const rows = await this.databaseService.db
      .select({
        id: processingJobs.id,
        documentId: processingJobs.documentId,
        status: processingJobs.status,
        attempts: processingJobs.attempts,
        lastError: processingJobs.lastError,
        startedAt: processingJobs.startedAt,
        finishedAt: processingJobs.finishedAt,
        createdAt: processingJobs.createdAt,
        updatedAt: processingJobs.updatedAt,
      })
      .from(processingJobs)
      .where(and(inArray(processingJobs.documentId, ids), eq(processingJobs.queueName, queueName)))
      .orderBy(desc(processingJobs.createdAt), desc(processingJobs.id));

    const map = new Map<string, ProcessingJobSummary>();
    for (const row of rows) {
      if (map.has(row.documentId)) {
        continue;
      }

      map.set(row.documentId, {
        id: row.id,
        status: row.status,
        attempts: row.attempts,
        lastError: row.lastError,
        startedAt: row.startedAt?.toISOString() ?? null,
        finishedAt: row.finishedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      });
    }

    return map;
  }

  private async loadEmbeddingStateByDocument(
    ids: string[],
  ): Promise<
    Map<
      string,
      {
        stale: boolean;
        indexedChunkCount: number;
        totalChunkCount: number;
      }
    >
  > {
    if (ids.length === 0 || !this.processingService.isSemanticIndexingConfigured()) {
      return new Map();
    }

    const { provider, model } = this.processingService.getActiveEmbeddingConfiguration();
    if (!provider || !model) {
      return new Map();
    }

    const result = await this.databaseService.pool.query<{
      document_id: string;
      total_chunk_count: string;
      indexed_chunk_count: string;
      matching_hash_count: string;
    }>(
      `SELECT dc.document_id,
              count(*)::int AS total_chunk_count,
              count(e.chunk_index)::int AS indexed_chunk_count,
              count(*) FILTER (WHERE e.content_hash = dc.content_hash)::int AS matching_hash_count
       FROM document_chunks dc
       LEFT JOIN document_chunk_embeddings e
         ON e.document_id = dc.document_id
        AND e.chunk_index = dc.chunk_index
        AND e.provider = $2::embedding_provider
        AND e.model = $3
       WHERE dc.document_id = ANY($1::uuid[])
       GROUP BY dc.document_id`,
      [ids, provider, model],
    );

    return new Map(
      result.rows.map((row) => {
        const totalChunkCount = Number(row.total_chunk_count);
        const indexedChunkCount = Number(row.indexed_chunk_count);
        const matchingHashCount = Number(row.matching_hash_count);

        return [
          row.document_id,
          {
            stale: indexedChunkCount !== totalChunkCount || matchingHashCount !== totalChunkCount,
            indexedChunkCount,
            totalChunkCount,
          },
        ];
      }),
    );
  }

  private async loadMatchingLines(ids: string[], searchTerm?: string) {
    if (!searchTerm?.trim()) {
      return new Map<string, DocumentTextBlock[]>();
    }

    const normalizedSearch = `%${searchTerm.trim().slice(0, 120).replace(/\s+/g, "%")}%`;
    const rows = await this.databaseService.db
      .select({
        documentId: documentTextBlocks.documentId,
        page: documentTextBlocks.pageNumber,
        lineIndex: documentTextBlocks.lineIndex,
        boundingBox: documentTextBlocks.boundingBox,
        text: documentTextBlocks.text,
      })
      .from(documentTextBlocks)
      .where(
        and(
          inArray(documentTextBlocks.documentId, ids),
          sql`${documentTextBlocks.text} ILIKE ${normalizedSearch}`,
        ),
      )
      .orderBy(documentTextBlocks.documentId, documentTextBlocks.pageNumber, documentTextBlocks.lineIndex);

    const map = new Map<string, DocumentTextBlock[]>();
    for (const row of rows) {
      const existing = map.get(row.documentId) ?? [];
      if (existing.length >= 3) {
        continue;
      }

      existing.push({
        documentId: row.documentId,
        page: row.page,
        lineIndex: row.lineIndex,
        boundingBox: row.boundingBox,
        text: row.text,
      });
      map.set(row.documentId, existing);
    }

    return map;
  }

  private async loadSemanticMatchedChunks(
    ids: string[],
    provider: EmbeddingProvider,
    model: string,
    embeddingLiteral: string,
    maxChunkMatches: number,
  ): Promise<Map<string, SemanticMatchedChunk[]>> {
    if (ids.length === 0) {
      return new Map();
    }

    const result = await this.databaseService.pool.query<{
      document_id: string;
      chunk_index: number;
      heading: string | null;
      text: string;
      page_from: number | null;
      page_to: number | null;
      distance: string;
      similarity: string;
    }>(
      `WITH ranked AS (
         SELECT dc.document_id,
                dc.chunk_index,
                dc.heading,
                dc.text,
                dc.page_from,
                dc.page_to,
                (e.embedding <=> $4::halfvec)::float8 AS distance,
                (1 - (e.embedding <=> $4::halfvec)::float8) AS similarity,
                row_number() OVER (
                  PARTITION BY dc.document_id
                  ORDER BY e.embedding <=> $4::halfvec ASC, dc.chunk_index ASC
                ) AS chunk_rank
         FROM document_chunks dc
         INNER JOIN document_chunk_embeddings e
           ON e.document_id = dc.document_id
          AND e.chunk_index = dc.chunk_index
          AND e.provider = $2::embedding_provider
          AND e.model = $3
         WHERE dc.document_id = ANY($1::uuid[])
       )
       SELECT document_id,
              chunk_index,
              heading,
              text,
              page_from,
              page_to,
              distance::text,
              similarity::text
       FROM ranked
       WHERE chunk_rank <= $5
       ORDER BY document_id ASC, chunk_rank ASC`,
      [ids, provider, model, embeddingLiteral, maxChunkMatches],
    );

    const map = new Map<string, SemanticMatchedChunk[]>();
    for (const row of result.rows) {
      const existing = map.get(row.document_id) ?? [];
      existing.push({
        chunkIndex: row.chunk_index,
        heading: row.heading,
        text: row.text,
        pageFrom: row.page_from,
        pageTo: row.page_to,
        score: Number(row.similarity),
        distance: Number(row.distance),
      });
      map.set(row.document_id, existing);
    }

    return map;
  }

  private toDocument(
    row: DocumentRow,
    documentTags: Array<{ id: string; name: string; slug: string }>,
    latestProcessingJob: ProcessingJobSummary | null,
    latestEmbeddingJob: ProcessingJobSummary | null,
    embeddingState: {
      stale: boolean;
      indexedChunkCount: number;
      totalChunkCount: number;
    },
    matchingLines?: DocumentTextBlock[],
  ): Document {
    const semanticConfigured = this.processingService.isSemanticIndexingConfigured();
    const resolvedEmbeddingStatus: EmbeddingStatus = !semanticConfigured
      ? "not_configured"
      : row.embeddingStatus === "queued" ||
          row.embeddingStatus === "indexing" ||
          row.embeddingStatus === "failed"
        ? row.embeddingStatus
        : embeddingState.stale
          ? "stale"
          : row.chunkCount > 0
            ? "ready"
            : row.embeddingStatus;

    return {
      id: row.id,
      title: row.title,
      source: row.source,
      mimeType: row.mimeType,
      checksum: row.checksum,
      storageKey: row.storageKey,
      status: row.status,
      language: row.language,
      issueDate: dateToIso(row.issueDate),
      dueDate: dateToIso(row.dueDate),
      taskCompletedAt: row.taskCompletedAt?.toISOString() ?? null,
      expiryDate: dateToIso(row.expiryDate),
      amount: row.amount === null ? null : Number(row.amount),
      currency: row.currency,
      referenceNumber: row.referenceNumber,
      holderName: row.holderName,
      issuingAuthority: row.issuingAuthority,
      correspondent:
        row.correspondentId && row.correspondentName && row.correspondentSlug
          ? {
              id: row.correspondentId,
              name: row.correspondentName,
              slug: row.correspondentSlug,
            }
          : null,
      documentType:
        row.documentTypeId && row.documentTypeName && row.documentTypeSlug
          ? {
              id: row.documentTypeId,
              name: row.documentTypeName,
              slug: row.documentTypeSlug,
              description: row.documentTypeDescription,
              requiredFields: Array.isArray(row.documentTypeRequiredFields)
                ? row.documentTypeRequiredFields
                : [],
            }
          : null,
      tags: documentTags,
      confidence: row.confidence === null ? null : Number(row.confidence),
      reviewStatus: row.reviewStatus,
      reviewReasons: row.reviewReasons ?? [],
      reviewedAt: row.reviewedAt?.toISOString() ?? null,
      reviewNote: row.reviewNote,
      searchablePdfAvailable: Boolean(row.searchablePdfStorageKey),
      parseProvider: row.parseProvider ?? null,
      chunkCount: row.chunkCount ?? 0,
      embeddingStatus: resolvedEmbeddingStatus,
      embeddingProvider: row.embeddingProvider,
      embeddingModel: row.embeddingModel,
      embeddingsStale: semanticConfigured && embeddingState.stale,
      lastProcessingError: row.lastProcessingError,
      latestProcessingJob,
      latestEmbeddingJob,
      metadata: this.toDocumentMetadata(row.metadata),
      createdAt: row.createdAt.toISOString(),
      processedAt: row.processedAt?.toISOString() ?? null,
      matchingLines,
    };
  }

  /**
   * Some clients send dates as the user typed them. The column and the manual
   * lock have to hold the same day, and an unreadable date must not clear it.
   */
  private withIsoDates(input: UpdateDocumentInput): UpdateDocumentInput {
    const result = { ...input };
    for (const field of ["issueDate", "dueDate", "expiryDate"] as const) {
      const value = input[field];
      if (value === undefined) {
        continue;
      }
      // Without its time part, "2026-02-31T00:00:00Z" is refused, not moved to March.
      const date = parseDateOnly(value?.replace(/^(\d{4}-\d{2}-\d{2})T.*$/, "$1"));
      if (value?.trim() && !date) {
        throw new BadRequestException(`${field} is not a valid date; expected YYYY-MM-DD`);
      }
      result[field] = dateToIso(date);
    }
    return result;
  }

  private buildManualOverrides(
    existing: ManualOverrides | undefined,
    input: UpdateDocumentInput,
    userId: string,
  ): ManualOverrides | undefined {
    const hadManualChanges =
      (input.clearLockedFields?.length ?? 0) > 0 ||
      MANUAL_OVERRIDE_FIELDS.some((field) => Object.prototype.hasOwnProperty.call(input, field));

    if (!hadManualChanges) {
      return existing;
    }

    const nextLockedFields = new Set(existing?.lockedFields ?? []);
    const nextValues: ManualOverrides["values"] = {
      ...(existing?.values ?? {}),
    };

    for (const field of input.clearLockedFields ?? []) {
      nextLockedFields.delete(field);
      delete nextValues[field];
    }

    const assignIfPresent = <K extends ManualOverrideField>(
      field: K,
      value: ManualOverrides["values"][K],
    ) => {
      if (!Object.prototype.hasOwnProperty.call(input, field)) {
        return;
      }

      nextLockedFields.add(field);
      if (value === undefined) {
        delete nextValues[field];
        return;
      }

      nextValues[field] = value;
    };

    assignIfPresent("issueDate", input.issueDate ?? null);
    assignIfPresent("dueDate", input.dueDate ?? null);
    assignIfPresent("expiryDate", input.expiryDate ?? null);
    assignIfPresent("amount", input.amount ?? null);
    assignIfPresent(
      "currency",
      input.currency === undefined ? undefined : normalizeCurrencyCode(input.currency),
    );
    assignIfPresent("referenceNumber", input.referenceNumber ?? null);
    assignIfPresent("holderName", input.holderName ?? null);
    assignIfPresent("issuingAuthority", input.issuingAuthority ?? null);
    if (Object.prototype.hasOwnProperty.call(input, "correspondentId")) {
      if (input.correspondentId) {
        nextLockedFields.add("correspondentId");
        nextValues.correspondentId = input.correspondentId;
      } else {
        nextLockedFields.delete("correspondentId");
        delete nextValues.correspondentId;
      }
    }
    assignIfPresent("documentTypeId", input.documentTypeId ?? null);
    assignIfPresent("tagIds", input.tagIds);

    if (nextLockedFields.size === 0) {
      return undefined;
    }

    return {
      lockedFields: [...nextLockedFields],
      values: nextValues,
      updatedAt: new Date().toISOString(),
      updatedByUserId: userId,
    };
  }

  private withManualMetadata(
    metadata: DocumentMetadata,
    manualOverrides: ManualOverrides | undefined,
  ): DocumentMetadata {
    const nextMetadata: DocumentMetadata = {
      ...metadata,
    };

    if (manualOverrides) {
      nextMetadata.manual = manualOverrides;
    } else {
      delete nextMetadata.manual;
    }

    return nextMetadata;
  }

  /**
   * Resolves a bulk request's ids into the owner's existing documents and the
   * rest. Partial-failure semantics: the rest is reported, never silently
   * dropped, and the existing ones are still applied.
   */
  private async partitionOwnedDocuments(
    documentIds: string[],
    ownerUserId: string,
  ): Promise<{ owned: string[]; failed: Array<{ id: string; reason: string }> }> {
    const unique = [...new Set(documentIds)];
    const rows = await this.databaseService.db
      .select({ id: documents.id })
      .from(documents)
      .where(and(inArray(documents.id, unique), eq(documents.ownerUserId, ownerUserId)));
    const owned = new Set(rows.map((row) => row.id));
    return {
      owned: unique.filter((id) => owned.has(id)),
      failed: unique
        .filter((id) => !owned.has(id))
        .map((id) => ({ id, reason: "not-found" })),
    };
  }

  private async lockForBulkChange(tx: DatabaseTransaction, documentIds: string[]) {
    return tx
      .select({ id: documents.id, metadata: documents.metadata })
      .from(documents)
      .where(inArray(documents.id, documentIds))
      .orderBy(asc(documents.id))
      .for("update");
  }

  /** Locks the changed fields, so that reprocessing keeps them. */
  private async saveManualChange(
    tx: DatabaseTransaction,
    row: { id: string; metadata: DocumentMetadata },
    change: UpdateDocumentInput,
    userId: string,
  ): Promise<void> {
    await tx
      .update(documents)
      .set({
        metadata: this.withManualMetadata(
          row.metadata,
          this.buildManualOverrides(row.metadata.manual, change, userId),
        ),
        updatedAt: new Date(),
      })
      .where(eq(documents.id, row.id));
  }

  async bulkTagDocuments(
    principal: AuthenticatedPrincipal,
    input: BulkTagDocumentsRequest,
  ): Promise<BulkDocumentsResponse> {
    const [tag] = await this.databaseService.db
      .select({ id: tags.id })
      .from(tags)
      .where(eq(tags.id, input.tagId))
      .limit(1);
    if (!tag) {
      throw new NotFoundException("Tag not found");
    }

    const { owned, failed } = await this.partitionOwnedDocuments(
      input.documentIds,
      principal.userId,
    );

    if (owned.length > 0) {
      await this.databaseService.db.transaction(async (tx) => {
        const rows = await this.lockForBulkChange(tx, owned);
        let changed = new Set(owned);
        if (input.action === "add") {
          await tx
            .insert(documentTagLinks)
            .values(owned.map((documentId) => ({ documentId, tagId: input.tagId })))
            .onConflictDoNothing();
        } else {
          const removed = await tx
            .delete(documentTagLinks)
            .where(
              and(
                inArray(documentTagLinks.documentId, owned),
                eq(documentTagLinks.tagId, input.tagId),
              ),
            )
            .returning({ documentId: documentTagLinks.documentId });
          // A document that never had the tag was not corrected.
          changed = new Set(removed.map((link) => link.documentId));
        }

        const links = await tx
          .select()
          .from(documentTagLinks)
          .where(inArray(documentTagLinks.documentId, owned));
        for (const row of rows.filter(({ id }) => changed.has(id))) {
          const tagIds = links.filter((link) => link.documentId === row.id).map((link) => link.tagId);
          await this.saveManualChange(tx, row, { tagIds }, principal.userId);
        }
      });

      await this.databaseService.db.insert(auditEvents).values(
        owned.map((documentId) => ({
          actorUserId: principal.userId,
          documentId,
          eventType: "document.metadata_updated",
          payload: {
            changedFields: ["tagIds"],
            bulk: { tagId: input.tagId, action: input.action },
          },
        })),
      );
    }

    return { updated: owned, failed };
  }

  async bulkSetDocumentType(
    principal: AuthenticatedPrincipal,
    input: BulkSetDocumentTypeRequest,
  ): Promise<BulkDocumentsResponse> {
    if (input.documentTypeId !== null) {
      const [documentType] = await this.databaseService.db
        .select({ id: documentTypes.id })
        .from(documentTypes)
        .where(eq(documentTypes.id, input.documentTypeId))
        .limit(1);
      if (!documentType) {
        throw new NotFoundException("Document type not found");
      }
    }

    const { owned, failed } = await this.partitionOwnedDocuments(
      input.documentIds,
      principal.userId,
    );

    if (owned.length > 0) {
      await this.databaseService.db.transaction(async (tx) => {
        const rows = await this.lockForBulkChange(tx, owned);
        await tx
          .update(documents)
          .set({ documentTypeId: input.documentTypeId })
          .where(inArray(documents.id, owned));
        for (const row of rows) {
          await this.saveManualChange(
            tx,
            row,
            { documentTypeId: input.documentTypeId },
            principal.userId,
          );
        }
      });

      await this.databaseService.db.insert(auditEvents).values(
        owned.map((documentId) => ({
          actorUserId: principal.userId,
          documentId,
          eventType: "document.metadata_updated",
          payload: {
            changedFields: ["documentTypeId"],
            bulk: { documentTypeId: input.documentTypeId },
          },
        })),
      );
    }

    return { updated: owned, failed };
  }

  private async recordAuditEvent(input: {
    actorUserId?: string | null;
    documentId?: string | null;
    eventType: string;
    payload: Record<string, unknown>;
  }): Promise<void> {
    await this.databaseService.db.insert(auditEvents).values({
      actorUserId: input.actorUserId ?? null,
      documentId: input.documentId ?? null,
      eventType: input.eventType,
      payload: input.payload,
    });
  }

  private async getUserAiChatLanguage(userId: string): Promise<"en" | "de"> {
    const [user] = await this.databaseService.db
      .select({ aiChatLanguage: users.aiChatLanguage })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    return user?.aiChatLanguage === "de" ? "de" : "en";
  }

  private computeChecksum(buffer: Buffer): string {
    return createHash("sha256").update(buffer).digest("hex");
  }

  private toSearchablePdfFilename(originalFilename: string): string {
    const normalized = originalFilename.replace(/\.[^.]+$/, "");
    return `${normalized}.searchable.pdf`;
  }

  private toDocumentMetadata(metadata: Record<string, unknown> | null | undefined): DocumentMetadata {
    return {
      detectedKeywords: [],
      reviewReasons: [],
      chunkCount: 0,
      embedding: {
        configured: this.processingService.isSemanticIndexingConfigured(),
      },
      ...(metadata ?? {}),
    };
  }
}
