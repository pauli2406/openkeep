import { Inject, Injectable, Logger } from "@nestjs/common";
import { appState, ingestedEmails, users } from "@openkeep/db";
import { createHash } from "crypto";
import { desc, eq, ne, sql } from "drizzle-orm";

import type { AuthenticatedPrincipal } from "../auth/auth.types";
import { AppConfigService } from "../common/config/app-config.service";
import { DatabaseService } from "../common/db/database.service";
import { DocumentsService } from "../documents/documents.service";
import {
  createImapMailboxClient,
  type MailboxClient,
  type MailboxMessage,
} from "./mailbox-client";

/** The same types every other ingestion channel accepts. */
const SUPPORTED_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/tiff",
  "image/heic",
  "image/heif",
]);

const MESSAGES_PER_POLL = 20;

/**
 * An inbox is an open port: whatever the declared Content-Type says, the
 * bytes decide. Mirrors the desktop importer's disguised-file rejection.
 * Returns the detected supported type, or null when the bytes are not a
 * supported document format.
 */
export function sniffSupportedType(content: Buffer): string | null {
  if (content.length < 12) return null;
  if (content.subarray(0, 4).toString("latin1") === "%PDF") return "application/pdf";
  if (content[0] === 0xff && content[1] === 0xd8 && content[2] === 0xff) return "image/jpeg";
  if (content.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return "image/png";
  if (
    (content[0] === 0x49 && content[1] === 0x49 && content[2] === 0x2a && content[3] === 0x00) ||
    (content[0] === 0x4d && content[1] === 0x4d && content[2] === 0x00 && content[3] === 0x2a)
  ) {
    return "image/tiff";
  }
  // ISO-BMFF: size (4 bytes) + "ftyp" + brand.
  if (content.subarray(4, 8).toString("latin1") === "ftyp") {
    const brand = content.subarray(8, 12).toString("latin1").toLowerCase();
    if (brand.startsWith("hei") || brand.startsWith("mif") || brand.startsWith("msf")) {
      return "image/heic";
    }
  }
  return null;
}

export function isSenderAllowed(from: string, allowlist: string[]): boolean {
  if (allowlist.length === 0) return true;
  const address = from.trim().toLowerCase();
  if (!address) return false;
  const domain = address.split("@")[1] ?? "";
  return allowlist.some((entry) => {
    const rule = entry.trim().toLowerCase();
    if (!rule) return false;
    return rule.includes("@") ? address === rule : domain === rule;
  });
}

const ATTACHMENT_ID_NAMESPACE = Buffer.from("8e6a4c0b52f94d3e9d1c7b0a35e2f861", "hex");

/**
 * The id of the document an attachment becomes (UUID version 5). A message that
 * is retried after a failure thereby finds the documents it already created.
 * The bytes are part of it, so a shifted position cannot hide an attachment.
 */
export function attachmentDocumentId(messageId: string, index: number, content: Buffer): string {
  const checksum = createHash("sha256").update(content).digest("hex");
  const bytes = createHash("sha1")
    .update(ATTACHMENT_ID_NAMESPACE)
    .update(JSON.stringify([messageId, index, checksum]))
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return bytes.toString("hex").replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
}

export interface EmailIngestSummary {
  imported: number;
  skipped: number;
  rejected: number;
  failed: number;
  unconfigured?: boolean;
}

@Injectable()
export class EmailIngestService {
  private readonly logger = new Logger(EmailIngestService.name);

  constructor(
    @Inject(DatabaseService) private readonly databaseService: DatabaseService,
    @Inject(AppConfigService) private readonly configService: AppConfigService,
    @Inject(DocumentsService) private readonly documentsService: DocumentsService,
  ) {}

  get configured(): boolean {
    return Boolean(
      this.configService.get("IMAP_HOST") &&
        this.configService.get("IMAP_USER") &&
        this.configService.get("IMAP_PASSWORD"),
    );
  }

  private createClient(): MailboxClient {
    return createImapMailboxClient({
      host: this.configService.get("IMAP_HOST") as string,
      port: this.configService.get("IMAP_PORT"),
      secure: this.configService.get("IMAP_SECURE"),
      user: this.configService.get("IMAP_USER") as string,
      password: this.configService.get("IMAP_PASSWORD") as string,
      folder: this.configService.get("IMAP_FOLDER"),
    });
  }

  /**
   * One poll: fetch unprocessed messages, import their supported attachments
   * through the exact upload path (checksum dedup, review routing, audit),
   * and record every message once by Message-ID.
   *
   * Crash ordering: the record is written before the message is flagged, and
   * the unique Message-ID index makes the record insert idempotent. After a
   * failure or crash before the record, the next poll goes through the message
   * again and only adds the attachments that are still missing.
   */
  async pollOnce(clientOverride?: MailboxClient): Promise<EmailIngestSummary> {
    if (!clientOverride && !this.configured) {
      this.logger.warn("Email ingestion skipped: IMAP is not configured");
      return { imported: 0, skipped: 0, rejected: 0, failed: 0, unconfigured: true };
    }

    const [owner] = await this.databaseService.db
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(eq(users.isOwner, true))
      .limit(1);
    if (!owner) {
      this.logger.warn("Email ingestion skipped: no owner account exists yet");
      return { imported: 0, skipped: 0, rejected: 0, failed: 0 };
    }
    const principal: AuthenticatedPrincipal = {
      userId: owner.id,
      email: owner.email,
      type: "api-token",
    };

    const client = clientOverride ?? this.createClient();
    const summary: EmailIngestSummary = { imported: 0, skipped: 0, rejected: 0, failed: 0 };

    try {
      const messages = await client.fetchUnprocessed(MESSAGES_PER_POLL);

      const allowlist = (this.configService.get("EMAIL_INGEST_ALLOWED_SENDERS") ?? "")
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean);

      for (const message of messages) {
        const [existing] = await this.databaseService.db
          .select({ id: ingestedEmails.id, status: ingestedEmails.status })
          .from(ingestedEmails)
          .where(eq(ingestedEmails.messageId, message.messageId))
          .limit(1);
        if (existing) {
          // Already recorded — a crash after record but before flagging.
          await client.markProcessed(message.messageId);
          continue;
        }

        if (!isSenderAllowed(message.from, allowlist)) {
          // Rejected messages keep their bytes in the mailbox — flagged seen
          // so they stop occupying the fetch window, never imported, and the
          // ledger answers "why did my forward not arrive".
          await this.recordMessage(message, "rejected", "sender-not-allowed", []);
          summary.rejected += 1;
          await client.markProcessed(message.messageId);
          continue;
        }

        try {
          const outcome = await this.ingestMessage(message, principal);
          summary[outcome] += 1;
        } catch (error) {
          summary.failed += 1;
          this.logger.error(
            `Email ingestion failed for message ${message.messageId}: ${String(error)}`,
          );
          // No record and no flag: the next poll retries this message.
          continue;
        }
        await client.markProcessed(message.messageId);
      }

      await this.pruneLog();

      // The API process serves the status card for polls this worker ran.
      await this.databaseService.db
        .insert(appState)
        .values({
          key: "email-ingest.last-poll",
          value: { ...summary, at: new Date().toISOString() },
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: appState.key,
          set: {
            value: { ...summary, at: new Date().toISOString() },
            updatedAt: new Date(),
          },
        });
    } finally {
      if (!clientOverride) {
        await client.close();
      }
    }

    if (summary.imported > 0 || summary.failed > 0) {
      this.logger.log(
        `Email ingestion: ${summary.imported} imported, ${summary.skipped} skipped, ${summary.rejected} rejected, ${summary.failed} failed`,
      );
    }
    return summary;
  }

  private async ingestMessage(
    message: MailboxMessage,
    principal: AuthenticatedPrincipal,
  ): Promise<"imported" | "skipped" | "rejected"> {
    const maxBytes = this.configService.get("MAX_UPLOAD_BYTES");
    const declaredSupported = message.attachments.filter((attachment) =>
      SUPPORTED_MIME_TYPES.has(attachment.contentType.split(";")[0].trim().toLowerCase()),
    );

    // The bytes decide, not the declared Content-Type: a renamed executable
    // declaring application/pdf is rejected here the same way the desktop
    // importer rejects it.
    const rejectionReasons: string[] = [];
    const supported: Array<{ filename: string; content: Buffer; detectedType: string }> = [];
    for (const attachment of declaredSupported) {
      if (attachment.content.length > maxBytes) {
        rejectionReasons.push(`attachment-too-large:${attachment.filename}`);
        continue;
      }
      const detectedType = sniffSupportedType(attachment.content);
      if (!detectedType) {
        rejectionReasons.push(`disguised-file:${attachment.filename}`);
        continue;
      }
      supported.push({
        filename: attachment.filename,
        content: attachment.content,
        detectedType,
      });
    }

    if (supported.length === 0 && rejectionReasons.length > 0) {
      await this.recordMessage(message, "rejected", rejectionReasons.join(", "), []);
      return "rejected";
    }

    if (supported.length === 0) {
      await this.recordMessage(message, "skipped", "no-supported-attachment", []);
      return "skipped";
    }

    const documentIds: string[] = [];
    for (const [index, attachment] of supported.entries()) {
      const uploaded = await this.documentsService.uploadDocument({
        id:
          (await this.findUnrecordedImport(message, attachment.content, documentIds)) ??
          attachmentDocumentId(message.messageId, index, attachment.content),
        principal,
        buffer: attachment.content,
        filename: attachment.filename,
        // The sniffed type, not the declared one.
        mimeType: attachment.detectedType,
        metadata: {
          // The subject names the document when it has one; a message with
          // several attachments falls back to each attachment's own name.
          title:
            supported.length === 1 && message.subject?.trim()
              ? message.subject.trim()
              : undefined,
          source: "email",
        },
      });
      // The ledger records what this message actually created. Upload keeps
      // its normal duplicate semantics: same bytes share one file record, and
      // the response's duplicateOf points at the earlier document.
      documentIds.push(uploaded.id);

      // Provenance: the detail view answers "where did this come from".
      await this.databaseService.pool.query(
        `UPDATE documents SET metadata = metadata || $2::jsonb WHERE id = $1`,
        [
          uploaded.id,
          JSON.stringify({
            email: {
              from: message.from,
              subject: message.subject,
              receivedAt: message.receivedAt?.toISOString() ?? null,
            },
          }),
        ],
      );
    }

    await this.recordMessage(message, "imported", null, documentIds);
    return "imported";
  }

  /**
   * Older releases gave documents random ids. If such a release imported part of a
   * message and then failed, the copy is recognizable: same bytes, from an email,
   * created after this message was sent, and listed by no recorded message.
   */
  private async findUnrecordedImport(
    message: MailboxMessage,
    content: Buffer,
    alreadyUsed: string[],
  ): Promise<string | undefined> {
    if (!message.receivedAt) {
      return undefined;
    }
    const { rows } = await this.databaseService.pool.query<{ id: string }>(
      `SELECT d.id
       FROM documents d
       INNER JOIN document_files f ON f.id = d.file_id
       WHERE f.checksum = $1
         AND d.source = 'email'
         AND d.created_at >= $2
         AND d.id <> ALL($3::uuid[])
         AND NOT EXISTS (SELECT 1 FROM ingested_emails e WHERE e.document_ids ? d.id::text)
       ORDER BY d.created_at, d.id
       LIMIT 1`,
      [createHash("sha256").update(content).digest("hex"), message.receivedAt, alreadyUsed],
    );
    return rows[0]?.id;
  }

  private async recordMessage(
    message: MailboxMessage,
    status: string,
    reason: string | null,
    documentIds: string[],
  ): Promise<void> {
    await this.databaseService.db
      .insert(ingestedEmails)
      .values({
        messageId: message.messageId,
        fromAddress: message.from,
        subject: message.subject,
        receivedAt: message.receivedAt,
        status,
        reason,
        documentIds,
      })
      .onConflictDoNothing();
  }

  async getStatus(): Promise<{
    configured: boolean;
    mailbox: { host: string; folder: string; user: string } | null;
    lastPoll: Record<string, unknown> | null;
    counts: { imported: number; skipped: number; rejected: number };
    recentRejections: Array<{
      fromAddress: string;
      subject: string | null;
      status: string;
      reason: string | null;
      createdAt: string;
    }>;
  }> {
    const [state] = await this.databaseService.db
      .select({ value: appState.value })
      .from(appState)
      .where(eq(appState.key, "email-ingest.last-poll"))
      .limit(1);

    const totals = await this.databaseService.pool.query<{
      status: string;
      total: string;
    }>(`SELECT status, count(*)::int AS total FROM ingested_emails GROUP BY status`);
    const counts = { imported: 0, skipped: 0, rejected: 0 };
    for (const row of totals.rows) {
      if (row.status in counts) {
        counts[row.status as keyof typeof counts] = Number(row.total);
      }
    }

    const rejections = await this.databaseService.db
      .select({
        fromAddress: ingestedEmails.fromAddress,
        subject: ingestedEmails.subject,
        status: ingestedEmails.status,
        reason: ingestedEmails.reason,
        createdAt: ingestedEmails.createdAt,
      })
      .from(ingestedEmails)
      .where(ne(ingestedEmails.status, "imported"))
      .orderBy(desc(ingestedEmails.createdAt))
      .limit(20);

    const user = this.configService.get("IMAP_USER") ?? "";
    return {
      configured: this.configured,
      mailbox: this.configured
        ? {
            host: this.configService.get("IMAP_HOST") as string,
            folder: this.configService.get("IMAP_FOLDER"),
            // Redacted: enough to recognize the account, not to address it.
            user: user.length > 3 ? `${user.slice(0, 2)}…${user.slice(-1)}` : "…",
          }
        : null,
      lastPoll: state?.value ?? null,
      counts,
      recentRejections: rejections.map((row) => ({
        fromAddress: row.fromAddress,
        subject: row.subject,
        status: row.status,
        reason: row.reason,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  /**
   * The rejection/skip log is capped: a leaked mailbox address cannot grow
   * the table unboundedly. Imported rows are never pruned — they are the
   * idempotency ledger, and dropping one would re-import its message.
   */
  private async pruneLog(): Promise<void> {
    const limit = this.configService.get("EMAIL_INGEST_LOG_LIMIT");
    await this.databaseService.pool.query(
      `DELETE FROM ingested_emails
       WHERE status <> 'imported'
         AND id NOT IN (
           SELECT id FROM ingested_emails
           WHERE status <> 'imported'
           ORDER BY created_at DESC
           LIMIT $1
         )`,
      [limit],
    );
  }
}
