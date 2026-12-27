import {
  ChatProviderSchema,
  EmbeddingProviderSchema,
  ParseProviderSchema,
  ProcessingModeSchema,
} from "@openkeep/types";
import { z } from "zod";

const BooleanFromEnv = z.preprocess((value) => {
  if (typeof value === "boolean") {
    return value;
  }

  if (typeof value === "string") {
    return ["1", "true", "yes", "on"].includes(value.toLowerCase());
  }

  return Boolean(value);
}, z.boolean());

const NumberFromEnv = z.preprocess((value) => {
  if (typeof value === "number") {
    return value;
  }

  if (typeof value === "string" && value.trim().length > 0) {
    return Number(value);
  }

  return value;
}, z.number().int().positive());

const PortFromEnv = z.preprocess((value) => {
  if (typeof value === "number") {
    return value;
  }

  if (typeof value === "string" && value.trim().length > 0) {
    return Number(value);
  }

  return value;
}, z.number().int().min(0));

const DecimalFromEnv = z.preprocess((value) => {
  if (typeof value === "number") {
    return value;
  }

  if (typeof value === "string" && value.trim().length > 0) {
    return Number(value);
  }

  return value;
}, z.number().min(0).max(1));

const EmptyStringToUndefined = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((value) => {
    if (typeof value === "string" && value.trim().length === 0) {
      return undefined;
    }

    return value;
  }, schema);

