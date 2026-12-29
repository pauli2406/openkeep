import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  NoSuchKey,
  NotFound,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { randomUUID } from "crypto";
import { createWriteStream } from "fs";
import { mkdtemp, rm } from "fs/promises";
import { tmpdir } from "os";
import { basename, join } from "path";
import { addAbortSignal, type Readable } from "stream";
import { pipeline } from "stream/promises";

import { AppConfigService } from "../config/app-config.service";

/**
 * Deadlines for calls that run while a database lock or connection is held.
 * Streaming downloads have none: a slow client legitimately takes its time.
 */
const CONNECT_TIMEOUT_MS = 5_000;
const METADATA_TIMEOUT_MS = 10_000;
const TRANSFER_TIMEOUT_MS = 120_000;

@Injectable()
export class ObjectStorageService implements OnModuleInit, OnModuleDestroy {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(@Inject(AppConfigService) private readonly configService: AppConfigService) {
    this.bucket = configService.get("MINIO_BUCKET");
    this.client = new S3Client({
      endpoint: `${configService.get("MINIO_USE_SSL") ? "https" : "http"}://${configService.get("MINIO_ENDPOINT")}:${configService.get("MINIO_PORT")}`,
      forcePathStyle: true,
      region: "auto",
      requestHandler: { connectionTimeout: CONNECT_TIMEOUT_MS },
      credentials: {
        accessKeyId: configService.get("MINIO_ACCESS_KEY"),
        secretAccessKey: configService.get("MINIO_SECRET_KEY"),
      },
    });
  }

  async onModuleInit(): Promise<void> {
    if (this.configService.get("SKIP_EXTERNAL_INIT")) {
      return;
    }

    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch {
      await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
    }
  }

  async uploadBuffer(
    key: string,
    buffer: Buffer,
    contentType: string,
  ): Promise<string> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: buffer,
        ContentType: contentType,
      }),
      { abortSignal: AbortSignal.timeout(TRANSFER_TIMEOUT_MS) },
    );

    return key;
  }

  /** Throws when storage cannot answer; an outage must not read as "missing". */
  async objectExists(key: string): Promise<boolean> {
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }), {
        abortSignal: AbortSignal.timeout(METADATA_TIMEOUT_MS),
      });
      return true;
    } catch (error) {
      if (error instanceof NotFound) {
        return false;
      }
      throw error;
    }
  }

  async deleteObject(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: key,
      }),
      { abortSignal: AbortSignal.timeout(METADATA_TIMEOUT_MS) },
    );
  }

  async getObjectStream(key: string, abortSignal?: AbortSignal) {
    const result = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
      }),
      { abortSignal },
    );

    return result.Body;
  }

  /** Null only when the object does not exist; every other failure throws. */
  async openObject(key: string, abortSignal?: AbortSignal): Promise<Readable | null> {
    try {
      return ((await this.getObjectStream(key, abortSignal)) as Readable | undefined) ?? null;
    } catch (error) {
      if (error instanceof NoSuchKey) {
        return null;
      }
      throw error;
    }
  }

  async downloadToTempFile(key: string): Promise<string> {
    const stream = await this.getObjectStream(key);
    const tempDir = await mkdtemp(join(tmpdir(), "openkeep-"));
    const target = join(tempDir, basename(key) || `${randomUUID()}.bin`);

    if (!stream) {
      throw new Error(`Missing object stream for ${key}`);
    }

    await pipeline(stream as NodeJS.ReadableStream, createWriteStream(target));
    return target;
  }

  /** Null only when the object does not exist; every other failure throws. */
  async downloadToBuffer(key: string): Promise<Buffer | null> {
    const deadline = AbortSignal.timeout(TRANSFER_TIMEOUT_MS);
    const stream = await this.openObject(key, deadline);
    if (!stream) {
      return null;
    }

    const chunks: Buffer[] = [];
    // The SDK's own signal only guarantees to cover the request, not the body.
    for await (const chunk of addAbortSignal(deadline, stream)) {
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
    }

    return Buffer.concat(chunks);
  }

  async ensureReady(): Promise<void> {
    await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
  }

  async removeTempFile(filePath: string): Promise<void> {
    await rm(filePath, { recursive: true, force: true }).catch(() => undefined);
  }

  async onModuleDestroy(): Promise<void> {
    this.client.destroy();
  }
}
