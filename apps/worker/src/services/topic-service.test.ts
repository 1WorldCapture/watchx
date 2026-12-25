import { describe, expect, it } from "vitest";
import { d1FromSqlite, migratedSqlite } from "../test/d1-sqlite.js";
import { D1TopicService } from "./topic-service.js";

function seededService() {
  const db = migratedSqlite();
  const now = new Date().toISOString();
  db.exec(`
    INSERT INTO users (id, email, password_hash, display_name, created_at) VALUES ('u1', 'a@example.com', 'x', 'A', '${now}');
    INSERT INTO topics (id, user_id, title, summary, created_at, updated_at) VALUES
      ('topic-a', 'u1', 'A', 'a', '${now}', '${now}'),
      ('topic-b', 'u1', 'B', 'b', '${now}', '${now}');
    INSERT INTO updates (id, user_id, topic_id, title, summary_md, is_read, created_at) VALUES
      ('up-1', 'u1', 'topic-a', 't', 's', 0, '${now}'),
      ('up-2', 'u1', 'topic-a', 't', 's', 0, '${now}'),
      ('up-3', 'u1', 'topic-a', 't', 's', 1, '${now}'),
      ('up-4', 'u1', 'topic-b', 't', 's', 0, '${now}');
  `);
  return new D1TopicService(d1FromSqlite(db));
}

describe("D1TopicService unread counts", () => {
  it("counts each topic's unread updates in the portfolio list", async () => {
    const topics = await seededService().listTopics("u1");
    const counts = Object.fromEntries(topics.map((t) => [t.id, t.unreadCount]));
    expect(counts).toEqual({ "topic-a": 2, "topic-b": 1 });
  });
});