export const AppEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: PortFromEnv.default(3000),
  API_BASE_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgres://openkeep:openkeep@localhost:5432/openkeep"),
  PG_BOSS_SCHEMA: z.string().min(1).default("pgboss"),
  MINIO_ENDPOINT: z.string().min(1).default("localhost"),
  MINIO_PORT: NumberFromEnv.default(9000),
  MINIO_USE_SSL: BooleanFromEnv.default(false),
  MINIO_ACCESS_KEY: z.string().min(1).default("openkeep"),
  MINIO_SECRET_KEY: z.string().min(1).default("openkeep123"),
  MINIO_BUCKET: z.string().min(1).default("documents"),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  ACCESS_TOKEN_TTL: z.string().default("15m"),
  REFRESH_TOKEN_TTL: z.string().default("30d"),
  OWNER_EMAIL: z.string().email().default("owner@example.com"),
  OWNER_PASSWORD: z.string().min(12).default("change-this-password"),
  OWNER_NAME: z.string().min(1).default("OpenKeep Owner"),
  // Label shown in authenticator apps for TOTP-based 2FA.
  TOTP_ISSUER: z.string().min(1).default("OpenKeep"),
  SKIP_EXTERNAL_INIT: BooleanFromEnv.default(false),
  PROVIDER_MODE: ProcessingModeSchema.default("hybrid"),
  ACTIVE_PARSE_PROVIDER: ParseProviderSchema.default("local-ocr"),
  FALLBACK_PARSE_PROVIDER: EmptyStringToUndefined(ParseProviderSchema.nullable().optional()),
  ACTIVE_CHAT_PROVIDER: EmptyStringToUndefined(ChatProviderSchema.nullable().optional()),
  ACTIVE_EMBEDDING_PROVIDER: EmptyStringToUndefined(
    EmbeddingProviderSchema.nullable().optional(),
  ),
  OPENAI_API_KEY: EmptyStringToUndefined(z.string().optional()),
  OPENAI_MODEL: z.string().default("gpt-4.1-mini"),
  OPENAI_EMBEDDING_MODEL: EmptyStringToUndefined(z.string().optional()),
  GEMINI_API_KEY: EmptyStringToUndefined(z.string().optional()),
  GEMINI_MODEL: z.string().default("gemini-2.0-flash"),
  GEMINI_EMBEDDING_MODEL: EmptyStringToUndefined(z.string().optional()),
  VOYAGE_API_KEY: EmptyStringToUndefined(z.string().optional()),
  VOYAGE_API_BASE_URL: z.string().url().default("https://api.voyageai.com/v1"),
  VOYAGE_EMBEDDING_MODEL: EmptyStringToUndefined(z.string().optional()),
  MISTRAL_MODEL: z.string().default("mistral-large-latest"),
  LLM_TIMEOUT_SECONDS: NumberFromEnv.default(45),
  LLM_STREAM_TIMEOUT_SECONDS: NumberFromEnv.default(120),
  GOOGLE_CLOUD_PROJECT_ID: EmptyStringToUndefined(z.string().optional()),
  GOOGLE_CLOUD_LOCATION: z.string().default("eu"),
  GOOGLE_CLOUD_ACCESS_TOKEN: EmptyStringToUndefined(z.string().optional()),
  GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON: EmptyStringToUndefined(z.string().optional()),
  GOOGLE_DOCUMENT_AI_ENTERPRISE_PROCESSOR_ID: EmptyStringToUndefined(z.string().optional()),
  GOOGLE_DOCUMENT_AI_GEMINI_PROCESSOR_ID: EmptyStringToUndefined(z.string().optional()),
  AWS_REGION: EmptyStringToUndefined(z.string().optional()),
  AWS_ACCESS_KEY_ID: EmptyStringToUndefined(z.string().optional()),
  AWS_SECRET_ACCESS_KEY: EmptyStringToUndefined(z.string().optional()),
  AWS_SESSION_TOKEN: EmptyStringToUndefined(z.string().optional()),
  AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT: EmptyStringToUndefined(z.string().url().optional()),
  AZURE_DOCUMENT_INTELLIGENCE_API_KEY: EmptyStringToUndefined(z.string().optional()),
  MISTRAL_API_KEY: EmptyStringToUndefined(z.string().optional()),
  // Base URL for all Mistral surfaces (chat, embeddings, files, OCR).
  MISTRAL_API_BASE_URL: z.string().url().default("https://api.mistral.ai"),
  // Deprecated: OCR-specific override. Falls back to MISTRAL_API_BASE_URL when unset;
  // chat/embeddings no longer read this misnamed variable.
  MISTRAL_OCR_BASE_URL: EmptyStringToUndefined(z.string().url().optional()),
  MISTRAL_OCR_MODEL: z.string().default("mistral-ocr-latest"),
  MISTRAL_OCR_INCLUDE_BLOCKS: BooleanFromEnv.default(true),
  // Only markdown tables are parsed into normalized cells; an HTML option would
  // silently drop tables (nothing parses table.html).
  MISTRAL_OCR_TABLE_FORMAT: z.enum(["markdown", "none"]).default("markdown"),
  MISTRAL_OCR_CONFIDENCE_GRANULARITY: z.enum(["page", "word", "none"]).default("page"),
  MISTRAL_OCR_EXTRACT_HEADER_FOOTER: BooleanFromEnv.default(true),
  MISTRAL_OCR_UPLOAD_STRATEGY: z.enum(["auto", "inline", "files"]).default("auto"),
  MISTRAL_OCR_DOCUMENT_ANNOTATIONS: BooleanFromEnv.default(false),
  MISTRAL_EMBEDDING_MODEL: EmptyStringToUndefined(z.string().optional()),
  OCR_LANGUAGES: z.string().default("deu+eng"),
  PARSE_PROVIDER_TIMEOUT_SECONDS: NumberFromEnv.default(120),
  PARSE_PROVIDER_MAX_PAGES: NumberFromEnv.default(300),
  PARSE_PROVIDER_MAX_BYTES: NumberFromEnv.default(52_428_800),
  REVIEW_CONFIDENCE_THRESHOLD: DecimalFromEnv.default(0.65),
  ANSWER_MIN_CHUNK_SCORE: DecimalFromEnv.default(0.4),
  OCR_EMPTY_TEXT_THRESHOLD: NumberFromEnv.default(20),
  PROCESSING_RETRY_LIMIT: NumberFromEnv.default(2),
  PROCESSING_RETRY_DELAY_SECONDS: NumberFromEnv.default(30),
  PROCESSING_STALE_MINUTES: NumberFromEnv.default(30),
  WATCH_FOLDER_PATH: EmptyStringToUndefined(z.string().optional()),
  // IANA zone the archive's date-only deadlines are interpreted in.
  // Unset means the server's own timezone.
  ARCHIVE_TIMEZONE: EmptyStringToUndefined(z.string().optional()),
  DEADLINE_UPCOMING_DAYS: NumberFromEnv.default(7),
  // SMTP for the deadline digest. Unset host means the email channel is off.
  SMTP_HOST: EmptyStringToUndefined(z.string().optional()),
  SMTP_PORT: NumberFromEnv.default(587),
  SMTP_SECURE: BooleanFromEnv.default(false),
  SMTP_USER: EmptyStringToUndefined(z.string().optional()),
  SMTP_PASSWORD: EmptyStringToUndefined(z.string().optional()),
  SMTP_FROM: EmptyStringToUndefined(z.string().optional()),
  EMAIL_DIGEST_CRON: z.string().min(1).default("0 7 * * *"),
  // IMAP for the archive mailbox. Unset host means email ingestion is off.
  IMAP_HOST: EmptyStringToUndefined(z.string().optional()),
  IMAP_PORT: NumberFromEnv.default(993),
  IMAP_SECURE: BooleanFromEnv.default(true),
  IMAP_USER: EmptyStringToUndefined(z.string().optional()),
  IMAP_PASSWORD: EmptyStringToUndefined(z.string().optional()),
  IMAP_FOLDER: z.string().min(1).default("INBOX"),
  EMAIL_INGEST_CRON: z.string().min(1).default("*/5 * * * *"),
  // Comma-separated addresses or domains allowed to feed the archive mailbox.
  // Empty means every sender is accepted — reasonable only while the mailbox
  // address is private; the user docs say so.
  EMAIL_INGEST_ALLOWED_SENDERS: EmptyStringToUndefined(z.string().optional()),
  // Rejected/skipped ledger rows kept before the oldest are pruned; imported
  // rows are never pruned. Bounds what a leaked address can grow.
  EMAIL_INGEST_LOG_LIMIT: NumberFromEnv.default(500),
  // Dead-man's-switch heartbeats (e.g. healthchecks.io ping URLs), one per
  // process. Each process pings its own URL after probing its dependencies;
  // unset means that process sends nothing.
  HEARTBEAT_URL_API: EmptyStringToUndefined(z.string().url().optional()),
  HEARTBEAT_URL_WORKER: EmptyStringToUndefined(z.string().url().optional()),
  HEARTBEAT_INTERVAL_SECONDS: NumberFromEnv.default(60),
  // Absolute base URL of the web app, used for links in outbound email.
  PUBLIC_URL: EmptyStringToUndefined(z.string().url().optional()),
  MAX_UPLOAD_BYTES: NumberFromEnv.default(67_108_864),
  // A snapshot carries every original file inside one JSON body. The default is
  // just below the longest string Node can parse, so raising it gains nothing.
  ARCHIVE_IMPORT_MAX_BYTES: NumberFromEnv.default(524_288_000),
  SEARCH_DEFAULT_PAGE_SIZE: NumberFromEnv.default(20),
  SEARCH_MAX_PAGE_SIZE: NumberFromEnv.default(100),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace"])
    .default("info"),
});

