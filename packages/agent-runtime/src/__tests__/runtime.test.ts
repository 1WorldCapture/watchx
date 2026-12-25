import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createRegistry, type EntryRecord, Harness, MemoryStorage } from "@earendil-works/pi-durable";
import { describe, expect, it, vi } from "vitest";
import { createMasterExtension, MASTER_EXTENSION_NAME } from "../extensions/master-extension.js";
import {
  buildTopicCheckPrompt,
  createTopicExtension,
  TOPIC_EXTENSION_NAME,
} from "../extensions/topic-extension.js";
import {
  applyOpenAICompatibleConfig,
  createOpenAICompatibleModels,
  WATCHX_LLM_PROVIDER_ID,
} from "../llm/openai-compatible.js";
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

  it("hot-reloads provider URL, API key, and models in-place on the same MutableModels instance", async () => {
    const bundle = createOpenAICompatibleModels({});
    const modelsRef = bundle.models;
    expect(bundle.configured).toBe(false);

    applyOpenAICompatibleConfig(bundle, {
      baseUrl: "https://runtime-a.example/v1/",
      apiKey: "sk-runtime-a",
      model: "model-a",
    });
    expect(bundle.models).toBe(modelsRef);
    expect(bundle.configured).toBe(true);
    expect(bundle.models.getModel(WATCHX_LLM_PROVIDER_ID, "model-a")?.baseUrl).toBe(
      "https://runtime-a.example/v1",
    );
    expect((await bundle.models.getAuth(WATCHX_LLM_PROVIDER_ID))?.auth).toEqual({
      apiKey: "sk-runtime-a",
      baseUrl: "https://runtime-a.example/v1",
    });

    applyOpenAICompatibleConfig(bundle, {
      baseUrl: "https://runtime-b.example/v1",
      apiKey: "sk-runtime-b",
      model: "model-b",
    });
    expect(bundle.models).toBe(modelsRef);
    expect(bundle.models.getModel(WATCHX_LLM_PROVIDER_ID, "model-a")).toBeUndefined();
    expect(bundle.models.getModel(WATCHX_LLM_PROVIDER_ID, "model-b")?.baseUrl).toBe(
      "https://runtime-b.example/v1",
    );
    expect((await bundle.models.getAuth(WATCHX_LLM_PROVIDER_ID))?.auth).toEqual({
      apiKey: "sk-runtime-b",
      baseUrl: "https://runtime-b.example/v1",
    });

    applyOpenAICompatibleConfig(bundle, {});
    expect(bundle.configured).toBe(false);
    expect(bundle.defaultModel).toBeUndefined();
    expect(bundle.models.getProvider(WATCHX_LLM_PROVIDER_ID)).toBeUndefined();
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
    const masterToolNames = snapshot.extension(MASTER_EXTENSION_NAME)?.tools?.map((t) => t.name);
    const topicToolNames = snapshot.extension(TOPIC_EXTENSION_NAME)?.tools?.map((t) => t.name);

    expect(masterToolNames).toContain("propose_topic_action");
    expect(masterToolNames).toContain("twitter_search");
    expect(topicToolNames).toContain("complete_topic_check");
    expect(topicToolNames).toContain("twitter_search");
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
            input: 900,
            output: 300,
            cacheRead: 500,
            cacheWrite: 100,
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

describe("createWebTools per-run budget guard", () => {
  it("enforces maxSearches and resets when runKey changes", async () => {
    const searchMock = vi.fn(async (req: { query: string }) => ({
      provider: "mock",
      query: req.query,
      results: [{ position: 1, title: "T", url: "https://example.com", snippet: "S" }],
    }));
    const fetchMock = vi.fn(async () => ({ provider: "mock", results: [], errors: [] }));
    let currentRun = "run-1";

    const [webSearch] = (await import("../tools/web-tools.js")).createWebTools({
      getToolRouter: () => ({ search: searchMock, fetch: fetchMock }) as never,
      budget: {
        getRunKey: () => currentRun,
        maxSearches: 2,
        maxFetches: 1,
        exhaustedInstruction: "Call complete_topic_check now.",
      },
    });

    const ctx = { abortSignal: new AbortController().signal } as never;
    const r1 = await webSearch.execute({ query: "q1" }, {} as never, ctx);
    const r2 = await webSearch.execute({ query: "q2" }, {} as never, ctx);
    const r3 = await webSearch.execute({ query: "q3" }, {} as never, ctx);

    expect(searchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse((r1.output?.[0] as { text: string }).text).budgetRemaining).toBe(1);
    expect(JSON.parse((r2.output?.[0] as { text: string }).text).budgetRemaining).toBe(0);
    const blocked = JSON.parse((r3.output?.[0] as { text: string }).text);
    expect(blocked.budgetReached).toBe(true);
    expect(blocked.instruction).toBe("Call complete_topic_check now.");

    currentRun = "run-2";
    await webSearch.execute({ query: "q4" }, {} as never, ctx);
    expect(searchMock).toHaveBeenCalledTimes(3);
  });
});

describe("createTwitterTools execution & per-run budget guard", () => {
  it("delegates to ToolRouter.twitter, enforces maxCalls, and resets when runKey changes", async () => {
    const twitterMock = vi.fn(async (req: { mode?: string; handle?: string; query?: string }) => ({
      provider: "fxtwitter",
      mode: req.mode ?? "user_statuses",
      handle: req.handle,
      query: req.query,
      statuses: [
        {
          id: "2135793003688288338",
          url: "https://x.com/OpenAI/status/2135793003688288338",
          text: "Introducing GPT-Ada",
          createdAt: "Wed Dec 23 17:41:47 +0000 2026",
          likes: 1000,
          reposts: 200,
          views: 50000,
          author: {
            screenName: "OpenAI",
            name: "OpenAI",
            url: "https://x.com/OpenAI",
            followers: 5771657,
            verified: true,
          },
        },
      ],
      usageUnits: 1,
      durationMs: 90,
      cached: false,
    }));

    let currentRun = "run-a";
    const [twitterSearch] = (await import("../tools/twitter-tools.js")).createTwitterTools({
      getToolRouter: () => ({ twitter: twitterMock }) as never,
      budget: {
        getRunKey: () => currentRun,
        maxCalls: 2,
        exhaustedInstruction: "Finish topic check now.",
      },
    });

    const ctx = { abortSignal: new AbortController().signal } as never;
    const r1 = await twitterSearch.execute({ mode: "user_statuses", handle: "OpenAI" }, {} as never, ctx);
    const r2 = await twitterSearch.execute({ mode: "search", query: "GPT-Ada" }, {} as never, ctx);
    const r3 = await twitterSearch.execute({ mode: "trends" }, {} as never, ctx);

    expect(twitterMock).toHaveBeenCalledTimes(2);
    const parsed1 = JSON.parse((r1.output?.[0] as { text: string }).text);
    expect(parsed1.budgetRemaining).toBe(1);
    expect(parsed1.statuses[0]).toMatchObject({
      id: "2135793003688288338",
      author: { screenName: "OpenAI" },
      metrics: { likes: 1000, reposts: 200, views: 50000 },
    });

    const parsed2 = JSON.parse((r2.output?.[0] as { text: string }).text);
    expect(parsed2.budgetRemaining).toBe(0);

    const blocked = JSON.parse((r3.output?.[0] as { text: string }).text);
    expect(blocked.budgetReached).toBe(true);
    expect(blocked.capability).toBe("twitter");
    expect(blocked.instruction).toBe("Finish topic check now.");

    currentRun = "run-b";
    await twitterSearch.execute({ mode: "trends" }, {} as never, ctx);
    expect(twitterMock).toHaveBeenCalledTimes(3);
  });
});

describe("AG-UI projection & AgUiLiveStreamTracker", () => {
  it("projects user, assistant tool calls, and tool results into AG-UI messages", async () => {
    const { projectEntriesToAgUiMessages } = await import("../ag-ui/project-agui.js");
    const entries = [
      {
        id: "e1",
        conversationId: "1",
        kind: "pi.user",
        createdAt: 1000,
        model: [{ role: "user", content: "Track NVIDIA" }],
      },
      {
        id: "e2",
        conversationId: "1",
        kind: "pi.assistant",
        createdAt: 1100,
        model: [
          {
            role: "assistant",
            content: [
              { type: "text", text: "Let me check your topics." },
              { type: "toolCall", id: "call-1", name: "find_similar_topics", arguments: { query: "NVIDIA" } },
            ],
          },
        ],
      },
      {
        id: "e3",
        conversationId: "1",
        kind: "pi.tool_result",
        createdAt: 1200,
        model: [
          {
            role: "toolResult",
            toolCallId: "call-1",
            toolName: "find_similar_topics",
            content: [{ type: "text", text: "[]" }],
          },
        ],
      },
    ] as unknown as EntryRecord[];

    const projected = projectEntriesToAgUiMessages(entries);
    expect(projected).toHaveLength(3);
    expect(projected[0]).toMatchObject({ role: "user", content: "Track NVIDIA" });
    expect(projected[1]).toMatchObject({
      role: "assistant",
      content: "Let me check your topics.",
      toolCalls: [
        {
          id: "call-1",
          type: "function",
          function: { name: "find_similar_topics", arguments: '{"query":"NVIDIA"}' },
        },
      ],
    });
    expect(projected[2]).toMatchObject({
      role: "tool",
      toolCallId: "call-1",
      content: "[]",
    });
  });

  it("streams incremental text deltas and tool lifecycles without duplication", async () => {
    const { AgUiLiveStreamTracker } = await import("../ag-ui/project-agui.js");
    const { EventType } = await import("@ag-ui/core");

    const tracker = new AgUiLiveStreamTracker("run-42", []);

    // Partial chunk 1
    const ev1 = tracker.ingestView({
      conversation: {} as never,
      entries: [],
      docs: {
        "pi.live": {
          run: { taskId: "t1", inputs: [], turns: 0 },
          generation: {
            attempt: 1,
            message: { role: "assistant", content: [{ type: "text", text: "Hello " }] },
          },
        },
      },
    } as never);
    expect(ev1.map((e) => e.type)).toEqual([
      EventType.TEXT_MESSAGE_START,
      EventType.TEXT_MESSAGE_CONTENT,
    ]);
    expect((ev1[1] as unknown as { delta: string }).delta).toBe("Hello ");

    // Partial chunk 2
    const ev2 = tracker.ingestView({
      conversation: {} as never,
      entries: [],
      docs: {
        "pi.live": {
          run: { taskId: "t1", inputs: [], turns: 0 },
          generation: {
            attempt: 1,
            message: { role: "assistant", content: [{ type: "text", text: "Hello world!" }] },
          },
        },
      },
    } as never);
    expect(ev2.map((e) => e.type)).toEqual([EventType.TEXT_MESSAGE_CONTENT]);
    expect((ev2[0] as unknown as { delta: string }).delta).toBe("world!");

    // Final committed entry with trailing punctuation and a tool call
    const finalEntries = [
      {
        id: "e10",
        conversationId: "1",
        kind: "pi.assistant",
        createdAt: 2000,
        model: [
          {
            role: "assistant",
            content: [
              { type: "text", text: "Hello world! Checking..." },
              { type: "toolCall", id: "tc-9", name: "web_search", arguments: { query: "AI" } },
            ],
          },
        ],
      },
      {
        id: "e11",
        conversationId: "1",
        kind: "pi.tool_result",
        createdAt: 2100,
        model: [
          {
            role: "toolResult",
            toolCallId: "tc-9",
            toolName: "web_search",
            content: [{ type: "text", text: '{"results":[]}' }],
          },
        ],
      },
    ] as unknown as EntryRecord[];

    const evFinal = tracker.flushFinal(finalEntries);
    expect(evFinal.map((e) => e.type)).toEqual([
      EventType.TEXT_MESSAGE_CONTENT,
      EventType.TEXT_MESSAGE_END,
      EventType.TOOL_CALL_START,
      EventType.TOOL_CALL_ARGS,
      EventType.TOOL_CALL_END,
      EventType.TOOL_CALL_RESULT,
    ]);
    expect((evFinal[0] as unknown as { delta: string }).delta).toBe(" Checking...");
  });
});
