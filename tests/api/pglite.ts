import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { createRepo, type Db } from "@/lib/db/repo";
import * as s from "@/lib/db/schema";

/** A fresh in-memory database with every migration applied. */
export async function freshDb() {
  const pg = new PGlite();
  for (const f of readdirSync("drizzle").filter((f) => f.endsWith(".sql")).sort())
    for (const stmt of readFileSync(`drizzle/${f}`, "utf8").split("--> statement-breakpoint")) await pg.exec(stmt);
  const db = drizzle(pg, { schema: s }) as Db & ReturnType<typeof drizzle<typeof s>>;
  return { db, repo: createRepo(db) };
}
