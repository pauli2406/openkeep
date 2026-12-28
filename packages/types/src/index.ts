import { z } from "zod";

export const processingModes = ["local-only", "hybrid", "cloud-assisted"] as const;
export const appLanguages = ["en", "de"] as const;
export const parseProviders = [
  "local-ocr",
  "google-document-ai-enterprise-ocr",
  "google-document-ai-gemini-layout-parser",
  "amazon-textract",
  "azure-ai-document-intelligence",
  "mistral-ocr",
] as const;
export const chatProviders = ["openai", "gemini", "mistral"] as const;
export const embeddingProviders = ["openai", "google-gemini", "voyage", "mistral"] as const;
export const documentSources = ["upload", "watch-folder", "email", "api"] as const;
export const documentStatuses = ["pending", "processing", "ready", "failed"] as const;
export const reviewStatuses = ["not_required", "pending", "resolved"] as const;
export const embeddingStatuses = [
  "not_configured",
  "queued",
  "indexing",
  "ready",
  "stale",
  "failed",
] as const;
export const reviewReasons = [
  "low_confidence",
  "processing_failed",
  "ocr_empty",
  "ocr_low_confidence",
  "missing_key_fields",
  "unsupported_format",
  "classification_ambiguous",
  "correspondent_unresolved",
  "validation_failed",
] as const;
export const processingJobStatuses = ["queued", "running", "completed", "failed"] as const;

// --- Offline document cache ---
//
// Shared vocabulary for client-side offline caches. The mobile app keeps a
// hand-copied equivalent (it deliberately has no workspace dependencies); the
// desktop cache reads these directly so both clients describe the same thing.

/**
 * What an offline cache can say about itself. `lastCachedAt` is the newest
 * per-document write time — when content actually entered the cache — kept
 * deliberately separate from any UI refresh counter, which mobile conflated.
 */
export type OfflineCacheSummary = {
  documentCount: number;
  fileStorageBytes: number;
  lastCachedAt: number | null;
};

/**
 * Parses a date-only value (`YYYY-MM-DD`) as a LOCAL date. Date-only strings
 * fed to `new Date()` are interpreted as UTC midnight, which shifts them a
 * day for every user west of Greenwich — offline due/overdue math must never
 * inherit that.
 */
export function parseDateOnlyLocal(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

// --- Accepted import formats ---
//
// One table for every client-side import surface: the web drop zone, desktop
// Open-with and picker imports, and desktop watch folders. They previously kept
// separate lists, which is how an extension could be accepted in one place and
// rejected in another.

export const importFormats = [
  { mimeType: "application/pdf", extensions: [".pdf"] },
  { mimeType: "image/jpeg", extensions: [".jpg", ".jpeg"] },
  { mimeType: "image/png", extensions: [".png"] },
  { mimeType: "image/tiff", extensions: [".tif", ".tiff"] },
  { mimeType: "image/heic", extensions: [".heic"] },
] as const;

export type ImportMimeType = (typeof importFormats)[number]["mimeType"];

export const importMimeTypes: readonly ImportMimeType[] = importFormats.map(
  (format) => format.mimeType,
);

export const importExtensions: readonly string[] = importFormats.flatMap(
  (format) => [...format.extensions],
);

/** The upload limit clients enforce before transferring anything. 64 MiB. */
export const IMPORT_MAX_BYTES = 67_108_864;

/** Resolves a lower-case extension including its dot, or `null` if unsupported. */
export function importMimeTypeForExtension(
  extension: string,
): ImportMimeType | null {
  const normalized = extension.toLowerCase();
  return (
    importFormats.find((format) =>
      (format.extensions as readonly string[]).includes(normalized),
    )?.mimeType ?? null
  );
}

export const ProcessingModeSchema = z.enum(processingModes);
export const AppLanguageSchema = z.enum(appLanguages);
export const ParseProviderSchema = z.enum(parseProviders);
export const ChatProviderSchema = z.enum(chatProviders);
export const EmbeddingProviderSchema = z.enum(embeddingProviders);
export const DocumentSourceSchema = z.enum(documentSources);
export const DocumentStatusSchema = z.enum(documentStatuses);
export const ReviewStatusSchema = z.enum(reviewStatuses);
export const EmbeddingStatusSchema = z.enum(embeddingStatuses);
export const ReviewReasonSchema = z.enum(reviewReasons);
export const ProcessingJobStatusSchema = z.enum(processingJobStatuses);

const isValidDateOnly = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));

  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
};

const DateOnlySchema = z.string().refine(isValidDateOnly, {
  message: "Invalid date; expected YYYY-MM-DD",
});

export const UserLanguagePreferencesSchema = z.object({
  uiLanguage: AppLanguageSchema,
  aiProcessingLanguage: AppLanguageSchema,
  aiChatLanguage: AppLanguageSchema,
  // Optional so existing clients that PATCH only the languages stay valid;
  // the server always includes it in responses.
  emailDigestEnabled: z.boolean().optional(),
});

export const BoundingBoxSchema = z.object({
  x: z.number().nonnegative(),
  y: z.number().nonnegative(),
  width: z.number().nonnegative(),
  height: z.number().nonnegative(),
});

export const ParsedDocumentLineSchema = z.object({
  lineIndex: z.number().int().nonnegative(),
  text: z.string(),
  // Null when the parse provider does not return geometry (e.g. Mistral OCR emits
  // markdown per page, not line boxes). Never fabricate boxes to satisfy the schema.
  boundingBox: BoundingBoxSchema.nullable(),
});

