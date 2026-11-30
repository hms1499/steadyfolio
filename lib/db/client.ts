import { neon, Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { drizzle as drizzlePool } from "drizzle-orm/neon-serverless";
import { createRepo, type Repo } from "./repo";
import * as schema from "./schema";

let repo: Repo | undefined;

/** Lazy: DATABASE_URL is only read on first use, never at import. */
export function getRepo(): Repo {
  if (!repo) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    repo = createRepo(drizzle(neon(url), { schema }), async (work) => {
      // Interactive transactions need a WebSocket connection, scoped to this invocation.
      const pool = new Pool({ connectionString: url });
      try {
        return await drizzlePool(pool, { schema }).transaction(work);
      } finally {
        await pool.end();
      }
    });
  }
  return repo;
}
