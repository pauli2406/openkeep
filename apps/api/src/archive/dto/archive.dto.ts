import {
  ArchiveImportRequestSchema,
  WatchFolderScanRequestSchema,
} from "@openkeep/types";
import { createZodDto } from "nestjs-zod";

export class ArchiveImportDto extends createZodDto(ArchiveImportRequestSchema) {}
export class WatchFolderScanDto extends createZodDto(WatchFolderScanRequestSchema) {}
