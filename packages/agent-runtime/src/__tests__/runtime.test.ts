import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createRegistry, type EntryRecord, Harness, MemoryStorage } from "@earendil-works/pi-durable";
import { describe, expect, it, vi } from "vitest";
import { createMasterExtension, MASTER_EXTENSION_NAME } from "../extensions/master-extension.js";
import {
  buildTopicCheckPrompt,
  createTopicExtension,
  TOPIC_EXTENSION_NAME,
} from "../extensions/topic-extension.js";
import { createOpenAICompatibleModels, WATCHX_LLM_PROVIDER_ID } from "../llm/openai-compatible.js";
import type { TopicDetailRecord, TopicRepositoryPort } from "../ports.js";
import {
  createSchedulerExtension,
  USER_TOPIC_SCHEDULER_TASK_NAME,
} from "../scheduler/topic-scheduler-task.js";
import { extractLlmUsageFromEntries, projectChatTranscript } from "../usage/extract-usage.js";

function createMockRepo(): TopicRepositoryPort {
  return {
    listTopics: vi.fn(async () => []),
    findSimilarTopics: vi.fn(async () => []),
    getTopicDetail: vi.fn(async () => null),
    getRecentUpdates: vi.fn(async () => []),
    listPendingProposals: vi.fn(async () => []),
    listOpenSignals: vi.fn(async () => []),
    createProposal: vi.fn(),
    applyProposal: vi.fn(),
    setTopicStatus: vi.fn(async () => null),
    saveTopicRunOutcome: vi.fn(async () => ({})),
    listDueActiveTopics: vi.fn(async () => []),
    getNextScheduledRunAt: vi.fn(async () => null),
  };
}

describe("createOpenAICompatibleModels", () => {
  it("marks bundle unconfigured when apiKey or model is missing", () => {
    const bundle = createOpenAICompatibleModels({ baseUrl: "https://example.com/v1" });
    expect(bundle.configured).toBe(false);
    expect(bundle.defaultModel).toBeUndefined();
  });

  it("registers openai-completions provider with custom baseUrl, apiKey, and primary/fast models", async () => {
    const bundle = createOpenAICompatibleModels({
      baseUrl: "https://gateway.example.com/v1/",
      apiKey: "sk-custom-key",
      model: "gpt-best-value",
      fastModel: "gpt-fast",
    });

    expect(bundle.configured).toBe(true);
    expect(bundle.defaultModelRef).toEqual({
      provider: WATCHX_LLM_PROVIDER_ID,
      modelId: "gpt-best-value",
    });
    expect(bundle.fastModelRef).toEqual({
      provider: WATCHX_LLM_PROVIDER_ID,
      modelId: "gpt-fast",
    });

    const primary = bundle.models.getModel(WATCHX_LLM_PROVIDER_ID, "gpt-best-value");
    expect(primary).toMatchObject({
      api: "openai-completions",
      baseUrl: "https://gateway.example.com/v1",
    });

    const auth = await bundle.models.getAuth(WATCHX_LLM_PROVIDER_ID);
    expect(auth?.auth).toEqual({
      apiKey: "sk-custom-key",
      baseUrl: "https://gateway.example.com/v1",
    });
  });
});

describe("Pi Durable extensions & Harness registration", () => {
  it("registers Master, Topic, and Scheduler extensions cleanly into a Pi Durable Harness", async () => {
    const repo = createMockRepo();
    const dummyRouter = {
      search: vi.fn(),
      fetch: vi.fn(),
    } as never;

    const masterExt = createMasterExtension({
      getUserId: () => "user-1",
      repo,
      execution: {
        triggerTopicRunNow: vi.fn(),
        syncSchedule: vi.fn(),
      },
      getToolRouter: () => dummyRouter,
    });

    const topicExt = createTopicExtension({
      getRunContext: () => ({ userId: "user-1", topicId: "topic-1", runId: "run-1" }),
      repo,
      getToolRouter: () => dummyRouter,
    });

    const scheduler = createSchedulerExtension({
      repo,
      executeTopicCheck: vi.fn(),
    });

    const registry = createRegistry();
    registry.install(masterExt);
    registry.install(topicExt);
    registry.install(scheduler.extension);

    const snapshot = registry.snapshot();
    expect(snapshot.extension(MASTER_EXTENSION_NAME)?.tools?.map((t) => t.name)).toContain(
      "propose_topic_action",
    );
    expect(snapshot.extension(TOPIC_EXTENSION_NAME)?.tools?.map((t) => t.name)).toContain(
      "complete_topic_check",
    );
    expect(snapshot.task(USER_TOPIC_SCHEDULER_TASK_NAME)).toBeDefined();

    const bundle = createOpenAICompatibleModels({
      apiKey: "sk-test",
      model: "gpt-test",
    });
    const harness = await Harness.open(
      new MemoryStorage(),
      { models: bundle.models, registry },
      BACKGROUND_CONTEXT,
    );
    await harness.close(BACKGROUND_CONTEXT);
  });
});