export type AppConfig = z.infer<typeof AppEnvSchema>;

export const loadConfig = (env: NodeJS.ProcessEnv = process.env): AppConfig =>
  AppEnvSchema.parse(env);

export const minioEndpoint = (config: AppConfig): string =>
  `${config.MINIO_USE_SSL ? "https" : "http"}://${config.MINIO_ENDPOINT}:${config.MINIO_PORT}`;

export const providerConfig = (config: AppConfig) => ({
  mode: config.PROVIDER_MODE,
  activeParseProvider: config.ACTIVE_PARSE_PROVIDER,
  fallbackParseProvider: config.FALLBACK_PARSE_PROVIDER ?? null,
  activeChatProvider: config.ACTIVE_CHAT_PROVIDER ?? null,
  activeEmbeddingProvider: config.ACTIVE_EMBEDDING_PROVIDER ?? null,
  openaiModel: config.OPENAI_MODEL,
  geminiModel: config.GEMINI_MODEL,
  mistralModel: config.MISTRAL_MODEL,
  openaiEmbeddingModel: config.OPENAI_EMBEDDING_MODEL,
  geminiEmbeddingModel: config.GEMINI_EMBEDDING_MODEL,
  voyageEmbeddingModel: config.VOYAGE_EMBEDDING_MODEL,
  mistralEmbeddingModel: config.MISTRAL_EMBEDDING_MODEL,
  hasOpenAiKey: Boolean(config.OPENAI_API_KEY),
  hasGeminiKey: Boolean(config.GEMINI_API_KEY),
  hasMistralKey: Boolean(config.MISTRAL_API_KEY),
  hasVoyageKey: Boolean(config.VOYAGE_API_KEY),
  hasGoogleCloudConfig: Boolean(
    config.GOOGLE_CLOUD_PROJECT_ID &&
      (config.GOOGLE_CLOUD_ACCESS_TOKEN || config.GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON) &&
      (config.GOOGLE_DOCUMENT_AI_ENTERPRISE_PROCESSOR_ID ||
        config.GOOGLE_DOCUMENT_AI_GEMINI_PROCESSOR_ID),
  ),
  hasAwsTextractConfig: Boolean(
    config.AWS_REGION && config.AWS_ACCESS_KEY_ID && config.AWS_SECRET_ACCESS_KEY,
  ),
  hasAzureDocumentIntelligenceConfig: Boolean(
    config.AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT &&
      config.AZURE_DOCUMENT_INTELLIGENCE_API_KEY,
  ),
  hasMistralOcrConfig: Boolean(config.MISTRAL_API_KEY),
  hasMistralEmbeddingConfig: Boolean(config.MISTRAL_API_KEY),
  hasSmtpConfig: Boolean(config.SMTP_HOST && config.SMTP_FROM),
  hasImapConfig: Boolean(config.IMAP_HOST && config.IMAP_USER && config.IMAP_PASSWORD),
});