export const ParsedDocumentBlockSchema = z.object({
  blockIndex: z.number().int().nonnegative(),
  role: z.enum(["paragraph", "heading", "table", "key_value", "other"]).default("paragraph"),
  text: z.string(),
  boundingBox: BoundingBoxSchema.nullable().optional(),
  lineIndices: z.array(z.number().int().nonnegative()).default([]),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export const ParsedDocumentTableCellSchema = z.object({
  row: z.number().int().positive(),
  column: z.number().int().positive(),
  text: z.string(),
  rowSpan: z.number().int().positive().default(1),
  columnSpan: z.number().int().positive().default(1),
  boundingBox: BoundingBoxSchema.nullable().optional(),
  kind: z.enum(["header", "body", "footer"]).default("body"),
});

export const ParsedDocumentTableSchema = z.object({
  tableIndex: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  title: z.string().nullable().optional(),
  boundingBox: BoundingBoxSchema.nullable().optional(),
  cells: z.array(ParsedDocumentTableCellSchema),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export const ParsedDocumentKeyValueSchema = z.object({
  key: z.string(),
  value: z.string(),
  confidence: z.number().min(0).max(1).nullable().optional(),
  page: z.number().int().positive().nullable().optional(),
  keyBoundingBox: BoundingBoxSchema.nullable().optional(),
  valueBoundingBox: BoundingBoxSchema.nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export const ParsedDocumentChunkHintSchema = z.object({
  chunkIndex: z.number().int().nonnegative(),
  heading: z.string().nullable().optional(),
  text: z.string(),
  pageFrom: z.number().int().positive().nullable().optional(),
  pageTo: z.number().int().positive().nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export const ParsedDocumentPageSchema = z.object({
  pageNumber: z.number().int().positive(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  lines: z.array(ParsedDocumentLineSchema),
  blocks: z.array(ParsedDocumentBlockSchema).default([]),
});

/**
 * Structured metadata a parse provider extracted alongside OCR (e.g. Mistral's
 * document annotations). A capability of the parse output, not a new interface:
 * the extraction pipeline reads it as a hint and keeps its own fallbacks, so
 * providers without this capability are unaffected.
 */
export const ParsedDocumentPreExtractedSchema = z.object({
  source: z.string().min(1),
  model: z.string().nullable(),
  schemaVersion: z.string().min(1),
  documentType: z.string().nullable(),
  documentTypeConfidence: z.number().min(0).max(1).nullable(),
  title: z.string().nullable(),
  summary: z.string().nullable(),
  fields: z.record(z.string(), z.unknown()),
  fieldConfidence: z.record(z.string(), z.number()).default({}),
});

export const ParsedDocumentSchema = z.object({
  provider: ParseProviderSchema,
  parseStrategy: z.string().min(1),
  text: z.string(),
  language: z.string().nullable(),
  pages: z.array(ParsedDocumentPageSchema),
  tables: z.array(ParsedDocumentTableSchema).default([]),
  keyValues: z.array(ParsedDocumentKeyValueSchema).default([]),
  chunkHints: z.array(ParsedDocumentChunkHintSchema).default([]),
  searchablePdfPath: z.string().optional(),
  reviewReasons: z.array(ReviewReasonSchema),
  warnings: z.array(z.string()).default([]),
  providerMetadata: z.record(z.string(), z.unknown()).default({}),
  preExtracted: ParsedDocumentPreExtractedSchema.optional(),
  temporaryPaths: z.array(z.string()).optional(),
});

export const DocumentChunkSchema = z.object({
  id: z.string().uuid(),
  documentId: z.string().uuid(),
  chunkIndex: z.number().int().nonnegative(),
  heading: z.string().nullable(),
  text: z.string(),
  pageFrom: z.number().int().positive().nullable(),
  pageTo: z.number().int().positive().nullable(),
  strategyVersion: z.string().min(1),
  contentHash: z.string().min(64).max(64),
  metadata: z.record(z.string(), z.unknown()).default({}),
  createdAt: z.string().min(1),
});

export const DocumentChunkEmbeddingSchema = z.object({
  documentId: z.string().uuid(),
  chunkIndex: z.number().int().nonnegative(),
  provider: EmbeddingProviderSchema,
  model: z.string().min(1),
  dimensions: z.number().int().positive(),
  contentHash: z.string().min(64).max(64),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

export const TagSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  slug: z.string().min(1),
});

export const CategorySchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  slug: z.string().min(1),
  builtin: z.boolean(),
});

export const CategorySourceSchema = z.enum(["deterministic", "llm", "manual"]);

export const CorrespondentSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  slug: z.string().min(1),
  summary: z.string().nullable().optional(),
  categoryId: z.string().uuid().nullable().optional(),
  categoryName: z.string().nullable().optional(),
  categorySource: CategorySourceSchema.nullable().optional(),
});

export const CorrespondentIntelligenceProfileSchema = z.object({
  category: z.string().nullable(),
  subcategory: z.string().nullable().optional(),
  confidence: z.number().min(0).max(1).nullable().optional(),
  narrative: z.string().nullable().optional(),
  keySignals: z.array(z.string()).default([]),
});

export const CorrespondentIntelligenceTimelineEventSchema = z.object({
  date: z.string().nullable(),
  title: z.string().min(1),
  description: z.string().min(1),
  documentId: z.string().uuid().nullable().optional(),
  documentTitle: z.string().nullable().optional(),
});

export const CorrespondentIntelligenceChangeSchema = z.object({
  category: z.string().min(1),
  title: z.string().min(1),
  description: z.string().min(1),
  effectiveDate: z.string().nullable(),
  direction: z.enum(["increase", "decrease", "update", "notice", "unknown"]),
  valueBefore: z.string().nullable().optional(),
  valueAfter: z.string().nullable().optional(),
  currency: z.string().length(3).nullable().optional(),
  documentId: z.string().uuid().nullable().optional(),
  documentTitle: z.string().nullable().optional(),
});

export const CorrespondentIntelligenceFactSchema = z.object({
  label: z.string().min(1),
  value: z.string().min(1),
  asOf: z.string().nullable().optional(),
  documentId: z.string().uuid().nullable().optional(),
  documentTitle: z.string().nullable().optional(),
});

export const CorrespondentInsuranceInsightSchema = z.object({
  policyReferences: z.array(z.string()).default([]),
  latestPremiumAmount: z.number().nullable().optional(),
  latestPremiumCurrency: z.string().length(3).nullable().optional(),
  premiumChangeSummary: z.string().nullable().optional(),
  coverageHighlights: z.array(z.string()).default([]),
  renewalDate: z.string().nullable().optional(),
  cancellationWindow: z.string().nullable().optional(),
});

export const CorrespondentIntelligenceSchema = z.object({
  overview: z.string().nullable(),
  profile: CorrespondentIntelligenceProfileSchema.optional(),
  timeline: z.array(CorrespondentIntelligenceTimelineEventSchema).default([]),
  changes: z.array(CorrespondentIntelligenceChangeSchema).default([]),
  currentState: z.array(CorrespondentIntelligenceFactSchema).default([]),
  domainInsights: z
    .object({
      insurance: CorrespondentInsuranceInsightSchema.optional(),
    })
    .default({}),
  sourceDocumentIds: z.array(z.string().uuid()).default([]),
  provider: z.enum(["openai", "gemini", "mistral", "deterministic"]).nullable().optional(),
  model: z.string().nullable().optional(),
  generatedAt: z.string().nullable().optional(),
});

export const reviewEvidenceFields = [
  "correspondent",
  "issueDate",
  "dueDate",
  "amount",
  "currency",
  "referenceNumber",
  "expiryDate",
  "holderName",
  "issuingAuthority",
] as const;

export const DocumentTypeSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  slug: z.string().min(1),
  description: z.string().nullable().optional(),
  requiredFields: z.array(z.enum(reviewEvidenceFields)).default([]),
});

export const DocumentTextBlockSchema = z.object({
  documentId: z.string().uuid(),
  page: z.number().int().positive(),
  lineIndex: z.number().int().nonnegative(),
  boundingBox: BoundingBoxSchema.nullable(),
  text: z.string().min(1),
});

export const ReviewEvidenceFieldSchema = z.enum(reviewEvidenceFields);

export const ReviewEvidenceSchema = z.object({
  documentClass: z.enum(["invoice", "generic"]),
  requiredFields: z.array(ReviewEvidenceFieldSchema),
  missingFields: z.array(ReviewEvidenceFieldSchema),
  extracted: z.object({
    correspondent: z.boolean().default(false),
    issueDate: z.boolean().default(false),
    dueDate: z.boolean().default(false),
    amount: z.boolean().default(false),
    currency: z.boolean().default(false),
    referenceNumber: z.boolean().default(false),
    expiryDate: z.boolean().default(false),
    holderName: z.boolean().default(false),
    issuingAuthority: z.boolean().default(false),
  }),
  activeReasons: z.array(ReviewReasonSchema),
  confidence: z.number().min(0).max(1).nullable().optional(),
  confidenceThreshold: z.number().min(0).max(1).optional(),
  ocrTextLength: z.number().int().nonnegative().optional(),
  ocrEmptyThreshold: z.number().int().nonnegative().optional(),
});

export const CorrespondentExtractionCandidateSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().min(1),
  reason: z.string().optional(),
  score: z.number().min(0).max(1).optional(),
});

export const CorrespondentExtractionSchema = z.object({
  rawName: z.string().nullable().optional(),
  rawNameNormalized: z.string().nullable().optional(),
  resolvedName: z.string().nullable().optional(),
  matchStrategy: z
    .enum(["exact", "alias", "fuzzy", "llm_choice", "new", "review", "blocked", "none"])
    .optional(),
  confidence: z.number().min(0).max(1).nullable().optional(),
  evidenceLines: z.array(z.string()).optional(),
  candidateCorrespondents: z.array(CorrespondentExtractionCandidateSchema).optional(),
  blockedReason: z.string().nullable().optional(),
  provider: z.enum(["openai", "gemini", "mistral", "deterministic"]).optional(),
});

export const ManualOverrideFieldSchema = z.enum([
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
]);

export const ManualOverridesSchema = z.object({
  lockedFields: z.array(ManualOverrideFieldSchema).default([]),
  values: z
    .object({
      issueDate: z.string().nullable().optional(),
      dueDate: z.string().nullable().optional(),
      expiryDate: z.string().nullable().optional(),
      amount: z.number().nullable().optional(),
      currency: z.string().length(3).nullable().optional(),
      referenceNumber: z.string().nullable().optional(),
      holderName: z.string().nullable().optional(),
      issuingAuthority: z.string().nullable().optional(),
      correspondentId: z.string().uuid().nullable().optional(),
      documentTypeId: z.string().uuid().nullable().optional(),
      tagIds: z.array(z.string().uuid()).optional(),
    })
    .default({}),
  updatedAt: z.string().nullable().optional(),
  updatedByUserId: z.string().uuid().nullable().optional(),
});

export const DocumentMetadataSchema = z
  .object({
    extractionStrategy: z.string().optional(),
    normalizationStrategy: z.string().optional(),
    parseProvider: ParseProviderSchema.optional(),
    parseStrategy: z.string().optional(),
    documentTypeName: z.string().nullable().optional(),
    detectedKeywords: z.array(z.string()).optional(),
    pageCount: z.number().int().nonnegative().optional(),
    chunkCount: z.number().int().nonnegative().optional(),
    searchablePdfGenerated: z.boolean().optional(),
    reviewReasons: z.array(ReviewReasonSchema).optional(),
    parse: z
      .object({
        provider: ParseProviderSchema,
        strategy: z.string(),
        fallbackUsed: z.boolean().optional(),
        warnings: z.array(z.string()).optional(),
        keyValueCount: z.number().int().nonnegative().optional(),
        tableCount: z.number().int().nonnegative().optional(),
        providerMetadata: z.record(z.string(), z.unknown()).optional(),
      })
      .optional(),
    chunking: z
      .object({
        strategy: z.string(),
        chunkCount: z.number().int().nonnegative(),
        usedProviderHints: z.boolean().optional(),
      })
      .optional(),
    embedding: z
      .object({
        provider: EmbeddingProviderSchema.optional(),
        model: z.string().optional(),
        configured: z.boolean().optional(),
        chunkCount: z.number().int().nonnegative().optional(),
      })
      .optional(),
    correspondentExtraction: CorrespondentExtractionSchema.optional(),
    reviewEvidence: ReviewEvidenceSchema.optional(),
    manual: ManualOverridesSchema.optional(),
    intelligence: z
      .object({
        routing: z
          .object({
            documentType: z.string().nullable(),
            subtype: z.string().nullable().optional(),
            confidence: z.number().min(0).max(1).nullable().optional(),
            reasoningHints: z.array(z.string()).optional(),
            agentVersion: z.string().optional(),
            provider: z.enum(["openai", "gemini", "mistral", "deterministic"]).optional(),
            model: z.string().optional(),
          })
          .optional(),
        title: z
          .object({
            value: z.string().nullable(),
            confidence: z.number().min(0).max(1).nullable().optional(),
            provider: z.enum(["openai", "gemini", "mistral", "deterministic"]).optional(),
            model: z.string().optional(),
          })
          .optional(),
        summary: z
          .object({
            value: z.string().nullable(),
            confidence: z.number().min(0).max(1).nullable().optional(),
            provider: z.enum(["openai", "gemini", "mistral", "deterministic"]).optional(),
            model: z.string().optional(),
          })
          .optional(),
        extraction: z
          .object({
            documentType: z.string().nullable().optional(),
            fields: z.record(z.string(), z.unknown()).default({}),
            fieldConfidence: z.record(z.string(), z.number().min(0).max(1)).default({}),
            fieldProvenance: z
              .record(
                z.string(),
                z.object({
                  source: z.string(),
                  provider: z.string().optional(),
                  page: z.number().int().positive().nullable().optional(),
                  lineIndex: z.number().int().nonnegative().nullable().optional(),
                  snippet: z.string().nullable().optional(),
                }),
              )
              .default({}),
            provider: z.enum(["openai", "gemini", "mistral", "deterministic"]).optional(),
            model: z.string().optional(),
          })
          .optional(),
        tagging: z
          .object({
            tags: z.array(z.string()).default([]),
            confidence: z.number().min(0).max(1).nullable().optional(),
            provider: z.enum(["openai", "gemini", "mistral", "deterministic"]).optional(),
            model: z.string().optional(),
          })
          .optional(),
        correspondentResolution: z
          .object({
            resolvedName: z.string().nullable(),
            confidence: z.number().min(0).max(1).nullable().optional(),
            strategy: z.string().optional(),
            provider: z.enum(["openai", "gemini", "mistral", "deterministic"]).optional(),
            model: z.string().optional(),
          })
          .optional(),
        validation: z
          .object({
            normalizedFields: z.record(z.string(), z.unknown()).default({}),
            errors: z.array(z.string()).default([]),
            warnings: z.array(z.string()).default([]),
            duplicateSignals: z.record(z.string(), z.unknown()).default({}),
          })
          .optional(),
        pipeline: z
          .object({
            framework: z.string().optional(),
            runId: z.string().optional(),
            status: z.string().optional(),
            providerOrder: z.array(z.enum(["mistral", "gemini", "openai"])).optional(),
            durationsMs: z.record(z.string(), z.number().nonnegative()).default({}),
            agentVersions: z.record(z.string(), z.string()).default({}),
          })
          .optional(),
      })
      .optional(),
  })
  .passthrough();

export const ProcessingJobSummarySchema = z.object({
  id: z.string().uuid(),
  status: ProcessingJobStatusSchema,
  attempts: z.number().int().nonnegative(),
  lastError: z.string().nullable(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

export const DocumentSchema = z.object({
  id: z.string().uuid(),
  title: z.string().min(1),
  source: DocumentSourceSchema,
  mimeType: z.string().min(1),
  checksum: z.string().min(64).max(64),
  storageKey: z.string().min(1),
  status: DocumentStatusSchema,
  language: z.string().nullable(),
  issueDate: z.string().nullable(),
  dueDate: z.string().nullable(),
  taskCompletedAt: z.string().datetime({ offset: true }).nullable(),
  expiryDate: z.string().nullable(),
  amount: z.number().nullable(),
  currency: z.string().length(3).nullable(),
  referenceNumber: z.string().nullable(),
  holderName: z.string().nullable(),
  issuingAuthority: z.string().nullable(),
  correspondent: CorrespondentSchema.nullable(),
  documentType: DocumentTypeSchema.nullable(),
  tags: z.array(TagSchema),
  confidence: z.number().min(0).max(1).nullable(),
  reviewStatus: ReviewStatusSchema,
  reviewReasons: z.array(ReviewReasonSchema),
  reviewedAt: z.string().nullable(),
  reviewNote: z.string().nullable(),
  searchablePdfAvailable: z.boolean(),
  parseProvider: ParseProviderSchema.nullable().optional(),
  chunkCount: z.number().int().nonnegative().default(0),
  embeddingStatus: EmbeddingStatusSchema.default("not_configured"),
  embeddingProvider: EmbeddingProviderSchema.nullable().optional(),
  embeddingModel: z.string().nullable().optional(),
  embeddingsStale: z.boolean().default(false),
  lastProcessingError: z.string().nullable(),
  latestProcessingJob: ProcessingJobSummarySchema.nullable(),
  latestEmbeddingJob: ProcessingJobSummarySchema.nullable().optional(),
  metadata: DocumentMetadataSchema,
  createdAt: z.string().min(1),
  processedAt: z.string().nullable(),
  snippets: z.array(z.string()).optional(),
  matchingLines: z.array(DocumentTextBlockSchema).optional(),
});

/**
 * Upload result. The API deliberately creates a new document even when the
 * binary is already stored — the file record is deduplicated by checksum, the
 * document is not — so the response has to say so explicitly for a client to
 * be able to report it (#92). `duplicateOf` names the oldest existing document
 * sharing this content, or null on a first import.
 */
export const UploadDocumentResponseSchema = DocumentSchema.extend({
  duplicateOf: z
    .object({
      id: z.string().uuid(),
      title: z.string(),
      createdAt: z.string(),
    })
    .nullable(),
});

export const SearchDocumentsFiltersSchema = z.object({
  year: z.number().int().min(1970).max(2100).optional(),
  dateFrom: DateOnlySchema.optional(),
  dateTo: DateOnlySchema.optional(),
  dueDateFrom: DateOnlySchema.optional(),
  dueDateTo: DateOnlySchema.optional(),
  expiryDateFrom: DateOnlySchema.optional(),
  expiryDateTo: DateOnlySchema.optional(),
  /** Restrict to documents with a due date whose task is not marked done. */
  openTasksOnly: z.boolean().optional(),
  reviewStatus: ReviewStatusSchema.optional(),
  correspondentId: z.string().uuid().optional(),
  correspondentIds: z.array(z.string().uuid()).optional(),
  documentTypeId: z.string().uuid().optional(),
  documentTypeIds: z.array(z.string().uuid()).optional(),
  status: DocumentStatusSchema.optional(),
  statuses: z.array(DocumentStatusSchema).optional(),
  tags: z.array(z.string().uuid()).optional(),
  // Categories resolve through the correspondent assignment (#270).
  categoryIds: z.array(z.string().uuid()).optional(),
  /** Only documents whose correspondent has no category (or none at all). */
  uncategorized: z.boolean().optional(),
  amountMin: z.number().optional(),
  amountMax: z.number().optional(),
});

export const SearchDocumentsRequestSchema = z.object({
  query: z.string().trim().optional(),
  filters: SearchDocumentsFiltersSchema.optional(),
  sort: z.enum(["createdAt", "issueDate", "dueDate", "title"]).default("createdAt"),
  direction: z.enum(["asc", "desc"]).default("desc"),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
});

export const SearchDocumentsResponseSchema = z.object({
  items: z.array(DocumentSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  appliedFilters: SearchDocumentsFiltersSchema.default({}),
});

export const SemanticMatchedChunkSchema = z.object({
  chunkIndex: z.number().int().nonnegative(),
  heading: z.string().nullable(),
  text: z.string(),
  pageFrom: z.number().int().positive().nullable(),
  pageTo: z.number().int().positive().nullable(),
  score: z.number().nonnegative(),
  distance: z.number().nullable(),
});

export const SemanticSearchRequestSchema = z.object({
  query: z.string().trim().min(1),
  filters: SearchDocumentsFiltersSchema.optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
  maxChunkMatches: z.number().int().min(1).max(10).default(3),
});

export const SemanticSearchResultSchema = z.object({
  document: DocumentSchema,
  score: z.number().nonnegative(),
  semanticScore: z.number().nonnegative().nullable(),
  keywordScore: z.number().nonnegative().nullable(),
  matchedChunks: z.array(SemanticMatchedChunkSchema),
});

export const SemanticSearchResponseSchema = z.object({
  items: z.array(SemanticSearchResultSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  appliedFilters: SearchDocumentsFiltersSchema.default({}),
});

export const DashboardInsightStatsSchema = z.object({
  totalDocuments: z.number().int().nonnegative(),
  pendingReview: z.number().int().nonnegative(),
  documentTypesCount: z.number().int().nonnegative(),
  correspondentsCount: z.number().int().nonnegative(),
});

export const CorrespondentTypeCountSchema = z.object({
  name: z.string().min(1),
  count: z.number().int().nonnegative(),
});

export const DashboardTopCorrespondentSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  slug: z.string().min(1),
  documentCount: z.number().int().nonnegative(),
  totalAmount: z.number().nullable(),
  currency: z.string().length(3).nullable(),
  latestDocDate: z.string().nullable(),
  documentTypes: z.array(CorrespondentTypeCountSchema),
});

export const DashboardDeadlineItemSchema = z.object({
  documentId: z.string().uuid(),
  title: z.string().min(1),
  referenceNumber: z.string().nullable().optional(),
  dueDate: z.string(),
  amount: z.number().nullable(),
  currency: z.string().length(3).nullable(),
  correspondentName: z.string().nullable(),
  documentTypeName: z.string().nullable().optional(),
  taskLabel: z.string().min(1),
  daysUntilDue: z.number().int(),
  isOverdue: z.boolean(),
  taskCompletedAt: z.string().datetime({ offset: true }).nullable(),
});

export const MonthlyActivityPointSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  count: z.number().int().nonnegative(),
});

export const DashboardInsightsResponseSchema = z.object({
  stats: DashboardInsightStatsSchema,
  topCorrespondents: z.array(DashboardTopCorrespondentSchema),
  upcomingDeadlines: z.array(DashboardDeadlineItemSchema),
  overdueItems: z.array(DashboardDeadlineItemSchema),
  recentDocuments: z.array(DocumentSchema),
  monthlyActivity: z.array(MonthlyActivityPointSchema),
});

export const CorrespondentSummaryStatusSchema = z.enum([
  "ready",
  "pending",
  "unavailable",
]);

export const CorrespondentTimelinePointSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  count: z.number().int().nonnegative(),
});

