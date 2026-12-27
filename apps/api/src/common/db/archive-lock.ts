import { ServiceUnavailableException } from "@nestjs/common";
import { sql } from "drizzle-orm";

import type { DatabaseTransaction } from "./database.service";

/**
 * Keeps an archive import apart from everything that adds or removes documents
 * and their stored files. The import writes objects long before its rows are
 * visible, so row and table locks cannot protect them.
 *
 * Both sides hold the lock until their transaction ends and take it first.
 */
const ARCHIVE_LOCK_KEY = sql`hashtextextended('openkeep.archive', 0)`;

export class ArchiveImportRunningException extends ServiceUnavailableException {
  constructor() {
    super("An archive import is running. Try again when it has finished.");
  }
}

/** Waits for running uploads and deletions, then keeps new ones out. */
export async function lockArchiveForImport(tx: DatabaseTransaction): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(${ARCHIVE_LOCK_KEY})`);
}

/**
 * Fails at once while an import runs. An import can take minutes; waiting for
 * it would tie up one database connection per request.
 */
export async function shareArchive(tx: DatabaseTransaction): Promise<void> {
  const { rows } = await tx.execute<{ shared: boolean }>(
    sql`SELECT pg_try_advisory_xact_lock_shared(${ARCHIVE_LOCK_KEY}) AS shared`,
  );
  if (!rows[0]?.shared) {
    throw new ArchiveImportRunningException();
  }
}
