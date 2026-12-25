import { afterEach, expect, it, vi } from "vitest";
import { d1FromSqlite, migratedSqlite } from "../test/d1-sqlite.js";
import { D1UsageService } from "./usage-service.js";

afterEach(() => { vi.useRealTimers(); });

it("counts elapsed runtime once across tool, legacy LLM and repeated completion events", async () => {
  const db = migratedSqlite();
  db.exec(`
    INSERT INTO users VALUES ('u1', 'a@example.com', 'x', 'A', '2026-01-01');
    INSERT INTO users VALUES ('u2', 'b@example.com', 'x', 'B', '2026-01-01');
    INSERT INTO usage_events (id, user_id, category, provider, model_or_tool, duration_ms, created_at) VALUES
      ('1', 'u1', 'tool', 'tinyfish', 'fetch', 800, '2026-01-01'),
      ('2', 'u1', 'llm', 'demo', 'demo', 1900, '2026-01-01'),
      ('3', 'u2', 'runtime', 'cloudflare-do', 'topic-agent', 6000, '2026-01-01');
  `);
  const service = new D1UsageService(d1FromSqlite(db));
  vi.useFakeTimers();
  const run = await service.startRun("u1", null);
  vi.advanceTimersByTime(2500);
  await service.finishRun(run, { status: "done" }, {
    provider: "demo", model: "example", inputTokens: 1500, cachedTokens: 500,
    outputTokens: 300, estimatedCredits: 1.15,
  });
  await service.failRun(run, new Error("late disconnect"));
  expect(await service.getSummary("u1")).toEqual({
    totalDurationMs: 2500, totalInputTokens: 1500, totalOutputTokens: 300,
    totalCredits: 1.2, eventCount: 4, totalToolUnits: 0,
  });
  expect(db.prepare("SELECT status FROM agent_runs").get()?.status).toBe("succeeded");
});
