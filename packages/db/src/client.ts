import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import * as schema from "./schema";

export type OpenKeepDatabase = NodePgDatabase<typeof schema>;

export interface DatabaseInstance {
  pool: Pool;
  db: OpenKeepDatabase;
}

export const createDatabase = (connectionString: string): DatabaseInstance => {
  // Without a limit, a request waits forever once every connection is in use.
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 10_000 });

  return {
    pool,
    db: drizzle(pool, { schema }),
  };
};