export const CorrespondentInsightsResponseSchema = z.object({
  correspondent: CorrespondentSchema.extend({
    summaryGeneratedAt: z.string().nullable().optional(),
    intelligenceGeneratedAt: z.string().nullable().optional(),
  }),
  summaryStatus: CorrespondentSummaryStatusSchema,
  summary: z.string().nullable(),
  intelligenceStatus: CorrespondentSummaryStatusSchema,
  intelligence: CorrespondentIntelligenceSchema.nullable(),
  stats: z.object({
    documentCount: z.number().int().nonnegative(),
    totalAmount: z.number().nullable(),
    currency: z.string().length(3).nullable(),
    dateRange: z.object({
      from: z.string().nullable(),
      to: z.string().nullable(),
    }),
    avgConfidence: z.number().min(0).max(1).nullable(),
  }),
  documentTypeBreakdown: z.array(CorrespondentTypeCountSchema),
  timeline: z.array(CorrespondentTimelinePointSchema),
  recentDocuments: z.array(DocumentSchema),
  upcomingDeadlines: z.array(DashboardDeadlineItemSchema),
});

export const DocumentsTimelineMonthSchema = z.object({
  month: z.number().int().min(1).max(12),
  count: z.number().int().nonnegative(),
  topCorrespondents: z.array(z.string()),
  topTypes: z.array(z.string()),
});

