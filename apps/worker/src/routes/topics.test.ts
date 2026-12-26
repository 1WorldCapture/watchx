import { expect, it } from "vitest";
import { sha256Hex } from "../auth/crypto.js";
import type { Env } from "../env.js";
import { d1FromSqlite, migratedSqlite } from "../test/d1-sqlite.js";
import { feedRoutes } from "./topics.js";

it("pages through simultaneous updates and filters across the entire timeline", async () => {
  const db = migratedSqlite();
  const env = { DB: d1FromSqlite(db) } as Env;
  const stamp = "2026-01-01T00:00:00.000Z";
  db.prepare("INSERT INTO users (id,email,password_hash,display_name,created_at) VALUES ('u','a@example.org','-','A',?)").run(stamp);
  db.prepare("INSERT INTO auth_sessions (id,user_id,token_hash,expires_at,created_at) VALUES ('s','u',?,'2099-01-01',?)")
    .run(await sha256Hex("test"), stamp);
  db.prepare("INSERT INTO topics (id,user_id,title,summary,cadence_minutes,created_at,updated_at) VALUES ('t','u','News','',60,?,?)")
    .run(stamp, stamp);
  const insert = db.prepare(`INSERT INTO updates (id,user_id,topic_id,title,summary_md,created_at,importance,is_read)
    VALUES (?,'u','t','Title','Brief',?,?,?)`);
  for (let i = 0; i < 52; i++) {
    insert.run(String(i).padStart(2, "0"), stamp, i === 1 ? "high" : "medium", i === 0 ? 0 : 1);
  }

  async function page(query = "") {
    const response = await feedRoutes.request(`/updates?${query}`, { headers: { cookie: "watchx_session=test" } }, env);
    expect(response.status).toBe(200);
    const data = await response.json() as { updates: { id: string }[]; nextCursor: { id: string; createdAt: string } | null };
    return { ids: data.updates.map((row) => row.id), cursor: data.nextCursor };
  }

  const first = await page();
  expect(first.ids).toEqual(Array.from({ length: 50 }, (_, i) => String(51 - i).padStart(2, "0")));
  insert.run("52", stamp, "medium", 1);
  expect(await page(new URLSearchParams(first.cursor!).toString())).toEqual({ ids: ["01", "00"], cursor: null });
  expect((await page("filter=unread")).ids).toEqual(["00"]);
  expect((await page("filter=high")).ids).toEqual(["01"]);
});
