import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { expect, it } from "vitest";
import type { Env } from "../env.js";
import { d1FromSqlite, migratedSqlite } from "../test/d1-sqlite.js";
import { watchxMcp } from "./mcp.js";

function setup() {
  const db = migratedSqlite();
  db.exec(`INSERT INTO users VALUES ('a', 'a@example.com', 'x', 'A', '2026-01-01'),
    ('b', 'b@example.com', 'x', 'B', '2026-01-01')`);
  const env = {
    DB: d1FromSqlite(db),
    USER_WORKSPACE: { getByName: () => ({ syncSchedule: async () => {} }) },
  } as unknown as Env;

  async function connect(userId: string, writable: boolean, modern = false) {
    const resource = new URL("https://watchx.example/mcp");
    const scopes = writable ? ["watchx:read", "topics:write"] : ["watchx:read"];
    const client = new Client({ name: "test", version: "1" }, {
      versionNegotiation: { mode: modern ? { pin: "2026-07-28" } : "legacy" },
    });
    await client.connect(new StreamableHTTPClientTransport(resource, {
      fetch: (url, init) => watchxMcp(env, userId).fetch(new Request(url, init), {
        authInfo: { clientId: "test", token: "test", resource, scopes },
      }),
    }));
    return client;
  }
  return { db, connect };
}

const spec = { title: "WatchX", goal: "Monitor releases", updateCriteria: "New release" };

it.each([false, true])("requires write consent and isolates versioned changes (modern: %s)", async (modern) => {
  const { connect } = setup();
  const owner = await connect("a", true, modern);
  const reader = await connect("a", false, modern);
  const other = await connect("b", true, modern);
  try {
    const create = { name: "save_topic", arguments: { spec } };
    await expect(reader.callTool(create)).rejects.toMatchObject({ requiredScope: "watchx:read topics:write" });
    expect((await owner.callTool({ name: "list_topics" })).structuredContent).toEqual({ topics: [] });
    const target = (await owner.callTool(create)).structuredContent as { topicId: string; version: number };
    expect(target).toMatchObject({ topicId: expect.any(String), version: 1 });
    const edit = { name: "save_topic", arguments: { target, spec: { ...spec, cadenceMinutes: 180 } } };
    expect((await other.callTool(edit)).isError).toBe(true);
    expect((await owner.callTool(edit)).structuredContent).toMatchObject({ version: 2 });
    expect((await owner.callTool(edit)).isError).toBe(true);
    const { topicId } = target;
    const pause = { name: "set_topic_status", arguments: { topicId, status: "paused" } };
    await expect(reader.callTool(pause)).rejects.toMatchObject({ requiredScope: "watchx:read topics:write" });
    expect((await other.callTool(pause)).isError).toBe(true);
    expect((await owner.callTool(pause)).structuredContent).toMatchObject({ topic: { nextRunAt: null } });
    const get = { name: "get_topic", arguments: { topicId } };
    expect((await other.callTool(get)).isError).toBe(true);
    expect((await reader.callTool(get)).structuredContent).toMatchObject({
      topic: { status: "paused", currentSpecVersion: 2 }, spec: { cadenceMinutes: 180 },
    });
  } finally {
    await Promise.all([owner.close(), reader.close(), other.close()]);
  }
});

it("searches saved updates within one account, using time zones and stable pages for ties", async () => {
  const { db, connect } = setup();
  db.exec(`INSERT INTO topics (id, user_id, title, summary, created_at, updated_at) VALUES
    ('a1','a','A1','','2026','2026'), ('a2','a','A2','','2026','2026'), ('b1','b','B1','','2026','2026');
    INSERT INTO updates (id, user_id, topic_id, title, summary_md, is_read, created_at) VALUES
    ('1','a','a1','50%','',0,'2026-01-01T08:00:00.000Z'),
    ('0','a','a1','50%','',0,'2026-01-01T07:59:59.999Z'),
    ('2','a','a1','News','up 50%',0,'2026-01-01T08:00:00.000Z'),
    ('3','a','a1','50x','',0,'2026-01-01T08:00:00.000Z'),
    ('4','a','a1','50%','',1,'2026-01-01T08:00:00.000Z'),
    ('5','a','a2','50%','',0,'2026-01-01T08:00:00.000Z'),
    ('6','a','a1','50%','',0,'2026-01-01T09:00:00.000Z'),
    ('7','b','b1','50%','',0,'2026-01-01T08:00:00.000Z')`);
  const client = await connect("a", false);
  try {
    const search = (args: Record<string, unknown>) => client.callTool({ name: "search_updates", arguments: args });
    const filters = { query: "50%", from: "2026-01-01T00:00:00-08:00", until: "2026-01-01T09:00:00Z", unreadOnly: true };
    expect((await search(filters)).structuredContent).toMatchObject({ updates: [{ id: "5" }, { id: "2" }, { id: "1" }] });
    const page = { ...filters, topicId: "a1", limit: 1 };
    const first = (await search(page)).structuredContent as { nextCursor: unknown };
    expect(first).toMatchObject({ updates: [{ id: "2" }] });
    expect((await search({ ...page, cursor: first.nextCursor })).structuredContent).toMatchObject({
      updates: [{ id: "1" }], nextCursor: null,
    });
    expect((await search({ topicId: "b1" })).structuredContent).toMatchObject({ updates: [] });
    expect((await search({ ...filters, from: filters.until })).isError).toBe(true);
  } finally {
    await client.close();
  }
});