export const DocumentsTimelineYearSchema = z.object({
  year: z.number().int().min(1970).max(2100),
  count: z.number().int().nonnegative(),
  months: z.array(DocumentsTimelineMonthSchema),
});

export const DocumentsTimelineResponseSchema = z.object({
  years: z.array(DocumentsTimelineYearSchema),
});

export const DeadlineWindowSchema = z.enum(["upcoming", "due", "overdue"]);

export const NotificationItemSchema = z.object({
  id: z.string().uuid(),
  documentId: z.string().uuid(),
  documentTitle: z.string(),
  correspondentName: z.string().nullable(),
  kind: z.string(),
  window: DeadlineWindowSchema,
  dueDate: z.string(),
  amount: z.number().nullable(),
  currency: z.string().nullable(),
  createdAt: z.string(),
  readAt: z.string().nullable(),
  emailDeliveredAt: z.string().nullable(),
  desktopDeliveredAt: z.string().nullable(),
});

export const NotificationsResponseSchema = z.object({
  items: z.array(NotificationItemSchema),
  unreadCount: z.number().int().nonnegative(),
});

export const EmailIngestStatusResponseSchema = z.object({
  configured: z.boolean(),
  mailbox: z
    .object({
      host: z.string(),
      folder: z.string(),
      user: z.string(),
    })
    .nullable(),
  lastPoll: z.record(z.unknown()).nullable(),
  counts: z.object({
    imported: z.number().int().nonnegative(),
    skipped: z.number().int().nonnegative(),
    rejected: z.number().int().nonnegative(),
  }),
  recentRejections: z.array(
    z.object({
      fromAddress: z.string(),
      subject: z.string().nullable(),
      status: z.string(),
      reason: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
});

export const TaxYearMembershipSchema = z.enum(["tag", "type", "both"]);

export const TaxYearDocumentSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  issueDate: z.string().nullable(),
  correspondentName: z.string().nullable(),
  amount: z.number().nullable(),
  currency: z.string().nullable(),
  memberVia: TaxYearMembershipSchema,
});

export const TaxYearTotalSchema = z.object({
  currency: z.string(),
  sum: z.number(),
  count: z.number().int().nonnegative(),
});

export const TaxYearGroupSchema = z.object({
  documentTypeId: z.string().uuid().nullable(),
  documentType: z.string().nullable(),
  count: z.number().int().nonnegative(),
  unsummedCount: z.number().int().nonnegative(),
  totals: z.array(TaxYearTotalSchema),
  documents: z.array(TaxYearDocumentSchema),
});

export const TaxYearResponseSchema = z.object({
  year: z.number().int().min(1970).max(2100),
  documentCount: z.number().int().nonnegative(),
  unsummedCount: z.number().int().nonnegative(),
  totals: z.array(TaxYearTotalSchema),
  groups: z.array(TaxYearGroupSchema),
});

export const BulkTagDocumentsRequestSchema = z.object({
  documentIds: z.array(z.string().uuid()).min(1).max(200),
  tagId: z.string().uuid(),
  action: z.enum(["add", "remove"]),
});

export const BulkSetDocumentTypeRequestSchema = z.object({
  documentIds: z.array(z.string().uuid()).min(1).max(200),
  documentTypeId: z.string().uuid().nullable(),
});

export const BulkDocumentsResponseSchema = z.object({
  updated: z.array(z.string().uuid()),
  failed: z.array(
    z.object({
      id: z.string().uuid(),
      reason: z.string(),
    }),
  ),
});

export const UploadDocumentMetadataSchema = z.object({
  title: z.string().trim().min(1).optional(),
  source: DocumentSourceSchema.default("upload"),
});

export const UpdateDocumentSchema = z.object({
  title: z.string().trim().min(1).optional(),
  dueDate: z.string().nullable().optional(),
  taskCompletedAt: z.string().datetime({ offset: true }).nullable().optional(),
  issueDate: z.string().nullable().optional(),
  expiryDate: z.string().nullable().optional(),
  amount: z.number().nullable().optional(),
  currency: z.string().length(3).nullable().optional(),
  referenceNumber: z.string().nullable().optional(),
  holderName: z.string().nullable().optional(),
  issuingAuthority: z.string().nullable().optional(),
  correspondentId: z.string().uuid().nullable().optional(),
  documentTypeId: z.string().uuid().nullable().optional(),
  tagIds: z.array(z.string().uuid()).optional(),
  clearLockedFields: z.array(ManualOverrideFieldSchema).optional(),
  status: DocumentStatusSchema.optional(),
});

export const ListReviewDocumentsRequestSchema = z.object({
  processingStatus: DocumentStatusSchema.optional(),
  reason: ReviewReasonSchema.optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
});

export const ResolveReviewRequestSchema = z.object({
  reviewNote: z.string().trim().min(1).max(2_000).nullable().optional(),
});

export const RequeueDocumentProcessingRequestSchema = z.object({
  force: z.boolean().default(true),
});

export const RequeueDocumentProcessingResponseSchema = z.object({
  queued: z.literal(true),
  documentId: z.string().uuid(),
  processingJobId: z.string().uuid(),
});

export const ReprocessDocumentRequestSchema = z.object({
  parseProvider: ParseProviderSchema.optional(),
});

export const BatchReprocessDocumentsRequestSchema = z
  .object({
    scope: z.enum(["selected", "filtered", "all"]).default("selected"),
    documentIds: z.array(z.string().uuid()).optional(),
    filters: SearchDocumentsFiltersSchema.optional(),
    parseProvider: ParseProviderSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (value.scope === "selected" && (!value.documentIds || value.documentIds.length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["documentIds"],
        message: "documentIds are required when scope is selected",
      });
    }
  });

export const BatchReprocessDocumentsResponseSchema = z.object({
  queued: z.literal(true),
  queuedCount: z.number().int().nonnegative(),
  skippedCount: z.number().int().nonnegative(),
  queuedDocumentIds: z.array(z.string().uuid()),
  skippedDocumentIds: z.array(z.string().uuid()),
});

export const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
});

export const SetupOwnerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(12),
  displayName: z.string().min(1),
});

export const RefreshSchema = z.object({
  refreshToken: z.string().min(1),
});

export const CreateApiTokenSchema = z.object({
  name: z.string().min(1).max(120),
  expiresAt: z.string().nullable().optional(),
});

export const CurrentUserSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  displayName: z.string().min(1),
  isOwner: z.boolean(),
  twoFactorEnabled: z.boolean().default(false),
  preferences: UserLanguagePreferencesSchema,
  createdAt: z.string().min(1),
});

export const UpdateUserLanguagePreferencesSchema = UserLanguagePreferencesSchema;

export const ApiTokenSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  tokenPrefix: z.string().min(1),
  lastUsedAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
  createdAt: z.string().min(1),
});

export const CreateApiTokenResponseSchema = z.object({
  id: z.string().uuid(),
  token: z.string().min(1),
  name: z.string().min(1),
  expiresAt: z.string().nullable(),
});

export const SuccessResponseSchema = z.object({
  success: z.literal(true),
});

export const AuthTokensSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
});

// --- Two-factor authentication (TOTP) ---

