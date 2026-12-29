import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import {
  auditEvents,
  categories,
  correspondentAliases,
  correspondents,
  documentChunkEmbeddings,
  documentChunks,
  documentFiles,
  documentPages,
  documentQaHistory,
  documentTagLinks,
  documentTextBlocks,
  documentTypes,
  documents,
  processingJobs,
  tags,
} from "@openkeep/db";
import type { AuthenticatedPrincipal } from "../auth/auth.types";
import { AppConfigService } from "../common/config/app-config.service";
import { ArchiveImportRunningException, lockArchiveForImport } from "../common/db/archive-lock";
import { DatabaseService, type DatabaseTransaction } from "../common/db/database.service";
import { ObjectStorageService } from "../common/storage/storage.service";
import { DocumentsService, contentKey } from "../documents/documents.service";
import {
  ArchiveImportResult,
  ArchiveSnapshot,
  ArchiveSnapshotSchema,
  type ImportableArchiveSnapshot,
  ImportableArchiveSnapshotSchema,
  type WatchFolderScanHistoryItem,
  WatchFolderScanItem,
  WatchFolderScanRequest,
  WatchFolderStatusResponse,
  WatchFolderScanResponse,
  type WatchFolderScanSummary,
} from "@openkeep/types";
import { createHash } from "crypto";
import { lookup as lookupMimeType } from "mime-types";
import { mkdir, open, readFile, readdir, rename, rm } from "node:fs/promises";
import { basename, dirname, extname, join, relative } from "node:path";
import { setTimeout } from "node:timers/promises";
import { and, desc, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { z } from "zod";

interface SnapshotUploadPlan {
  key: string;
  buffer: Buffer;
  contentType: string;
  /** The key is the checksum of the bytes, so an existing object is the same one. */
  contentAddressed: boolean;
}

/** The category columns of a correspondent that is already on this instance. */
type CategoryAssignment = Pick<
  typeof correspondents.$inferSelect,
  "categoryId" | "categorySource"
>;

interface ReplacedObject {
  key: string;
  contentType: string;
  previousBuffer: Buffer | null;
}

const SUPPORTED_WATCH_FOLDER_MIME_TYPES = new Set([
  "application/pdf",
  "image/heic",
  "image/heif",
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/tif",
  "image/tiff",
  "image/webp",
]);

const WATCH_FOLDER_SCAN_HISTORY_LIMIT = 5;

/** PostgreSQL accepts at most 65,535 parameters per statement. */
const INSERT_BATCH_SIZE = 1_000;

/** Object downloads an export runs at the same time. */
const DOWNLOAD_BATCH_SIZE = 10;

const sha256 = (buffer: Buffer): string => createHash("sha256").update(buffer).digest("hex");

const inBatches = <T>(rows: T[], size = INSERT_BATCH_SIZE): T[][] =>
  Array.from({ length: Math.ceil(rows.length / size) }, (_, index) =>
    rows.slice(index * size, (index + 1) * size),
  );

/**
 * Every table a replace import empties. TRUNCATE runs without CASCADE on
 * purpose: a table that starts referencing the archive has to be listed here,
 * and until someone decides what happens to its rows the import fails instead
 * of deleting them unnoticed.
 */
const ARCHIVE_TABLES = sql.raw(
  [
    "document_chunk_embeddings",
    "document_chunks",
    "document_text_blocks",
    "document_pages",
    "document_tag_links",
    "document_qa_history",
    "notifications",
    "processing_jobs",
    "audit_events",
    "documents",
    "document_files",
    "tags",
    "document_types",
    "correspondent_aliases",
    "correspondents",
  ].join(", "),
);

const TABLE_LOCK_ATTEMPTS = 100;
const TABLE_LOCK_RETRY_MS = 100;
const LOCK_NOT_AVAILABLE = "55P03";
const UNIQUE_VIOLATION = "23505";

@Injectable()
export class ArchiveService {
  constructor(
    @Inject(AppConfigService) private readonly configService: AppConfigService,
    @Inject(DatabaseService) private readonly databaseService: DatabaseService,
    @Inject(ObjectStorageService) private readonly storageService: ObjectStorageService,
    @Inject(DocumentsService) private readonly documentsService: DocumentsService,
  ) {}

  async exportSnapshot(): Promise<ArchiveSnapshot> {
    const { rows, fileRows, originals } = await this.readArchiveWithOriginals();

    // A searchable PDF is derived. One that is gone is exported as "none", and
    // reprocessing the document creates it again.
    const searchablePdfKeys = new Set(
      rows.documents.flatMap((document) => document.searchablePdfStorageKey ?? []),
    );
    const searchablePdfs = await this.downloadObjects(
      [...searchablePdfKeys].map((storageKey) => ({ storageKey })),
    );
    const derivedObjects = [...searchablePdfs].map(([storageKey, contentBase64]) => ({
      storageKey,
      contentBase64,
    }));

    return ArchiveSnapshotSchema.parse({
      version: 2,
      exportedAt: new Date().toISOString(),
      categories: rows.categories.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
      })),
      correspondentAliases: rows.correspondentAliases.map((row) => ({
        ...row,
        confidence: row.confidence === null ? null : Number(row.confidence),
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
      documentQaHistory: rows.documentQaHistory.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
      })),
      tags: rows.tags.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
      })),
      correspondents: rows.correspondents.map((row) => ({
        ...row,
        summaryGeneratedAt: row.summaryGeneratedAt?.toISOString() ?? null,
        intelligenceGeneratedAt: row.intelligenceGeneratedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      })),
      documentTypes: rows.documentTypes.map((row) => ({
        ...row,
        requiredFields: Array.isArray(row.requiredFields) ? row.requiredFields : [],
        createdAt: row.createdAt.toISOString(),
      })),
      files: fileRows.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
        contentBase64: originals.get(row.storageKey)!,
      })),
      documents: rows.documents.map((row) => ({
        ...row,
        searchablePdfStorageKey:
          row.searchablePdfStorageKey && searchablePdfs.has(row.searchablePdfStorageKey)
            ? row.searchablePdfStorageKey
            : null,
        metadata: this.normalizeExportedDocumentMetadata(row.metadata, row.parseProvider),
        amount: row.amount === null ? null : Number(row.amount),
        confidence: row.confidence === null ? null : Number(row.confidence),
        issueDate: row.issueDate ? row.issueDate.toISOString().slice(0, 10) : null,
        dueDate: row.dueDate ? row.dueDate.toISOString().slice(0, 10) : null,
        taskCompletedAt: row.taskCompletedAt?.toISOString() ?? null,
        expiryDate: row.expiryDate ? row.expiryDate.toISOString().slice(0, 10) : null,
        holderName: row.holderName,
        issuingAuthority: row.issuingAuthority,
        reviewedAt: row.reviewedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        processedAt: row.processedAt?.toISOString() ?? null,
        updatedAt: row.updatedAt.toISOString(),
      })),
      documentTagLinks: rows.documentTagLinks.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
      })),
      documentPages: rows.documentPages,
      documentTextBlocks: rows.documentTextBlocks.map((row) => ({
        ...row,
        pageNumber: row.pageNumber,
      })),
      documentChunks: rows.documentChunks.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
      })),
      documentChunkEmbeddings: rows.documentChunkEmbeddings.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
      processingJobs: rows.processingJobs.map((row) => ({
        ...row,
        startedAt: row.startedAt?.toISOString() ?? null,
        finishedAt: row.finishedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
      auditEvents: rows.auditEvents.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
      })),
      derivedObjects,
    });
  }

  async importSnapshot(
    snapshotInput: unknown,
    principal: AuthenticatedPrincipal,
    mode: "replace" | "merge",
  ): Promise<ArchiveImportResult> {
    const { snapshot, warnings: contentWarnings } = this.withoutMissingObjects(
      this.parseSnapshot(snapshotInput),
    );
    this.assertSnapshotConsistency(snapshot);
    const uploads = this.buildSnapshotUploadPlans(snapshot);

    const warnings = await this.databaseService.db
      .transaction(async (tx) => {
        await lockArchiveForImport(tx);
        const replaced: ReplacedObject[] = [];
        try {
          await this.storeSnapshotObjects(uploads, replaced);
          return await this.importRows(tx, snapshot, principal, mode);
        } catch (error) {
          await this.restoreReplacedObjects(replaced);
          throw error;
        }
      })
      .catch((error: { code?: string; table?: string; detail?: string }) => {
        if (mode === "merge" && error.code === UNIQUE_VIOLATION) {
          throw new ConflictException(
            "Nothing was imported. This archive already contains an entry of the snapshot under " +
              `a different id: ${error.table}, ${error.detail} A merge only works with a snapshot ` +
              "of the same archive. To move an archive, replace the content of a new instance.",
          );
        }
        throw error;
      });

    await this.databaseService.db.insert(auditEvents).values({
      actorUserId: principal.userId,
      eventType: "archive.import_completed",
      payload: {
        version: snapshot.version,
        mode,
        documentCount: snapshot.documents.length,
        fileCount: snapshot.files.length,
      },
    });

    return {
      imported: true,
      mode,
      documentCount: snapshot.documents.length,
      fileCount: snapshot.files.length,
      warnings: [...contentWarnings, ...warnings],
    };
  }

  private async importRows(
    tx: DatabaseTransaction,
    snapshot: ImportableArchiveSnapshot,
    principal: AuthenticatedPrincipal,
    mode: "replace" | "merge",
  ): Promise<string[]> {
    await this.lockArchiveTables(tx, mode);
    const localAssignments =
      mode === "replace"
        ? await this.clearArchive(tx, snapshot)
        : new Map<string, CategoryAssignment>();

    const categoryIds = await this.importCategories(tx, snapshot, mode);
    await this.upsertReferenceData(tx, snapshot, categoryIds, localAssignments);
    await this.upsertFiles(tx, snapshot);
    await this.upsertDocuments(tx, snapshot, principal.userId);

    if (mode === "merge") {
      const snapshotDocumentIds = snapshot.documents.map((document) => document.id);
      if (snapshotDocumentIds.length > 0) {
        await tx
          .delete(documentTagLinks)
          .where(inArray(documentTagLinks.documentId, snapshotDocumentIds));
        await tx
          .delete(documentPages)
          .where(inArray(documentPages.documentId, snapshotDocumentIds));
        await tx
          .delete(documentTextBlocks)
          .where(inArray(documentTextBlocks.documentId, snapshotDocumentIds));
        await tx
          .delete(documentChunks)
          .where(inArray(documentChunks.documentId, snapshotDocumentIds));
        await tx
          .delete(documentChunkEmbeddings)
          .where(inArray(documentChunkEmbeddings.documentId, snapshotDocumentIds));
      }
    }

    await this.insertDocumentScopedRows(tx, snapshot);
    await this.upsertEmbeddings(tx, snapshot);
    await this.upsertProcessingJobs(tx, snapshot);
    await this.upsertAuditEvents(tx, snapshot, principal.userId);

    const warnings: string[] = [];
    if (snapshot.version === 1) {
      warnings.push(
        "This snapshot uses format version 1, which does not contain categories, " +
          "correspondent aliases, or document Q&A history.",
      );
    } else {
      await this.upsertCorrespondentAliases(tx, snapshot.correspondentAliases);
      await this.insertDocumentQaHistory(tx, snapshot.documentQaHistory, principal.userId);
    }
    if (mode === "replace") {
      warnings.push(...(await this.restoreRetainedRows(tx, snapshot)));
    }
    warnings.push(...(await this.describeLostCategories(tx, snapshot, categoryIds)));
    return warnings;
  }

  /** One consistent view of all tables; the transaction ends before any download. */
  private async readArchiveRows() {
    return this.databaseService.db.transaction(
      async (tx) => ({
        tags: await tx.select().from(tags),
        correspondents: await tx.select().from(correspondents),
        documentTypes: await tx.select().from(documentTypes),
        files: await tx.select().from(documentFiles),
        documents: await tx.select().from(documents),
        documentTagLinks: await tx.select().from(documentTagLinks),
        documentPages: await tx.select().from(documentPages),
        documentTextBlocks: await tx.select().from(documentTextBlocks),
        documentChunks: await tx.select().from(documentChunks),
        documentChunkEmbeddings: await tx
          .select({
            documentId: documentChunkEmbeddings.documentId,
            chunkIndex: documentChunkEmbeddings.chunkIndex,
            provider: documentChunkEmbeddings.provider,
            model: documentChunkEmbeddings.model,
            dimensions: documentChunkEmbeddings.dimensions,
            embeddingLiteral: sql<string>`${documentChunkEmbeddings.embedding}::text`,
            contentHash: documentChunkEmbeddings.contentHash,
            createdAt: documentChunkEmbeddings.createdAt,
            updatedAt: documentChunkEmbeddings.updatedAt,
          })
          .from(documentChunkEmbeddings),
        processingJobs: await tx.select().from(processingJobs),
        auditEvents: await tx.select().from(auditEvents),
        categories: await tx.select().from(categories),
        correspondentAliases: await tx.select().from(correspondentAliases),
        documentQaHistory: await tx.select().from(documentQaHistory),
      }),
      { isolationLevel: "repeatable read", accessMode: "read only" },
    );
  }

  /** Reads again while the only originals missing are those of documents deleted since. */
  private async readArchiveWithOriginals() {
    const originals = new Map<string, string>();
    for (;;) {
      const rows = await this.readArchiveRows();
      const usedFileIds = new Set(rows.documents.map((document) => document.fileId));
      // A record no document uses is what a failed upload left behind.
      const fileRows = rows.files.filter((file) => usedFileIds.has(file.id));

      const downloads = await this.downloadObjects(
        fileRows.filter((file) => !originals.has(file.storageKey)),
      );
      downloads.forEach((content, key) => originals.set(key, content));

      const missingFileIds = new Set(
        fileRows.filter((file) => !originals.has(file.storageKey)).map((file) => file.id),
      );
      if (missingFileIds.size === 0) {
        return { rows, fileRows, originals };
      }
      await this.assertDocumentsDeleted(
        rows.documents.filter((document) => missingFileIds.has(document.fileId)),
      );
    }
  }

  /** Base64 contents by storage key, without objects that are missing or damaged. */
  private async downloadObjects(
    objects: Array<{ storageKey: string; checksum?: string }>,
  ): Promise<Map<string, string>> {
    const contents = new Map<string, string>();
    for (const batch of inBatches(objects, DOWNLOAD_BATCH_SIZE)) {
      await Promise.all(
        batch.map(async ({ storageKey, checksum }) => {
          const buffer = await this.storageService.downloadToBuffer(storageKey);
          if (buffer && (!checksum || sha256(buffer) === checksum)) {
            contents.set(storageKey, buffer.toString("base64"));
          }
        }),
      );
    }
    return contents;
  }

  /** A snapshot without these bytes could not be imported again. */
  private async assertDocumentsDeleted(
    withoutOriginal: Array<{ id: string; title: string }>,
  ): Promise<void> {
    const existing = await this.databaseService.db.select({ id: documents.id }).from(documents);
    const existingIds = new Set(existing.map((document) => document.id));
    const affected = withoutOriginal.filter((document) => existingIds.has(document.id));
    if (affected.length === 0) {
      return;
    }

    const named = affected.slice(0, 10).map((document) => `"${document.title}" (${document.id})`);
    const more = affected.length > named.length ? ` and ${affected.length - named.length} more` : "";
    throw new ConflictException(
      "The archive was not exported, because the original file is missing or damaged in object " +
        `storage for: ${named.join(", ")}${more}. Uploading the same file again restores a ` +
        "missing one. If it is damaged, delete the document. Then export again.",
    );
  }

  private normalizeExportedDocumentMetadata(
    metadata: unknown,
    parseProvider: string | null,
  ): Record<string, unknown> {
    const normalized =
      metadata && typeof metadata === "object" && !Array.isArray(metadata)
        ? { ...(metadata as Record<string, unknown>) }
        : {};

    const parse =
      normalized.parse && typeof normalized.parse === "object" && !Array.isArray(normalized.parse)
        ? { ...(normalized.parse as Record<string, unknown>) }
        : null;
    const chunking =
      normalized.chunking &&
      typeof normalized.chunking === "object" &&
      !Array.isArray(normalized.chunking)
        ? { ...(normalized.chunking as Record<string, unknown>) }
        : null;

    const parseStrategy =
      typeof parse?.strategy === "string"
        ? parse.strategy
        : typeof normalized.parseStrategy === "string"
          ? normalized.parseStrategy
          : typeof normalized.normalizationStrategy === "string"
            ? normalized.normalizationStrategy
            : "unknown";

    const metadataParseProvider =
      typeof parse?.provider === "string"
        ? parse.provider
        : typeof normalized.parseProvider === "string"
          ? normalized.parseProvider
          : typeof parseProvider === "string"
            ? parseProvider
            : "local-ocr";

    if (parse || normalized.parseProvider || normalized.parseStrategy) {
      normalized.parse = {
        ...(parse ?? {}),
        provider: metadataParseProvider,
        strategy: parseStrategy,
      };
    }

    const chunkCount =
      typeof chunking?.chunkCount === "number"
        ? chunking.chunkCount
        : typeof normalized.chunkCount === "number"
          ? normalized.chunkCount
          : 0;

    if (chunking || typeof normalized.chunkCount === "number") {
      normalized.chunking = {
        ...(chunking ?? {}),
        strategy:
          typeof chunking?.strategy === "string" ? chunking.strategy : "normalized-parse-v1",
        chunkCount,
      };
    }

    return normalized;
  }

  /**
   * Watch-folder status without side effects.
   *
   * The only way to read this used to be a dry-run scan, which walks the
   * folder recursively and writes an `archive.watch_folder_scanned` audit
   * entry — so merely opening the import page polluted the history and then
   * reported its own dry run as the last scan (#91). This reads the recorded
   * history instead and touches nothing.
   */
  async getWatchFolderStatus(): Promise<WatchFolderStatusResponse> {
    const configuredPath = this.configService.get("WATCH_FOLDER_PATH") ?? null;
    const history = await this.listWatchFolderScanHistory();

    return {
      configured: Boolean(configuredPath),
      configuredPath,
      lastScan: history[0] ?? null,
      // What the folder actually brought in, ignoring dry runs.
      lastImport: history.find((entry) => !entry.dryRun) ?? null,
      history,
    };
  }

  async scanWatchFolder(
    principal: AuthenticatedPrincipal,
    request: WatchFolderScanRequest,
  ): Promise<WatchFolderScanResponse> {
    const configuredPath = this.configService.get("WATCH_FOLDER_PATH");
    if (!configuredPath) {
      throw new ConflictException("WATCH_FOLDER_PATH is not configured");
    }

    const filePaths = await this.listFilesRecursive(configuredPath);
    const items: WatchFolderScanItem[] = [];

    for (const filePath of filePaths) {
      const relativePath = relative(configuredPath, filePath);
      let mimeType: string | null = null;

      try {
        const detectedMimeType = lookupMimeType(filePath);
        mimeType = typeof detectedMimeType === "string" ? detectedMimeType : null;

        if (!mimeType) {
          items.push(
            await this.finalizeWatchFolderItem({
              configuredPath,
              sourcePath: filePath,
              relativePath,
              dryRun: request.dryRun,
              action: request.dryRun ? "planned" : "unsupported",
              reason: request.dryRun ? "would_fail_unsupported" : "unsupported_file_type",
              destinationDirectory: "failed",
              mimeType: null,
              failureCode: "mime_type_missing",
              detail: "Could not determine a MIME type from the file extension.",
            }),
          );
          continue;
        }

        if (!this.isSupportedWatchFolderMimeType(mimeType)) {
          items.push(
            await this.finalizeWatchFolderItem({
              configuredPath,
              sourcePath: filePath,
              relativePath,
              dryRun: request.dryRun,
              action: request.dryRun ? "planned" : "unsupported",
              reason: request.dryRun ? "would_fail_unsupported" : "unsupported_file_type",
              destinationDirectory: "failed",
              mimeType,
              failureCode: "mime_type_not_allowed",
              detail: `Unsupported watch-folder MIME type: ${mimeType}`,
            }),
          );
          continue;
        }

        const buffer = await readFile(filePath);
        const checksum = createHash("sha256").update(buffer).digest("hex");

        if (await this.documentsService.isArchived(checksum)) {
          items.push(
            await this.finalizeWatchFolderItem({
              configuredPath,
              sourcePath: filePath,
              relativePath,
              dryRun: request.dryRun,
              action: request.dryRun ? "planned" : "duplicate",
              reason: request.dryRun ? "would_skip_duplicate" : "duplicate_checksum",
              destinationDirectory: "processed",
              mimeType,
              failureCode: null,
              detail: null,
            }),
          );
          continue;
        }

        if (request.dryRun) {
          items.push({
            path: filePath,
            action: "planned",
            destinationPath: null,
            documentId: null,
            reason: "would_import",
            mimeType,
            failureCode: null,
            detail: null,
          });
          continue;
        }

        const imported = await this.documentsService.uploadDocument({
          principal,
          buffer,
          filename: basename(filePath),
          mimeType,
          metadata: {
            title: basename(filePath),
            source: "watch-folder",
          },
        });

        const finalized = await this.finalizeWatchFolderItem({
          configuredPath,
          sourcePath: filePath,
          relativePath,
          dryRun: false,
          action: "imported",
          reason: "imported",
          destinationDirectory: "processed",
          documentId: imported.id,
          mimeType,
          failureCode: null,
          detail: null,
        });
        items.push(finalized);
      } catch (error) {
        if (error instanceof ArchiveImportRunningException) {
          items.push({
            path: filePath,
            action: "failed",
            destinationPath: null,
            documentId: null,
            reason: "will_be_retried",
            mimeType,
            failureCode: "archive_import_running",
            detail:
              "An archive import is running. The file stays in the watch folder for the next scan.",
          });
          continue;
        }

        items.push(
          await this.finalizeWatchFolderItem({
            configuredPath,
            sourcePath: filePath,
            relativePath,
            dryRun: request.dryRun,
            action: request.dryRun ? "planned" : "failed",
            reason: request.dryRun ? "would_fail_upload" : "upload_failed",
            destinationDirectory: "failed",
            mimeType,
            failureCode: "upload_failed",
            detail: error instanceof Error ? error.message : "Unknown upload failure",
          }).catch(() => ({
            path: filePath,
            action: request.dryRun ? "planned" : "failed",
            destinationPath: null,
            documentId: null,
            reason: request.dryRun ? "would_fail_upload" : "upload_failed",
            mimeType,
            failureCode: "upload_failed",
            detail: error instanceof Error ? error.message : "Unknown upload failure",
          })),
        );
      }
    }

    const summary = this.buildWatchFolderSummary(items);

    await this.databaseService.db.insert(auditEvents).values({
      actorUserId: principal.userId,
      eventType: "archive.watch_folder_scanned",
      payload: {
        configuredPath,
        dryRun: request.dryRun,
        totalCount: summary.total,
        importedCount: summary.imported,
        duplicateCount: summary.duplicate,
        unsupportedCount: summary.unsupported,
        failedCount: summary.failed,
        plannedCount: summary.planned,
      },
    });

    const history = await this.listWatchFolderScanHistory();

    return {
      configuredPath,
      dryRun: request.dryRun,
      summary,
      items,
      history,
    };
  }

  private parseSnapshot(snapshotInput: unknown): ImportableArchiveSnapshot {
    try {
      return ImportableArchiveSnapshotSchema.parse(snapshotInput);
    } catch (error) {
      if (error instanceof z.ZodError) {
        throw new BadRequestException({
          message: "Invalid archive snapshot",
          issues: error.issues,
        });
      }

      throw error;
    }
  }

  /**
   * Older releases exported an unreadable object as null instead of failing.
   * Only an original that a document needs makes such a file unusable.
   */
  private withoutMissingObjects(snapshot: ImportableArchiveSnapshot): {
    snapshot: ImportableArchiveSnapshot;
    warnings: string[];
  } {
    const usedFileIds = new Set(snapshot.documents.map((document) => document.fileId));
    const missingPdfs = new Set(
      snapshot.derivedObjects
        .filter((object) => object.contentBase64 === null)
        .map((object) => object.storageKey),
    );
    const withoutPdf = snapshot.documents.filter((document) =>
      missingPdfs.has(document.searchablePdfStorageKey ?? ""),
    );

    return {
      snapshot: {
        ...snapshot,
        files: snapshot.files.filter(
          (file) => file.contentBase64 !== null || usedFileIds.has(file.id),
        ),
        derivedObjects: snapshot.derivedObjects.filter(
          (object) => object.contentBase64 !== null,
        ),
        documents: snapshot.documents.map((document) =>
          missingPdfs.has(document.searchablePdfStorageKey ?? "")
            ? { ...document, searchablePdfStorageKey: null }
            : document,
        ),
      },
      warnings:
        withoutPdf.length > 0
          ? [
              `${withoutPdf.length} document(s) were imported without their searchable PDF, ` +
                "because the snapshot does not contain it. Reprocess them to create it again.",
            ]
          : [],
    };
  }

  private assertSnapshotConsistency(snapshot: ImportableArchiveSnapshot): void {
    const fileIds = new Set(snapshot.files.map((file) => file.id));
    const tagIds = new Set(snapshot.tags.map((tag) => tag.id));
    const correspondentIds = new Set(snapshot.correspondents.map((item) => item.id));
    const documentTypeIds = new Set(snapshot.documentTypes.map((item) => item.id));
    const documentIds = new Set(snapshot.documents.map((document) => document.id));
    const chunkKeys = new Set(
      snapshot.documentChunks.map((chunk) => `${chunk.documentId}:${chunk.chunkIndex}`),
    );
    const derivedKeys = new Set(snapshot.derivedObjects.map((item) => item.storageKey));

    for (const file of snapshot.files) {
      if (file.contentBase64 === null) {
        throw new BadRequestException(`Snapshot file payload missing for ${file.storageKey}`);
      }
    }

    if (snapshot.version === 2) {
      const categoryIds = new Set(snapshot.categories.map((category) => category.id));
      for (const correspondent of snapshot.correspondents) {
        if (correspondent.categoryId && !categoryIds.has(correspondent.categoryId)) {
          throw new BadRequestException(
            `Correspondent ${correspondent.id} references missing category ${correspondent.categoryId}`,
          );
        }
      }
      for (const alias of snapshot.correspondentAliases) {
        if (!correspondentIds.has(alias.correspondentId)) {
          throw new BadRequestException(
            `Correspondent alias ${alias.id} references missing correspondent ${alias.correspondentId}`,
          );
        }
      }
      for (const entry of snapshot.documentQaHistory) {
        if (!documentIds.has(entry.documentId)) {
          throw new BadRequestException(
            `Q&A entry ${entry.id} references missing document ${entry.documentId}`,
          );
        }
      }
    }

    for (const document of snapshot.documents) {
      if (!fileIds.has(document.fileId)) {
        throw new BadRequestException(
          `Document ${document.id} references missing file ${document.fileId}`,
        );
      }
      if (document.correspondentId && !correspondentIds.has(document.correspondentId)) {
        throw new BadRequestException(
          `Document ${document.id} references missing correspondent ${document.correspondentId}`,
        );
      }
      if (document.documentTypeId && !documentTypeIds.has(document.documentTypeId)) {
        throw new BadRequestException(
          `Document ${document.id} references missing document type ${document.documentTypeId}`,
        );
      }
      if (
        document.searchablePdfStorageKey &&
        !derivedKeys.has(document.searchablePdfStorageKey)
      ) {
        throw new BadRequestException(
          `Document ${document.id} references missing derived object ${document.searchablePdfStorageKey}`,
        );
      }
    }

    for (const row of snapshot.documentTagLinks) {
      if (!documentIds.has(row.documentId) || !tagIds.has(row.tagId)) {
        throw new BadRequestException(
          `Invalid document_tag_link reference ${row.documentId} -> ${row.tagId}`,
        );
      }
    }

    for (const row of snapshot.documentPages) {
      if (!documentIds.has(row.documentId)) {
        throw new BadRequestException(
          `Document page ${row.id} references missing document ${row.documentId}`,
        );
      }
    }

    for (const row of snapshot.documentTextBlocks) {
      if (!documentIds.has(row.documentId)) {
        throw new BadRequestException(
          `Document text block ${row.id} references missing document ${row.documentId}`,
        );
      }
    }

    for (const row of snapshot.documentChunks) {
      if (!documentIds.has(row.documentId)) {
        throw new BadRequestException(
          `Document chunk ${row.id} references missing document ${row.documentId}`,
        );
      }
    }

    for (const embedding of snapshot.documentChunkEmbeddings) {
      if (!documentIds.has(embedding.documentId)) {
        throw new BadRequestException(
          `Embedding references missing document ${embedding.documentId}`,
        );
      }
      if (!chunkKeys.has(`${embedding.documentId}:${embedding.chunkIndex}`)) {
        throw new BadRequestException(
          `Embedding references missing chunk ${embedding.documentId}:${embedding.chunkIndex}`,
        );
      }
    }

    for (const job of snapshot.processingJobs) {
      if (!documentIds.has(job.documentId)) {
        throw new BadRequestException(
          `Processing job ${job.id} references missing document ${job.documentId}`,
        );
      }
    }

    for (const event of snapshot.auditEvents) {
      if (event.documentId && !documentIds.has(event.documentId)) {
        throw new BadRequestException(
          `Audit event ${event.id} references missing document ${event.documentId}`,
        );
      }
    }
  }

  /**
   * Empties the archive tables for a replace import. Rows the snapshot does not
   * contain are set aside for `restoreRetainedRows`. Returns the category
   * assignments that were in place, by correspondent.
   */
  private async clearArchive(
    tx: DatabaseTransaction,
    snapshot: ImportableArchiveSnapshot,
  ): Promise<Map<string, CategoryAssignment>> {
    const assignments = await tx
      .select({
        id: correspondents.id,
        categoryId: correspondents.categoryId,
        categorySource: correspondents.categorySource,
      })
      .from(correspondents);
    for (const { table } of this.retainedTables(snapshot)) {
      await tx.execute(
        sql`CREATE TEMP TABLE ${sql.identifier(`retained_${table}`)} ON COMMIT DROP AS
            SELECT * FROM ${sql.identifier(table)}`,
      );
    }
    await tx.execute(sql`TRUNCATE TABLE ${ARCHIVE_TABLES}`);
    return new Map(assignments.map(({ id, ...assignment }) => [id, assignment]));
  }

  /**
   * Takes all table locks or none. The worker and other requests lock the same
   * tables in different orders, so holding some while waiting for the rest
   * would deadlock. Rolling back to the savepoint releases a partial set.
   * Everything stays readable during a merge; TRUNCATE needs the tables alone.
   */
  private async lockArchiveTables(
    tx: DatabaseTransaction,
    mode: "replace" | "merge",
  ): Promise<void> {
    const lockMode = sql.raw(mode === "replace" ? "ACCESS EXCLUSIVE" : "EXCLUSIVE");
    for (let attempt = 1; ; attempt += 1) {
      try {
        await tx.transaction((savepoint) =>
          savepoint.execute(
            sql`LOCK TABLE ${ARCHIVE_TABLES}, categories IN ${lockMode} MODE NOWAIT`,
          ),
        );
        return;
      } catch (error) {
        if ((error as { code?: string }).code !== LOCK_NOT_AVAILABLE) {
          throw error;
        }
        if (attempt === TABLE_LOCK_ATTEMPTS) {
          throw new ServiceUnavailableException(
            "The archive is busy, for example with processing documents. Nothing was imported. Try again.",
          );
        }
        await setTimeout(TABLE_LOCK_RETRY_MS);
      }
    }
  }

  /**
   * Reminder state is never part of a snapshot: it records what this instance
   * already delivered. A version 1 snapshot also lacks aliases and Q&A history.
   */
  private retainedTables(snapshot: ImportableArchiveSnapshot) {
    const notifications = {
      table: "notifications",
      owner: "documents",
      ownerColumn: "document_id",
      label: null,
    };
    return snapshot.version === 1
      ? [
          notifications,
          {
            table: "document_qa_history",
            owner: "documents",
            ownerColumn: "document_id",
            label: "Document Q&A history",
          },
          {
            table: "correspondent_aliases",
            owner: "correspondents",
            ownerColumn: "correspondent_id",
            label: "Correspondent aliases",
          },
        ]
      : [notifications];
  }

  /** Puts the set-aside rows back where the document or correspondent still exists. */
  private async restoreRetainedRows(
    tx: DatabaseTransaction,
    snapshot: ImportableArchiveSnapshot,
  ): Promise<string[]> {
    const warnings: string[] = [];
    for (const { table, owner, ownerColumn, label } of this.retainedTables(snapshot)) {
      const retained = sql.identifier(`retained_${table}`);
      const { rowCount } = await tx.execute(
        sql`INSERT INTO ${sql.identifier(table)}
            SELECT retained.* FROM ${retained} retained
            INNER JOIN ${sql.identifier(owner)} owner
              ON owner.id = retained.${sql.identifier(ownerColumn)}`,
      );
      const { rows } = await tx.execute<{ total: number }>(
        sql`SELECT count(*)::int AS total FROM ${retained}`,
      );
      const total = rows[0]!.total;
      const kept = rowCount ?? 0;
      if (label && total > 0) {
        warnings.push(
          `${label}: kept ${kept} local entries whose ${owner} are in the snapshot, ` +
            `removed ${total - kept} together with their ${owner}.`,
        );
      }
    }
    return warnings;
  }

  /**
   * Returns the local id for every category id the snapshot uses.
   *
   * Ids are random per instance, so categories match by slug, which stays
   * stable when a category is renamed. Builtins therefore map onto the local
   * builtins. A replace import removes custom categories the snapshot does not
   * list; builtins always stay.
   */
  private async importCategories(
    tx: DatabaseTransaction,
    snapshot: ImportableArchiveSnapshot,
    mode: "replace" | "merge",
  ): Promise<Map<string, string>> {
    if (snapshot.version === 1) {
      const local = await tx.select({ id: categories.id }).from(categories);
      return new Map(local.map(({ id }) => [id, id]));
    }

    const slugs = snapshot.categories.map((row) => row.slug);
    if (mode === "replace") {
      await tx
        .delete(categories)
        .where(and(eq(categories.builtin, false), notInArray(categories.slug, slugs)));
    }
    if (snapshot.categories.length === 0) {
      return new Map();
    }

    const stored = await tx
      .insert(categories)
      .values(
        snapshot.categories.map((row) => ({
          ...row,
          createdAt: this.parseTimestamp(row.createdAt),
        })),
      )
      .onConflictDoUpdate({
        target: categories.slug,
        set: { name: sql`excluded.name` },
      })
      .returning({ id: categories.id, slug: categories.slug });
    const idBySlug = new Map(stored.map((row) => [row.slug, row.id]));
    return new Map(snapshot.categories.map((row) => [row.id, idBySlug.get(row.slug)!]));
  }

  private async describeLostCategories(
    tx: DatabaseTransaction,
    snapshot: ImportableArchiveSnapshot,
    categoryIds: Map<string, string>,
  ): Promise<string[]> {
    const unresolved = snapshot.correspondents
      .filter((row) => row.categoryId && !categoryIds.has(row.categoryId))
      .map((row) => row.id);
    if (unresolved.length === 0) {
      return [];
    }

    const uncategorized = await tx
      .select({ id: correspondents.id })
      .from(correspondents)
      .where(and(inArray(correspondents.id, unresolved), isNull(correspondents.categoryId)));
    return uncategorized.length > 0
      ? [
          `${uncategorized.length} correspondent(s) were imported without a category, because ` +
            "the snapshot refers to categories that neither it nor this instance contains.",
        ]
      : [];
  }

  private async upsertCorrespondentAliases(
    tx: DatabaseTransaction,
    aliases: ArchiveSnapshot["correspondentAliases"],
  ): Promise<void> {
    for (const rows of inBatches(aliases)) {
      await tx
        .insert(correspondentAliases)
        .values(
          rows.map((row) => ({
            ...row,
            confidence: row.confidence === null ? null : row.confidence.toFixed(2),
            createdAt: this.parseTimestamp(row.createdAt),
            updatedAt: this.parseTimestamp(row.updatedAt),
          })),
        )
        .onConflictDoUpdate({
          target: correspondentAliases.normalizedAlias,
          set: {
            correspondentId: sql`excluded.correspondent_id`,
            alias: sql`excluded.alias`,
            source: sql`excluded.source`,
            confidence: sql`excluded.confidence`,
            updatedAt: sql`excluded.updated_at`,
          },
        });
    }
  }

  /** Entries never change once written, so one that already exists stays as it is. */
  private async insertDocumentQaHistory(
    tx: DatabaseTransaction,
    entries: ArchiveSnapshot["documentQaHistory"],
    userId: string,
  ): Promise<void> {
    for (const rows of inBatches(entries)) {
      await tx
        .insert(documentQaHistory)
        .values(
          rows.map((row) => ({
            ...row,
            userId,
            citations: row.citations as (typeof documentQaHistory.$inferInsert)["citations"],
            createdAt: this.parseTimestamp(row.createdAt),
          })),
        )
        .onConflictDoNothing({ target: documentQaHistory.id });
    }
  }

  /** Wrong bytes must not get in: a stored original is never written again. */
  private buildSnapshotUploadPlans(snapshot: ImportableArchiveSnapshot): SnapshotUploadPlan[] {
    return [
      ...snapshot.files.map((file) => {
        const buffer = Buffer.from(file.contentBase64!, "base64");
        if (sha256(buffer) !== file.checksum) {
          throw new BadRequestException(
            `Snapshot file payload does not match its checksum for ${file.storageKey}`,
          );
        }
        return {
          key: file.storageKey,
          buffer,
          contentType: file.mimeType,
          contentAddressed: file.storageKey === contentKey(file.checksum),
        };
      }),
      ...snapshot.derivedObjects.map((object) => ({
        key: object.storageKey,
        buffer: Buffer.from(object.contentBase64!, "base64"),
        contentType: "application/pdf",
        contentAddressed: false,
      })),
    ];
  }

  /**
   * Stores the objects of a snapshot and records in `replaced` what a failed
   * import has to undo. Content-addressed objects are only ever added: they may
   * already belong to a document here, and one too many does no harm.
   */
  private async storeSnapshotObjects(
    uploads: SnapshotUploadPlan[],
    replaced: ReplacedObject[],
  ): Promise<void> {
    for (const { key, buffer, contentType, contentAddressed } of uploads) {
      if (contentAddressed) {
        if (!(await this.storageService.objectExists(key))) {
          await this.storageService.uploadBuffer(key, buffer, contentType);
        }
        continue;
      }

      const previousBuffer = await this.storageService.downloadToBuffer(key);
      if (!previousBuffer?.equals(buffer)) {
        replaced.push({ key, contentType, previousBuffer });
        await this.storageService.uploadBuffer(key, buffer, contentType);
      }
    }
  }

  private async restoreReplacedObjects(replaced: ReplacedObject[]): Promise<void> {
    for (const { key, contentType, previousBuffer } of [...replaced].reverse()) {
      if (previousBuffer) {
        await this.storageService
          .uploadBuffer(key, previousBuffer, contentType)
          .catch(() => undefined);
      } else {
        await this.storageService.deleteObject(key).catch(() => undefined);
      }
    }
  }

  private async upsertReferenceData(
    tx: DatabaseTransaction,
    snapshot: ImportableArchiveSnapshot,
    categoryIds: Map<string, string>,
    localAssignments: Map<string, CategoryAssignment>,
  ) {
    for (const rows of inBatches(snapshot.tags)) {
      await tx
        .insert(tags)
        .values(
          rows.map((row) => ({
            ...row,
            createdAt: this.parseTimestamp(row.createdAt),
          })),
        )
        .onConflictDoUpdate({
          target: tags.id,
          set: {
            name: sql`excluded.name`,
            slug: sql`excluded.slug`,
            createdAt: sql`excluded.created_at`,
          },
        });
    }

    for (const rows of inBatches(snapshot.correspondents)) {
      await tx
        .insert(correspondents)
        .values(
          rows.map((row) => {
            // Releases before categories did not write the field at all.
            const { categoryId = null, categorySource = null } =
              row.categoryId === undefined
                ? (localAssignments.get(row.id) ?? {})
                : {
                    categoryId: categoryIds.get(row.categoryId ?? ""),
                    categorySource: row.categorySource,
                  };
            return {
              ...row,
              categoryId,
              // A source without a category would block automatic assignment.
              categorySource: categoryId ? categorySource : null,
              summaryGeneratedAt: row.summaryGeneratedAt
                ? this.parseTimestamp(row.summaryGeneratedAt)
                : null,
              intelligenceGeneratedAt: row.intelligenceGeneratedAt
                ? this.parseTimestamp(row.intelligenceGeneratedAt)
                : null,
              createdAt: this.parseTimestamp(row.createdAt),
            };
          }),
        )
        .onConflictDoUpdate({
          target: correspondents.id,
          set: {
            name: sql`excluded.name`,
            slug: sql`excluded.slug`,
            normalizedName: sql`excluded.normalized_name`,
            summary: sql`excluded.summary`,
            intelligence: sql`excluded.intelligence`,
            summaryGeneratedAt: sql`excluded.summary_generated_at`,
            intelligenceGeneratedAt: sql`excluded.intelligence_generated_at`,
            // Version 1 does not say what its category ids mean, so it must not
            // overwrite the assignment of a correspondent that is already here.
            ...(snapshot.version === 1
              ? {}
              : {
                  categoryId: sql`excluded.category_id`,
                  categorySource: sql`excluded.category_source`,
                }),
            createdAt: sql`excluded.created_at`,
          },
        });
    }

    for (const rows of inBatches(snapshot.documentTypes)) {
      await tx
        .insert(documentTypes)
        .values(
          rows.map((row) => ({
            ...row,
            requiredFields: row.requiredFields ?? [],
            createdAt: this.parseTimestamp(row.createdAt),
          })),
        )
        .onConflictDoUpdate({
          target: documentTypes.id,
          set: {
            name: sql`excluded.name`,
            slug: sql`excluded.slug`,
            description: sql`excluded.description`,
            requiredFields: sql`excluded.required_fields`,
            createdAt: sql`excluded.created_at`,
          },
        });
    }
  }

  private async upsertFiles(
    tx: DatabaseTransaction,
    snapshot: ImportableArchiveSnapshot,
  ) {
    for (const rows of inBatches(snapshot.files)) {
      await tx
        .insert(documentFiles)
        .values(
          rows.map((row) => ({
            id: row.id,
            checksum: row.checksum,
            storageKey: row.storageKey,
            originalFilename: row.originalFilename,
            mimeType: row.mimeType,
            sizeBytes: row.sizeBytes,
            createdAt: this.parseTimestamp(row.createdAt),
          })),
        )
        .onConflictDoUpdate({
          target: documentFiles.id,
          set: {
            checksum: sql`excluded.checksum`,
            storageKey: sql`excluded.storage_key`,
            originalFilename: sql`excluded.original_filename`,
            mimeType: sql`excluded.mime_type`,
            sizeBytes: sql`excluded.size_bytes`,
            createdAt: sql`excluded.created_at`,
          },
        });
    }
  }

  private async upsertDocuments(
    tx: DatabaseTransaction,
    snapshot: ImportableArchiveSnapshot,
    ownerUserId: string,
  ) {
    for (const rows of inBatches(snapshot.documents)) {
      await tx
        .insert(documents)
        .values(
          rows.map((row) => ({
            ...row,
            ownerUserId,
            amount: row.amount === null ? null : row.amount.toFixed(2),
            confidence: row.confidence === null ? null : row.confidence.toFixed(2),
            issueDate: this.parseDateOnly(row.issueDate),
            dueDate: this.parseDateOnly(row.dueDate),
            taskCompletedAt: row.taskCompletedAt ? this.parseTimestamp(row.taskCompletedAt) : null,
            expiryDate: this.parseDateOnly(row.expiryDate),
            holderName: row.holderName,
            issuingAuthority: row.issuingAuthority,
            reviewedAt: row.reviewedAt ? this.parseTimestamp(row.reviewedAt) : null,
            createdAt: this.parseTimestamp(row.createdAt),
            processedAt: row.processedAt ? this.parseTimestamp(row.processedAt) : null,
            updatedAt: this.parseTimestamp(row.updatedAt),
          })),
        )
        .onConflictDoUpdate({
          target: documents.id,
          set: {
            ownerUserId,
            fileId: sql`excluded.file_id`,
            title: sql`excluded.title`,
            source: sql`excluded.source`,
            status: sql`excluded.status`,
            mimeType: sql`excluded.mime_type`,
            language: sql`excluded.language`,
            fullText: sql`excluded.full_text`,
            pageCount: sql`excluded.page_count`,
            issueDate: sql`excluded.issue_date`,
            dueDate: sql`excluded.due_date`,
            taskCompletedAt: sql`excluded.task_completed_at`,
            expiryDate: sql`excluded.expiry_date`,
            amount: sql`excluded.amount`,
            currency: sql`excluded.currency`,
            referenceNumber: sql`excluded.reference_number`,
            holderName: sql`excluded.holder_name`,
            issuingAuthority: sql`excluded.issuing_authority`,
            confidence: sql`excluded.confidence`,
            reviewStatus: sql`excluded.review_status`,
            reviewReasons: sql`excluded.review_reasons`,
            reviewedAt: sql`excluded.reviewed_at`,
            reviewNote: sql`excluded.review_note`,
            searchablePdfStorageKey: sql`excluded.searchable_pdf_storage_key`,
            parseProvider: sql`excluded.parse_provider`,
            chunkCount: sql`excluded.chunk_count`,
            embeddingStatus: sql`excluded.embedding_status`,
            embeddingProvider: sql`excluded.embedding_provider`,
            embeddingModel: sql`excluded.embedding_model`,
            lastProcessingError: sql`excluded.last_processing_error`,
            correspondentId: sql`excluded.correspondent_id`,
            documentTypeId: sql`excluded.document_type_id`,
            metadata: sql`excluded.metadata`,
            createdAt: sql`excluded.created_at`,
            processedAt: sql`excluded.processed_at`,
            updatedAt: sql`excluded.updated_at`,
          },
        });
    }
  }

  private async insertDocumentScopedRows(
    tx: DatabaseTransaction,
    snapshot: ImportableArchiveSnapshot,
  ) {
    for (const rows of inBatches(snapshot.documentTagLinks)) {
      await tx.insert(documentTagLinks).values(
        rows.map((row) => ({
          ...row,
          createdAt: this.parseTimestamp(row.createdAt),
        })),
      );
    }

    for (const rows of inBatches(snapshot.documentPages)) {
      await tx.insert(documentPages).values(rows);
    }

    for (const rows of inBatches(snapshot.documentTextBlocks)) {
      await tx.insert(documentTextBlocks).values(rows);
    }

    for (const rows of inBatches(snapshot.documentChunks)) {
      await tx.insert(documentChunks).values(
        rows.map((row) => ({
          ...row,
          createdAt: this.parseTimestamp(row.createdAt),
        })),
      );
    }
  }

  private async upsertEmbeddings(
    tx: DatabaseTransaction,
    snapshot: ImportableArchiveSnapshot,
  ) {
    for (const embedding of snapshot.documentChunkEmbeddings) {
      await tx.execute(sql`
        INSERT INTO document_chunk_embeddings (
          document_id,
          chunk_index,
          provider,
          model,
          dimensions,
          embedding,
          content_hash,
          created_at,
          updated_at
        )
        VALUES (
          ${embedding.documentId}::uuid,
          ${embedding.chunkIndex},
          ${embedding.provider}::embedding_provider,
          ${embedding.model},
          ${embedding.dimensions},
          ${embedding.embeddingLiteral}::halfvec,
          ${embedding.contentHash},
          ${this.parseTimestamp(embedding.createdAt)}::timestamptz,
          ${this.parseTimestamp(embedding.updatedAt)}::timestamptz
        )
        ON CONFLICT (document_id, chunk_index, provider, model)
        DO UPDATE SET
          dimensions = EXCLUDED.dimensions,
          embedding = EXCLUDED.embedding,
          content_hash = EXCLUDED.content_hash,
          created_at = EXCLUDED.created_at,
          updated_at = EXCLUDED.updated_at
      `);
    }
  }

  private async upsertProcessingJobs(
    tx: DatabaseTransaction,
    snapshot: ImportableArchiveSnapshot,
  ) {
    for (const rows of inBatches(snapshot.processingJobs)) {
      await tx
        .insert(processingJobs)
        .values(
          rows.map((row) => ({
            ...row,
            startedAt: row.startedAt ? this.parseTimestamp(row.startedAt) : null,
            finishedAt: row.finishedAt ? this.parseTimestamp(row.finishedAt) : null,
            createdAt: this.parseTimestamp(row.createdAt),
            updatedAt: this.parseTimestamp(row.updatedAt),
          })),
        )
        .onConflictDoUpdate({
          target: processingJobs.id,
          set: {
            documentId: sql`excluded.document_id`,
            queueName: sql`excluded.queue_name`,
            status: sql`excluded.status`,
            attempts: sql`excluded.attempts`,
            payload: sql`excluded.payload`,
            lastError: sql`excluded.last_error`,
            startedAt: sql`excluded.started_at`,
            finishedAt: sql`excluded.finished_at`,
            createdAt: sql`excluded.created_at`,
            updatedAt: sql`excluded.updated_at`,
          },
        });
    }
  }

  private async upsertAuditEvents(
    tx: DatabaseTransaction,
    snapshot: ImportableArchiveSnapshot,
    actorUserId: string,
  ) {
    for (const rows of inBatches(snapshot.auditEvents)) {
      await tx
        .insert(auditEvents)
        .values(
          rows.map((row) => ({
            ...row,
            actorUserId: row.actorUserId ? actorUserId : null,
            createdAt: this.parseTimestamp(row.createdAt),
          })),
        )
        .onConflictDoUpdate({
          target: auditEvents.id,
          set: {
            actorUserId: sql`excluded.actor_user_id`,
            documentId: sql`excluded.document_id`,
            eventType: sql`excluded.event_type`,
            payload: sql`excluded.payload`,
            createdAt: sql`excluded.created_at`,
          },
        });
    }
  }

  private async listFilesRecursive(root: string): Promise<string[]> {
    const entries = await readdir(root, { withFileTypes: true });
    const nested = await Promise.all(
      entries.map(async (entry) => {
        const fullPath = join(root, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === "processed" || entry.name === "failed") {
            return [];
          }

          return this.listFilesRecursive(fullPath);
        }

        return entry.isFile() ? [fullPath] : [];
      }),
    );

    return nested.flat();
  }

  private async finalizeWatchFolderItem(input: {
    configuredPath: string;
    sourcePath: string;
    relativePath: string;
    dryRun: boolean;
    action: WatchFolderScanItem["action"];
    reason: string;
    destinationDirectory: "processed" | "failed";
    mimeType: string | null;
    failureCode: WatchFolderScanItem["failureCode"];
    detail: string | null;
    documentId?: string;
  }): Promise<WatchFolderScanItem> {
    if (input.dryRun) {
      return {
        path: input.sourcePath,
        action: input.action,
        destinationPath: null,
        documentId: input.documentId ?? null,
        reason: input.reason,
        mimeType: input.mimeType,
        failureCode: input.failureCode,
        detail: input.detail,
      };
    }

    const destinationPath = await this.moveWatchFolderFile({
      configuredPath: input.configuredPath,
      sourcePath: input.sourcePath,
      relativePath: input.relativePath,
      destinationDirectory: input.destinationDirectory,
    });

    return {
      path: input.sourcePath,
      action: input.action,
      destinationPath,
      documentId: input.documentId ?? null,
      reason: input.reason,
      mimeType: input.mimeType,
      failureCode: input.failureCode,
      detail: input.detail,
    };
  }

  private isSupportedWatchFolderMimeType(mimeType: string): boolean {
    return mimeType.startsWith("text/") || SUPPORTED_WATCH_FOLDER_MIME_TYPES.has(mimeType);
  }

  private buildWatchFolderSummary(items: WatchFolderScanItem[]): WatchFolderScanSummary {
    return {
      total: items.length,
      imported: items.filter((item) => item.action === "imported").length,
      duplicate: items.filter((item) => item.action === "duplicate").length,
      unsupported: items.filter((item) => item.action === "unsupported").length,
      failed: items.filter((item) => item.action === "failed").length,
      planned: items.filter((item) => item.action === "planned").length,
    };
  }

  private async listWatchFolderScanHistory(): Promise<WatchFolderScanHistoryItem[]> {
    const rows = await this.databaseService.db
      .select({
        id: auditEvents.id,
        createdAt: auditEvents.createdAt,
        payload: auditEvents.payload,
      })
      .from(auditEvents)
      .where(eq(auditEvents.eventType, "archive.watch_folder_scanned"))
      .orderBy(desc(auditEvents.createdAt), desc(auditEvents.id))
      .limit(WATCH_FOLDER_SCAN_HISTORY_LIMIT);

    return rows.map((row) => {
      const payload =
        row.payload && typeof row.payload === "object" && !Array.isArray(row.payload)
          ? (row.payload as Record<string, unknown>)
          : {};

      return {
        scannedAt: row.createdAt.toISOString(),
        dryRun: payload.dryRun === true,
        imported: this.readWatchFolderHistoryCount(payload, "importedCount"),
        duplicate: this.readWatchFolderHistoryCount(payload, "duplicateCount"),
        unsupported: this.readWatchFolderHistoryCount(payload, "unsupportedCount"),
        failed: this.readWatchFolderHistoryCount(payload, "failedCount"),
        planned: this.readWatchFolderHistoryCount(payload, "plannedCount"),
      };
    });
  }

  private readWatchFolderHistoryCount(payload: Record<string, unknown>, key: string): number {
    const value = payload[key];
    return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;
  }

  private async moveWatchFolderFile(input: {
    configuredPath: string;
    sourcePath: string;
    relativePath: string;
    destinationDirectory: "processed" | "failed";
  }): Promise<string> {
    const targetBase = join(input.configuredPath, input.destinationDirectory, input.relativePath);
    const extension = extname(targetBase);
    const stem = targetBase.slice(0, targetBase.length - extension.length);
    await mkdir(dirname(targetBase), { recursive: true });

    for (let copy = 1; ; copy += 1) {
      const targetPath = copy === 1 ? targetBase : `${stem}-${copy}${extension}`;
      if (!(await this.reserveFile(targetPath))) {
        continue;
      }
      try {
        await rename(input.sourcePath, targetPath);
        return targetPath;
      } catch (error) {
        await rm(targetPath, { force: true });
        throw error;
      }
    }
  }

  /** Creates the file only if the name is free. A plain rename would replace an existing file. */
  private async reserveFile(path: string): Promise<boolean> {
    try {
      await (await open(path, "wx")).close();
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") {
        return false;
      }
      throw error;
    }
  }

  private parseTimestamp(value: string): Date {
    return new Date(value);
  }

  private parseDateOnly(value: string | null): Date | null {
    if (!value) {
      return null;
    }

    return new Date(`${value}T00:00:00.000Z`);
  }
}