describe("extractLlmUsageFromEntries & projectChatTranscript", () => {
  const sampleEntries: EntryRecord[] = [
    {
      id: "e1",
      conversationId: "1",
      kind: "pi.user",
      createdAt: 1000,
      model: [{ role: "user", content: "Track NVIDIA export news", timestamp: 1000 }],
    } as unknown as EntryRecord,
    {
      id: "e2",
      conversationId: "1",
      kind: "pi.assistant",
      createdAt: 1100,
      model: [
        {
          role: "assistant",
          api: "openai-completions",
          provider: WATCHX_LLM_PROVIDER_ID,
          model: "gpt-best-value",
          stopReason: "stop",
          timestamp: 1100,
          content: [{ type: "text", text: "I checked your topics and prepared a proposal." }],
          usage: {
            input: 1500,
            output: 300,
            cacheRead: 500,
            cacheWrite: 0,
            totalTokens: 1800,
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
          },
        },
      ],
    } as unknown as EntryRecord,
    {
      id: "e3",
      conversationId: "1",
      kind: "app.topic_check",
      createdAt: 1200,
      model: [{ role: "user", content: "internal scheduled prompt", timestamp: 1200 }],
    } as unknown as EntryRecord,
  ];

  it("extracts delta token counts and converts to Credits", () => {
    const usage = extractLlmUsageFromEntries(sampleEntries, "e1");
    // uncached input: 1000 * 0.5/1k = 0.5; cached: 500 * 0.1/1k = 0.05; output: 300 * 2.0/1k = 0.6 => 1.15
    expect(usage).toEqual({
      provider: WATCHX_LLM_PROVIDER_ID,
      model: "gpt-best-value",
      inputTokens: 1500,
      cachedTokens: 500,
      outputTokens: 300,
      estimatedCredits: 1.15,
    });
  });

  it("projects conversational transcript while filtering app.* internal entries", () => {
    const projected = projectChatTranscript(sampleEntries);
    expect(projected).toHaveLength(2);
    expect(projected[0]).toMatchObject({ role: "user", text: "Track NVIDIA export news" });
    expect(projected[1]).toMatchObject({
      role: "assistant",
      text: "I checked your topics and prepared a proposal.",
    });
  });
});

describe("buildTopicCheckPrompt", () => {
  it("builds structured prompt with TopicSpec, seenUrls, and cadence-based recency", () => {
    const detail: TopicDetailRecord = {
      topic: {
        id: "t1",
        title: "OpenAI Releases",
        summary: "Track OpenAI product launches",
        status: "active",
        cadenceMinutes: 120,
        currentSpecVersion: 1,
        unreadCount: 0,
        lastRunAt: null,
        nextRunAt: null,
        updatedAt: "2026-12-25T00:00:00Z",
      },
      spec: {
        title: "OpenAI Releases",
        goal: "Track major model and API releases from OpenAI.",
        entities: ["OpenAI"],
        keywords: ["OpenAI API", "release"],
        preferredDomains: ["openai.com"],
        exclusions: ["rumors"],
        cadenceMinutes: 120,
        updateCriteria: "Official launch posts or API changelog entries.",
        enabledCapabilities: ["search", "fetch"],
      },
      state: {
        knownSummary: "Prior release summary.",
        seenUrls: ["https://openai.com/blog/old"],
        seenFingerprints: [],
        pageEtags: {},
        consecutiveEmptyRuns: 1,
        lastCheckedAt: "2026-12-24T22:00:00Z",
      },
      recentUpdates: [],
    };

    const prompt = buildTopicCheckPrompt(detail, "run-99");
    expect(prompt).toContain("runId: run-99");
    expect(prompt).toContain("recencyMinutes: 180");
    expect(prompt).toContain("https://openai.com/blog/old");
    expect(prompt).toContain("complete_topic_check");
  });
});