// Login can either return tokens directly, or, if the account has 2FA
// enabled, a short-lived challenge token that must be exchanged together
// with a TOTP/recovery code via POST /auth/login/2fa.
export const TwoFactorChallengeSchema = z.object({
  requiresTwoFactor: z.literal(true),
  twoFactorToken: z.string().min(1),
});

export const LoginResponseSchema = z.union([AuthTokensSchema, TwoFactorChallengeSchema]);

export const TwoFactorLoginSchema = z.object({
  twoFactorToken: z.string().min(1),
  // 6-digit TOTP code or an 8+ char recovery code.
  code: z.string().min(6).max(20),
});

export const TwoFactorSetupResponseSchema = z.object({
  secret: z.string().min(1),
  otpauthUrl: z.string().min(1),
  qrDataUrl: z.string().min(1),
  // Short-lived signed token that carries the pending secret until the
  // user confirms enrollment with a valid code.
  enrollmentToken: z.string().min(1),
});

export const EnableTwoFactorSchema = z.object({
  enrollmentToken: z.string().min(1),
  code: z.string().length(6),
});

export const EnableTwoFactorResponseSchema = z.object({
  recoveryCodes: z.array(z.string().min(1)),
});

export const DisableTwoFactorSchema = z.object({
  password: z.string().min(1),
  code: z.string().min(6).max(20),
});

export const ProviderConfigSchema = z.object({
  mode: ProcessingModeSchema,
  activeParseProvider: ParseProviderSchema,
  fallbackParseProvider: ParseProviderSchema.nullable().optional(),
  activeChatProvider: ChatProviderSchema.nullable().optional(),
  activeEmbeddingProvider: EmbeddingProviderSchema.nullable().optional(),
  openaiModel: z.string().optional(),
  geminiModel: z.string().optional(),
  mistralModel: z.string().optional(),
  openaiEmbeddingModel: z.string().optional(),
  geminiEmbeddingModel: z.string().optional(),
  voyageEmbeddingModel: z.string().optional(),
  mistralEmbeddingModel: z.string().optional(),
  hasOpenAiKey: z.boolean().default(false),
  hasGeminiKey: z.boolean().default(false),
  hasMistralKey: z.boolean().default(false),
  hasVoyageKey: z.boolean().default(false),
  hasGoogleCloudConfig: z.boolean().default(false),
  hasAwsTextractConfig: z.boolean().default(false),
  hasAzureDocumentIntelligenceConfig: z.boolean().default(false),
  hasMistralOcrConfig: z.boolean().default(false),
  hasMistralEmbeddingConfig: z.boolean().default(false),
  hasSmtpConfig: z.boolean().default(false),
  hasImapConfig: z.boolean().default(false),
});

export const HealthResponseSchema = z.object({
  status: z.string(),
  provider: ProviderConfigSchema,
});

export const ParseProviderAvailabilitySchema = z.object({
  id: ParseProviderSchema,
  available: z.boolean(),
});

export const EmbeddingProviderAvailabilitySchema = z.object({
  id: EmbeddingProviderSchema,
  available: z.boolean(),
  model: z.string().nullable(),
});

export const HealthProvidersResponseSchema = z.object({
  activeParseProvider: ParseProviderSchema,
  fallbackParseProvider: ParseProviderSchema.nullable(),
  activeChatProvider: ChatProviderSchema.nullable(),
  activeEmbeddingProvider: EmbeddingProviderSchema.nullable(),
  parseProviders: z.array(ParseProviderAvailabilitySchema),
  embeddingProviders: z.array(EmbeddingProviderAvailabilitySchema),
});

export const ProcessingStatusJobSchema = z.object({
  id: z.string().uuid(),
  documentId: z.string().uuid(),
  queueName: z.string(),
  status: ProcessingJobStatusSchema,
  attempts: z.number().int().nonnegative(),
  lastError: z.string().nullable(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  createdAt: z.string(),
});

export const ProcessingStatusResponseSchema = z.object({
  queues: z.object({
    processing: z.object({
      depth: z.number().int().nonnegative(),
    }),
    embedding: z.object({
      depth: z.number().int().nonnegative(),
    }),
  }),
  documents: z.object({
    byStatus: z.record(z.string(), z.number().int().nonnegative()),
    pendingReview: z.number().int().nonnegative(),
  }),
  recentJobs: z.array(ProcessingStatusJobSchema),
});

export const QueueDocumentProcessingPayloadSchema = z.object({
  documentId: z.string().uuid(),
  force: z.boolean().default(false),
  processingJobId: z.string().uuid().optional(),
  retryCount: z.number().int().nonnegative().default(0),
  parseProvider: ParseProviderSchema.optional(),
  fallbackParseProvider: ParseProviderSchema.nullable().optional(),
});

export const QueueDocumentEmbeddingPayloadSchema = z.object({
  documentId: z.string().uuid(),
  force: z.boolean().default(false),
  embeddingJobId: z.string().uuid().optional(),
  retryCount: z.number().int().nonnegative().default(0),
  embeddingProvider: EmbeddingProviderSchema.optional(),
  embeddingModel: z.string().optional(),
});

export const ReindexEmbeddingsRequestSchema = z.object({
  documentIds: z.array(z.string().uuid()).optional(),
  filters: SearchDocumentsFiltersSchema.optional(),
  scope: z.enum(["stale", "all"]).default("stale"),
});

export const ReadinessResponseSchema = z.object({
  status: z.enum(["ok", "degraded"]),
  checks: z.object({
    database: z.boolean(),
    objectStorage: z.boolean(),
    queue: z.boolean(),
  }),
});

export const AuditEventSchema = z.object({
  id: z.string().uuid(),
  actorUserId: z.string().uuid().nullable(),
  actorDisplayName: z.string().nullable().optional(),
  actorEmail: z.string().nullable().optional(),
  documentId: z.string().uuid().nullable(),
  eventType: z.string().min(1),
  payload: z.record(z.string(), z.unknown()).default({}),
  createdAt: z.string().min(1),
});

export const DocumentHistoryResponseSchema = z.object({
  documentId: z.string().uuid(),
  items: z.array(AuditEventSchema),
});

export const DocumentTextResponseSchema = z.object({
  documentId: z.string().uuid(),
  blocks: z.array(DocumentTextBlockSchema),
});

export const CreateTagSchema = z.object({
  name: z.string().trim().min(1).max(255),
});

export const UpdateTagSchema = z.object({
  name: z.string().trim().min(1).max(255),
});

export const CreateCorrespondentSchema = z.object({
  name: z.string().trim().min(1).max(255),
});

export const UpdateCorrespondentSchema = z.object({
  name: z.string().trim().min(1).max(255),
  // Optional: setting it stamps the manual source; null clears the category.
  categoryId: z.string().uuid().nullable().optional(),
});

export const CreateCategorySchema = z.object({
  name: z.string().trim().min(1).max(255),
});

export const UpdateCategorySchema = z.object({
  name: z.string().trim().min(1).max(255),
});

export const CreateDocumentTypeSchema = z.object({
  name: z.string().trim().min(1).max(255),
  description: z.string().trim().max(2_000).nullable().optional(),
  requiredFields: z.array(ReviewEvidenceFieldSchema).optional(),
});

export const UpdateDocumentTypeSchema = z.object({
  name: z.string().trim().min(1).max(255).optional(),
  description: z.string().trim().max(2_000).nullable().optional(),
  requiredFields: z.array(ReviewEvidenceFieldSchema).optional(),
});

export const MergeTaxonomySchema = z.object({
  targetId: z.string().uuid(),
});

export const DeleteTaxonomyResponseSchema = z.object({
  deleted: z.literal(true),
});

export const DeleteDocumentResponseSchema = z.object({
  deleted: z.literal(true),
});

export const AnswerCitationSchema = z.object({
  documentId: z.string().uuid(),
  documentTitle: z.string().min(1),
  chunkIndex: z.number().int().nonnegative(),
  pageFrom: z.number().int().positive().nullable(),
  pageTo: z.number().int().positive().nullable(),
  quote: z.string().min(1),
  score: z.number().nonnegative(),
  // 1-based excerpt number matching the [n] markers the model cites inline.
  // Clients resolve [n] to this citation exactly instead of fuzzy title matching.
  index: z.number().int().positive().optional(),
  // Whether the answer actually cited this excerpt ([n] appears in the text).
  // Absent on legacy payloads — treat as used for backwards compatibility.
  used: z.boolean().optional(),
});

export const AnswerHistoryTurnSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(8000),
});

export const AnswerQueryRequestSchema = z.object({
  query: z.string().trim().min(1),
  filters: SearchDocumentsFiltersSchema.optional(),
  /** Prior conversation turns (oldest first), capped so a runaway client cannot blow the prompt. */
  history: z.array(AnswerHistoryTurnSchema).max(12).optional(),
  maxDocuments: z.number().int().min(1).max(10).default(5),
  maxCitations: z.number().int().min(1).max(12).default(6),
  maxChunkMatches: z.number().int().min(1).max(10).default(6),
});

export const AnswerRouteSchema = z.enum(["semantic", "structured", "hybrid"]);

export const AnswerStructuredDataSchema = z.object({
  kind: z.enum(["deadline_items"]),
  title: z.string().min(1),
  description: z.string().nullable(),
  items: z.array(DashboardDeadlineItemSchema),
  totalOpenCount: z.number().int().nonnegative(),
  totalAmount: z.number().nullable(),
  currency: z.string().length(3).nullable(),
  windowStart: z.string().nullable(),
  windowEnd: z.string().nullable(),
});

