import { TopicSpecSchema } from "@watchx/shared";
import { describe, expect, it } from "vitest";
import { d1FromSqlite, migratedSqlite } from "../test/d1-sqlite.js";
import { D1TopicService } from "./topic-service.js";

function seededService(db = migratedSqlite()) {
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

const proposal = {
  actionType: "create" as const,
  rationale: "Watch releases",
  diffSummary: "Add a new topic",
  proposedSpecs: [TopicSpecSchema.parse({
    title: "New topic", goal: "Track releases", keywords: ["Zebra"], updateCriteria: "New versions",
  })],
};

describe("D1TopicService proposals", () => {
  it("applies a pending proposal only once even when two confirmations overlap", async () => {
    const service = seededService();
    const { id } = await service.createProposal("u1", proposal);
    const results = await Promise.allSettled([
      service.applyProposal("u1", id),
      service.applyProposal("u1", id),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await service.listTopics("u1")).toHaveLength(3);
    expect(await service.rejectProposal("u1", id)).toBe(false);
    expect(await service.listPendingProposals("u1")).toEqual([]);
  });

  it("rolls back all writes on failure and permits a retry", async () => {
    const db = migratedSqlite();
    const service = seededService(db);
    const { id } = await service.createProposal("u1", proposal);
    db.exec(`CREATE TRIGGER simulate_failure BEFORE INSERT ON topic_states
      BEGIN SELECT RAISE(ABORT, 'state unavailable'); END`);
    await expect(service.applyProposal("u1", id)).rejects.toThrow();
    expect(await service.listTopics("u1")).toHaveLength(2);
    expect(await service.listPendingProposals("u1")).toMatchObject([{ id }]);
    db.exec("DROP TRIGGER simulate_failure");
    const { affectedTopicIds } = await service.applyProposal("u1", id);
    expect(await service.findSimilarTopics("u1", "Zebra")).toMatchObject([
      { topic: { id: affectedTopicIds[0], currentSpecVersion: 1 } },
    ]);
  });

  it("keeps one current version when competing changes read the same spec", async () => {
    const service = seededService();
    const created = await service.createProposal("u1", proposal);
    const { affectedTopicIds: [topicId] } = await service.applyProposal("u1", created.id);
    const changes = await Promise.all([90, 120].map((cadenceMinutes) => service.createProposal("u1", {
      actionType: "update_schedule", targetTopicId: topicId, cadenceMinutes,
      rationale: "Less frequent", diffSummary: "Adjust schedule",
    })));
    const results = await Promise.allSettled(changes.map((change) => service.applyProposal("u1", change.id)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const detail = await service.getTopicDetail("u1", topicId!);
    expect(detail?.topic.currentSpecVersion).toBe(2);
    expect(detail?.spec.cadenceMinutes).toBe(detail?.topic.cadenceMinutes);
    expect(await service.listPendingProposals("u1")).toHaveLength(1);
    expect(await service.getNextScheduledRunAt("u1")).toBe(detail?.topic.nextRunAt);
  });

  it("does not confirm an archive of another user's topic", async () => {
    const db = migratedSqlite();
    const service = seededService(db);
    db.exec("INSERT INTO users VALUES ('u2', 'b@example.com', 'x', 'B', '2026-01-01')");
    const { id } = await service.createProposal("u2", {
      actionType: "archive", targetTopicId: "topic-a", rationale: "Old", diffSummary: "Archive A",
    });
    await expect(service.applyProposal("u2", id)).rejects.toThrow(/not found/);
    expect(await service.listPendingProposals("u2")).toMatchObject([{ id }]);
  });
});
