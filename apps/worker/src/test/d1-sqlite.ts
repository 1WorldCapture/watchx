/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

/** Minimal D1Database over node:sqlite, covering the calls drizzle's D1 driver makes. */
export function d1FromSqlite(db: DatabaseSync): D1Database {
  const prepare = (query: string) => {
    let params: SQLInputValue[] = [];
    const statement = {
      bind(...values: SQLInputValue[]) {
        params = values;
        return statement;
      },
      execute() {
        return { results: db.prepare(query).all(...params), success: true, meta: {} };
      },
      async all() {
        return statement.execute();
      },
      async raw() {
        // Arrays, like D1: joined tables repeat column names such as `id`.
        const prepared = db.prepare(query);
        prepared.setReturnArrays(true);
        return prepared.all(...params);
      },
      async run() {
        db.prepare(query).run(...params);
        return { results: [], success: true, meta: {} };
      },
      async first() {
        return db.prepare(query).get(...params) ?? null;
      },
    };
    return statement;
  };
  async function batch(statements: ReturnType<typeof prepare>[]) {
    db.exec("BEGIN");
    try {
      const results = statements.map((statement) => statement.execute());
      db.exec("COMMIT");
      return results;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  return { prepare, batch } as unknown as D1Database;
}

/** In-memory database with every migration applied. */
export function migratedSqlite(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const dir = new URL("../../migrations/", import.meta.url);
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    db.exec(readFileSync(new URL(file, dir), "utf8"));
  }
  return db;
}