export const AnswerStructuredDocumentListSchema = z.object({
  // "document_table" is the generic variant the chat agent emits for arbitrary
  // metadata queries; the two named kinds predate it (regex-router routes).
  kind: z.enum(["pending_review_documents", "expiring_contracts", "document_table"]),
  title: z.string().min(1),
  description: z.string().nullable(),
  items: z.array(DocumentSchema),
  totalCount: z.number().int().nonnegative(),
  windowStart: z.string().nullable().optional(),
  windowEnd: z.string().nullable().optional(),
});

export const AnswerStructuredPayloadSchema = z.union([
  AnswerStructuredDataSchema,
  AnswerStructuredDocumentListSchema,
]);

export const AnswerQueryResponseSchema = z.object({
  status: z.enum(["answered", "insufficient_evidence"]),
  route: AnswerRouteSchema.default("semantic"),
  answer: z.string().nullable(),
  reasoning: z.string().nullable().optional(),
  citations: z.array(AnswerCitationSchema),
  results: z.array(SemanticSearchResultSchema),
  structuredData: AnswerStructuredPayloadSchema.nullable().optional(),
});

export const DocumentAskRequestSchema = z.object({
  question: z.string().trim().min(1).max(2000),
});

/**
 * Body of the deprecated `POST /documents/:id/qa` endpoint. Kept only so the
 * legacy path is validated like every other route; the stream endpoint
 * persists its own entry now.
 */
export const SaveDocumentQaEntryRequestSchema = z.object({
  question: z.string().trim().min(1).max(2000),
  answer: z.string().max(20000),
  citations: z.array(
    z.object({
      chunkIndex: z.number().int().nonnegative(),
      pageFrom: z.number().int().positive().nullable(),
      pageTo: z.number().int().positive().nullable(),
      quote: z.string(),
      score: z.number(),
    }),
  ),
});

export const DocumentAskCitationSchema = z.object({
  chunkIndex: z.number().int().nonnegative(),
  pageFrom: z.number().int().positive().nullable(),
  pageTo: z.number().int().positive().nullable(),
  // 1-based excerpt number matching the [n] markers; absent on legacy history rows.
  index: z.number().int().positive().optional(),
  used: z.boolean().optional(),
  quote: z.string().min(1),
  score: z.number().nonnegative(),
});

export const DocumentAskResponseSchema = z.object({
  status: z.enum(["answered", "insufficient_evidence"]),
  answer: z.string().nullable(),
  citations: z.array(DocumentAskCitationSchema),
});

export const DocumentSummaryResponseSchema = z.object({
  summary: z.string(),
  provider: z.string(),
  model: z.string(),
  generatedAt: z.string(),
});

const ArchiveTimestampSchema = z.string().datetime({ offset: true });
const ArchiveDateSchema = DateOnlySchema;

export const ArchiveTagSchema = TagSchema.extend({
  createdAt: ArchiveTimestampSchema,
});

// Correspondents and document types may carry an empty slug when their name has
// no Latin transliteration. That must not make the archive impossible to export.
export const ArchiveCorrespondentSchema = CorrespondentSchema.extend({
  slug: z.string(),
  normalizedName: z.string().min(1),
  createdAt: ArchiveTimestampSchema,
  summary: z.string().nullable().optional(),
  summaryGeneratedAt: ArchiveTimestampSchema.nullable().optional(),
  intelligence: CorrespondentIntelligenceSchema.nullable().optional(),
  intelligenceGeneratedAt: ArchiveTimestampSchema.nullable().optional(),
});

export const ArchiveCategorySchema = CategorySchema.extend({
  createdAt: ArchiveTimestampSchema,
});

export const ArchiveCorrespondentAliasSchema = z.object({
  id: z.string().uuid(),
  correspondentId: z.string().uuid(),
  alias: z.string(),
  normalizedAlias: z.string().min(1),
  source: z.string().min(1),
  confidence: z.number().min(0).max(1).nullable(),
  createdAt: ArchiveTimestampSchema,
  updatedAt: ArchiveTimestampSchema,
});

/** Carries no user: like documents, the conversation goes to the importing user. */
export const ArchiveDocumentQaEntrySchema = z.object({
  id: z.string().uuid(),
  documentId: z.string().uuid(),
  question: z.string(),
  answer: z.string(),
  // Stored citations vary by the version that wrote them; one odd entry must
  // not make the whole archive impossible to export.
  citations: z.array(z.record(z.string(), z.unknown())),
  createdAt: ArchiveTimestampSchema,
});

export const ArchiveDocumentTypeSchema = DocumentTypeSchema.extend({
  slug: z.string(),
  createdAt: ArchiveTimestampSchema,
});

export const ArchiveFileSchema = z.object({
  id: z.string().uuid(),
  checksum: z.string().min(64).max(64),
  storageKey: z.string().min(1),
  originalFilename: z.string().min(1),
  mimeType: z.string().min(1),
  sizeBytes: z.number().int().nonnegative(),
  createdAt: ArchiveTimestampSchema,
  contentBase64: z.string().nullable(),
});

export const ArchiveDocumentSchema = z.object({
  id: z.string().uuid(),
  ownerUserId: z.string().uuid(),
  fileId: z.string().uuid(),
  title: z.string().min(1),
  source: DocumentSourceSchema,
  status: DocumentStatusSchema,
  mimeType: z.string().min(1),
  language: z.string().nullable(),
  fullText: z.string(),
  pageCount: z.number().int().nonnegative(),
  issueDate: ArchiveDateSchema.nullable(),
  dueDate: ArchiveDateSchema.nullable(),
  taskCompletedAt: ArchiveTimestampSchema.nullable().default(null),
  expiryDate: ArchiveDateSchema.nullable().default(null),
  amount: z.number().nullable(),
  currency: z.string().length(3).nullable(),
  referenceNumber: z.string().nullable(),
  holderName: z.string().nullable().default(null),
  issuingAuthority: z.string().nullable().default(null),
  confidence: z.number().min(0).max(1).nullable(),
  reviewStatus: ReviewStatusSchema,
  reviewReasons: z.array(ReviewReasonSchema),
  reviewedAt: ArchiveTimestampSchema.nullable(),
  reviewNote: z.string().nullable(),
  searchablePdfStorageKey: z.string().nullable(),
  parseProvider: ParseProviderSchema.nullable(),
  chunkCount: z.number().int().nonnegative(),
  embeddingStatus: EmbeddingStatusSchema,
  embeddingProvider: EmbeddingProviderSchema.nullable(),
  embeddingModel: z.string().nullable(),
  lastProcessingError: z.string().nullable(),
  correspondentId: z.string().uuid().nullable(),
  documentTypeId: z.string().uuid().nullable(),
  metadata: DocumentMetadataSchema,
  createdAt: ArchiveTimestampSchema,
  processedAt: ArchiveTimestampSchema.nullable(),
  updatedAt: ArchiveTimestampSchema,
});

export const ArchiveDocumentTagLinkSchema = z.object({
  documentId: z.string().uuid(),
  tagId: z.string().uuid(),
  createdAt: ArchiveTimestampSchema,
});

export const ArchiveDocumentPageSchema = z.object({
  id: z.string().uuid(),
  documentId: z.string().uuid(),
  pageNumber: z.number().int().positive(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
});

export const ArchiveDocumentTextBlockSchema = z.object({
  id: z.string().uuid(),
  documentId: z.string().uuid(),
  pageNumber: z.number().int().positive(),
  lineIndex: z.number().int().nonnegative(),
  boundingBox: BoundingBoxSchema.nullable(),
  text: z.string().min(1),
});

export const ArchiveDocumentChunkSchema = z.object({
  id: z.string().uuid(),
  documentId: z.string().uuid(),
  chunkIndex: z.number().int().nonnegative(),
  heading: z.string().nullable(),
  text: z.string(),
  pageFrom: z.number().int().positive().nullable(),
  pageTo: z.number().int().positive().nullable(),
  strategyVersion: z.string().min(1),
  contentHash: z.string().min(64).max(64),
  metadata: z.record(z.string(), z.unknown()).default({}),
  createdAt: ArchiveTimestampSchema,
});

export const ArchiveDocumentChunkEmbeddingSchema = z.object({
  documentId: z.string().uuid(),
  chunkIndex: z.number().int().nonnegative(),
  provider: EmbeddingProviderSchema,
  model: z.string().min(1),
  dimensions: z.number().int().positive(),
  embeddingLiteral: z.string().min(1),
  contentHash: z.string().min(64).max(64),
  createdAt: ArchiveTimestampSchema,
  updatedAt: ArchiveTimestampSchema,
});

export const ArchiveProcessingJobSchema = z.object({
  id: z.string().uuid(),
  documentId: z.string().uuid(),
  queueName: z.string().min(1),
  status: ProcessingJobStatusSchema,
  attempts: z.number().int().nonnegative(),
  payload: z.record(z.string(), z.unknown()).default({}),
  lastError: z.string().nullable(),
  startedAt: ArchiveTimestampSchema.nullable(),
  finishedAt: ArchiveTimestampSchema.nullable(),
  createdAt: ArchiveTimestampSchema,
  updatedAt: ArchiveTimestampSchema,
});

export const ArchiveAuditEventSchema = z.object({
  id: z.string().uuid(),
  actorUserId: z.string().uuid().nullable(),
  documentId: z.string().uuid().nullable(),
  eventType: z.string().min(1),
  payload: z.record(z.string(), z.unknown()).default({}),
  createdAt: ArchiveTimestampSchema,
});

export const ArchiveDerivedObjectSchema = z.object({
  storageKey: z.string().min(1),
  contentBase64: z.string().nullable(),
});

/** Written by releases that did not export categories, aliases, or Q&A history. */
export const ArchiveSnapshotV1Schema = z.object({
  version: z.literal(1),
  exportedAt: ArchiveTimestampSchema,
  tags: z.array(ArchiveTagSchema),
  correspondents: z.array(ArchiveCorrespondentSchema),
  documentTypes: z.array(ArchiveDocumentTypeSchema),
  files: z.array(ArchiveFileSchema),
  documents: z.array(ArchiveDocumentSchema),
  documentTagLinks: z.array(ArchiveDocumentTagLinkSchema),
  documentPages: z.array(ArchiveDocumentPageSchema),
  documentTextBlocks: z.array(ArchiveDocumentTextBlockSchema),
  documentChunks: z.array(ArchiveDocumentChunkSchema),
  documentChunkEmbeddings: z.array(ArchiveDocumentChunkEmbeddingSchema),
  processingJobs: z.array(ArchiveProcessingJobSchema),
  auditEvents: z.array(ArchiveAuditEventSchema),
  derivedObjects: z.array(ArchiveDerivedObjectSchema),
});

/**
 * The current export format. A list that is added here needs a new version:
 * the import must be able to tell "empty" from "not contained".
 */
export const ArchiveSnapshotSchema = ArchiveSnapshotV1Schema.extend({
  version: z.literal(2),
  categories: z.array(ArchiveCategorySchema),
  correspondentAliases: z.array(ArchiveCorrespondentAliasSchema),
  documentQaHistory: z.array(ArchiveDocumentQaEntrySchema),
});

export const ImportableArchiveSnapshotSchema = z.discriminatedUnion("version", [
  ArchiveSnapshotV1Schema,
  ArchiveSnapshotSchema,
]);

export const ArchiveImportRequestSchema = z.object({
  mode: z.enum(["replace", "merge"]).default("replace"),
  snapshot: ImportableArchiveSnapshotSchema,
});

export const ArchiveImportResultSchema = z.object({
  imported: z.literal(true),
  mode: z.enum(["replace", "merge"]),
  documentCount: z.number().int().nonnegative(),
  fileCount: z.number().int().nonnegative(),
  /** What the snapshot could not provide and what the import did about it. */
  warnings: z.array(z.string()),
});

export const WatchFolderScanRequestSchema = z.object({
  dryRun: z.boolean().default(false),
});

export const WatchFolderScanSummarySchema = z.object({
  total: z.number().int().nonnegative(),
  imported: z.number().int().nonnegative(),
  duplicate: z.number().int().nonnegative(),
  unsupported: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  planned: z.number().int().nonnegative(),
});

export const WatchFolderScanHistoryItemSchema = z.object({
  scannedAt: ArchiveTimestampSchema,
  dryRun: z.boolean(),
  imported: z.number().int().nonnegative(),
  duplicate: z.number().int().nonnegative(),
  unsupported: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  planned: z.number().int().nonnegative(),
});

/**
 * Read-only watch-folder status. `GET /archive/watch-folder` answers this
 * without walking the folder or writing an audit entry, so a page can poll it
 * safely; the scan endpoint stays for actually importing.
 */
export const WatchFolderStatusResponseSchema = z.object({
  configured: z.boolean(),
  configuredPath: z.string().nullable(),
  lastScan: WatchFolderScanHistoryItemSchema.nullable(),
  lastImport: WatchFolderScanHistoryItemSchema.nullable(),
  history: z.array(WatchFolderScanHistoryItemSchema),
});

export const WatchFolderScanItemSchema = z.object({
  path: z.string().min(1),
  action: z.enum(["imported", "duplicate", "unsupported", "failed", "planned"]),
  destinationPath: z.string().nullable(),
  documentId: z.string().uuid().nullable(),
  reason: z.string().min(1),
  mimeType: z.string().min(1).nullable(),
  failureCode: z
    .enum([
      "mime_type_missing",
      "mime_type_not_allowed",
      "upload_failed",
      "archive_import_running",
    ])
    .nullable(),
  detail: z.string().nullable(),
});

export const WatchFolderScanResponseSchema = z.object({
  configuredPath: z.string().min(1),
  dryRun: z.boolean(),
  summary: WatchFolderScanSummarySchema,
  items: z.array(WatchFolderScanItemSchema),
  history: z.array(WatchFolderScanHistoryItemSchema),
});

export type BoundingBox = z.infer<typeof BoundingBoxSchema>;
export type ParseProvider = z.infer<typeof ParseProviderSchema>;
export type EmbeddingProvider = z.infer<typeof EmbeddingProviderSchema>;
export type ParsedDocumentLine = z.infer<typeof ParsedDocumentLineSchema>;
export type ParsedDocumentBlock = z.infer<typeof ParsedDocumentBlockSchema>;
export type ParsedDocumentTableCell = z.infer<typeof ParsedDocumentTableCellSchema>;
export type ParsedDocumentTable = z.infer<typeof ParsedDocumentTableSchema>;
export type ParsedDocumentKeyValue = z.infer<typeof ParsedDocumentKeyValueSchema>;
export type ParsedDocumentChunkHint = z.infer<typeof ParsedDocumentChunkHintSchema>;
export type ParsedDocumentPage = z.infer<typeof ParsedDocumentPageSchema>;
export type ParsedDocument = z.infer<typeof ParsedDocumentSchema>;
export type DocumentChunk = z.infer<typeof DocumentChunkSchema>;
export type DocumentChunkEmbedding = z.infer<typeof DocumentChunkEmbeddingSchema>;
export type Tag = z.infer<typeof TagSchema>;
export type Correspondent = z.infer<typeof CorrespondentSchema>;
export type CorrespondentIntelligence = z.infer<typeof CorrespondentIntelligenceSchema>;
export type DocumentType = z.infer<typeof DocumentTypeSchema>;
export type DocumentTextBlock = z.infer<typeof DocumentTextBlockSchema>;
export type ReviewEvidenceField = z.infer<typeof ReviewEvidenceFieldSchema>;
export type ReviewEvidence = z.infer<typeof ReviewEvidenceSchema>;
export type ManualOverrideField = z.infer<typeof ManualOverrideFieldSchema>;
export type ManualOverrides = z.infer<typeof ManualOverridesSchema>;
export type DocumentMetadata = z.infer<typeof DocumentMetadataSchema>;
export type ReviewStatus = z.infer<typeof ReviewStatusSchema>;
export type EmbeddingStatus = z.infer<typeof EmbeddingStatusSchema>;
export type ReviewReason = z.infer<typeof ReviewReasonSchema>;
export type ProcessingJobStatus = z.infer<typeof ProcessingJobStatusSchema>;
export type ProcessingJobSummary = z.infer<typeof ProcessingJobSummarySchema>;
export type Document = z.infer<typeof DocumentSchema>;
export type UploadDocumentResponse = z.infer<typeof UploadDocumentResponseSchema>;
export type SearchDocumentsRequest = z.infer<typeof SearchDocumentsRequestSchema>;
export type SearchDocumentsResponse = z.infer<typeof SearchDocumentsResponseSchema>;
export type SemanticMatchedChunk = z.infer<typeof SemanticMatchedChunkSchema>;
export type SemanticSearchRequest = z.infer<typeof SemanticSearchRequestSchema>;
export type SemanticSearchResult = z.infer<typeof SemanticSearchResultSchema>;
export type SemanticSearchResponse = z.infer<typeof SemanticSearchResponseSchema>;
export type DashboardInsightStats = z.infer<typeof DashboardInsightStatsSchema>;
export type CorrespondentTypeCount = z.infer<typeof CorrespondentTypeCountSchema>;
export type DashboardTopCorrespondent = z.infer<typeof DashboardTopCorrespondentSchema>;
export type DashboardDeadlineItem = z.infer<typeof DashboardDeadlineItemSchema>;
export type MonthlyActivityPoint = z.infer<typeof MonthlyActivityPointSchema>;
export type DashboardInsightsResponse = z.infer<typeof DashboardInsightsResponseSchema>;
export type CorrespondentSummaryStatus = z.infer<typeof CorrespondentSummaryStatusSchema>;
export type CorrespondentTimelinePoint = z.infer<typeof CorrespondentTimelinePointSchema>;
export type CorrespondentInsightsResponse = z.infer<
  typeof CorrespondentInsightsResponseSchema
>;
export type DocumentsTimelineMonth = z.infer<typeof DocumentsTimelineMonthSchema>;
export type DocumentsTimelineYear = z.infer<typeof DocumentsTimelineYearSchema>;
export type DocumentsTimelineResponse = z.infer<typeof DocumentsTimelineResponseSchema>;
export type DeadlineWindow = z.infer<typeof DeadlineWindowSchema>;
export type NotificationItem = z.infer<typeof NotificationItemSchema>;
export type NotificationsResponse = z.infer<typeof NotificationsResponseSchema>;
export type EmailIngestStatusResponse = z.infer<typeof EmailIngestStatusResponseSchema>;
export type TaxYearMembership = z.infer<typeof TaxYearMembershipSchema>;
export type TaxYearDocument = z.infer<typeof TaxYearDocumentSchema>;
export type TaxYearTotal = z.infer<typeof TaxYearTotalSchema>;
export type TaxYearGroup = z.infer<typeof TaxYearGroupSchema>;
export type TaxYearResponse = z.infer<typeof TaxYearResponseSchema>;
export type BulkTagDocumentsRequest = z.infer<typeof BulkTagDocumentsRequestSchema>;
export type BulkSetDocumentTypeRequest = z.infer<typeof BulkSetDocumentTypeRequestSchema>;
export type BulkDocumentsResponse = z.infer<typeof BulkDocumentsResponseSchema>;
export type UploadDocumentMetadata = z.infer<typeof UploadDocumentMetadataSchema>;
export type UpdateDocumentInput = z.infer<typeof UpdateDocumentSchema>;
export type ListReviewDocumentsRequest = z.infer<typeof ListReviewDocumentsRequestSchema>;
export type ResolveReviewRequest = z.infer<typeof ResolveReviewRequestSchema>;
export type RequeueDocumentProcessingRequest = z.infer<
  typeof RequeueDocumentProcessingRequestSchema
>;
export type RequeueDocumentProcessingResponse = z.infer<
  typeof RequeueDocumentProcessingResponseSchema
>;
export type ReprocessDocumentRequest = z.infer<typeof ReprocessDocumentRequestSchema>;
export type BatchReprocessDocumentsRequest = z.infer<
  typeof BatchReprocessDocumentsRequestSchema
>;
export type BatchReprocessDocumentsResponse = z.infer<
  typeof BatchReprocessDocumentsResponseSchema
>;
export type LoginInput = z.infer<typeof LoginSchema>;
export type SetupOwnerInput = z.infer<typeof SetupOwnerSchema>;
export type RefreshInput = z.infer<typeof RefreshSchema>;
export type LoginResponse = z.infer<typeof LoginResponseSchema>;
export type TwoFactorChallenge = z.infer<typeof TwoFactorChallengeSchema>;
export type TwoFactorLoginInput = z.infer<typeof TwoFactorLoginSchema>;
export type TwoFactorSetupResponse = z.infer<typeof TwoFactorSetupResponseSchema>;
export type EnableTwoFactorInput = z.infer<typeof EnableTwoFactorSchema>;
export type EnableTwoFactorResponse = z.infer<typeof EnableTwoFactorResponseSchema>;
export type DisableTwoFactorInput = z.infer<typeof DisableTwoFactorSchema>;
export type AppLanguage = z.infer<typeof AppLanguageSchema>;
export type CreateApiTokenInput = z.infer<typeof CreateApiTokenSchema>;
export type CurrentUser = z.infer<typeof CurrentUserSchema>;
export type UserLanguagePreferences = z.infer<typeof UserLanguagePreferencesSchema>;
export type UpdateUserLanguagePreferences = z.infer<typeof UpdateUserLanguagePreferencesSchema>;
export type ApiToken = z.infer<typeof ApiTokenSchema>;
export type CreateApiTokenResponse = z.infer<typeof CreateApiTokenResponseSchema>;
export type SuccessResponse = z.infer<typeof SuccessResponseSchema>;
export type AuthTokens = z.infer<typeof AuthTokensSchema>;
export type ProviderConfig = z.infer<typeof ProviderConfigSchema>;
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
export type ParseProviderAvailability = z.infer<typeof ParseProviderAvailabilitySchema>;
export type EmbeddingProviderAvailability = z.infer<
  typeof EmbeddingProviderAvailabilitySchema
>;
export type HealthProvidersResponse = z.infer<typeof HealthProvidersResponseSchema>;
export type ProcessingStatusJob = z.infer<typeof ProcessingStatusJobSchema>;
export type ProcessingStatusResponse = z.infer<typeof ProcessingStatusResponseSchema>;
export type QueueDocumentProcessingPayload = z.infer<
  typeof QueueDocumentProcessingPayloadSchema
>;
export type QueueDocumentEmbeddingPayload = z.infer<
  typeof QueueDocumentEmbeddingPayloadSchema
>;
export type ReindexEmbeddingsRequest = z.infer<typeof ReindexEmbeddingsRequestSchema>;
export type ReadinessResponse = z.infer<typeof ReadinessResponseSchema>;
export type AuditEvent = z.infer<typeof AuditEventSchema>;
export type DocumentHistoryResponse = z.infer<typeof DocumentHistoryResponseSchema>;
export type DocumentTextResponse = z.infer<typeof DocumentTextResponseSchema>;
export type CreateTagInput = z.infer<typeof CreateTagSchema>;
export type UpdateTagInput = z.infer<typeof UpdateTagSchema>;
export type CreateCorrespondentInput = z.infer<typeof CreateCorrespondentSchema>;
export type UpdateCorrespondentInput = z.infer<typeof UpdateCorrespondentSchema>;
export type Category = z.infer<typeof CategorySchema>;
export type CategorySource = z.infer<typeof CategorySourceSchema>;
export type CreateCategoryInput = z.infer<typeof CreateCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof UpdateCategorySchema>;
export type CreateDocumentTypeInput = z.infer<typeof CreateDocumentTypeSchema>;
export type UpdateDocumentTypeInput = z.infer<typeof UpdateDocumentTypeSchema>;
export type MergeTaxonomyInput = z.infer<typeof MergeTaxonomySchema>;
export type DeleteTaxonomyResponse = z.infer<typeof DeleteTaxonomyResponseSchema>;
export type DeleteDocumentResponse = z.infer<typeof DeleteDocumentResponseSchema>;
export type AnswerCitation = z.infer<typeof AnswerCitationSchema>;
export type AnswerRoute = z.infer<typeof AnswerRouteSchema>;
export type AnswerStructuredData = z.infer<typeof AnswerStructuredDataSchema>;
export type AnswerStructuredDocumentList = z.infer<typeof AnswerStructuredDocumentListSchema>;
export type AnswerStructuredPayload = z.infer<typeof AnswerStructuredPayloadSchema>;
export type AnswerQueryRequest = z.infer<typeof AnswerQueryRequestSchema>;
export type AnswerHistoryTurn = z.infer<typeof AnswerHistoryTurnSchema>;
export type SearchDocumentsFilters = z.infer<typeof SearchDocumentsFiltersSchema>;
export type AnswerQueryResponse = z.infer<typeof AnswerQueryResponseSchema>;
export type DocumentAskRequest = z.infer<typeof DocumentAskRequestSchema>;
export type DocumentAskCitation = z.infer<typeof DocumentAskCitationSchema>;
export type SaveDocumentQaEntryRequest = z.infer<typeof SaveDocumentQaEntryRequestSchema>;
export type DocumentAskResponse = z.infer<typeof DocumentAskResponseSchema>;
export type DocumentSummaryResponse = z.infer<typeof DocumentSummaryResponseSchema>;
export type ArchiveTag = z.infer<typeof ArchiveTagSchema>;
export type ArchiveCorrespondent = z.infer<typeof ArchiveCorrespondentSchema>;
export type ArchiveDocumentType = z.infer<typeof ArchiveDocumentTypeSchema>;
export type ArchiveFile = z.infer<typeof ArchiveFileSchema>;
export type ArchiveDocument = z.infer<typeof ArchiveDocumentSchema>;
export type ArchiveDocumentTagLink = z.infer<typeof ArchiveDocumentTagLinkSchema>;
export type ArchiveDocumentPage = z.infer<typeof ArchiveDocumentPageSchema>;
export type ArchiveDocumentTextBlock = z.infer<typeof ArchiveDocumentTextBlockSchema>;
export type ArchiveDocumentChunk = z.infer<typeof ArchiveDocumentChunkSchema>;
export type ArchiveDocumentChunkEmbedding = z.infer<typeof ArchiveDocumentChunkEmbeddingSchema>;
export type ArchiveProcessingJob = z.infer<typeof ArchiveProcessingJobSchema>;
export type ArchiveAuditEvent = z.infer<typeof ArchiveAuditEventSchema>;
export type ArchiveDerivedObject = z.infer<typeof ArchiveDerivedObjectSchema>;
export type ArchiveSnapshot = z.infer<typeof ArchiveSnapshotSchema>;
export type ImportableArchiveSnapshot = z.infer<typeof ImportableArchiveSnapshotSchema>;
export type ArchiveImportRequest = z.infer<typeof ArchiveImportRequestSchema>;
export type ArchiveImportResult = z.infer<typeof ArchiveImportResultSchema>;
export type WatchFolderScanRequest = z.infer<typeof WatchFolderScanRequestSchema>;
export type WatchFolderStatusResponse = z.infer<typeof WatchFolderStatusResponseSchema>;
export type WatchFolderScanSummary = z.infer<typeof WatchFolderScanSummarySchema>;
export type WatchFolderScanHistoryItem = z.infer<typeof WatchFolderScanHistoryItemSchema>;
export type WatchFolderScanItem = z.infer<typeof WatchFolderScanItemSchema>;
export type WatchFolderScanResponse = z.infer<typeof WatchFolderScanResponseSchema>;
