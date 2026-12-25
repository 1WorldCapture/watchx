import type { AssistantMessage } from "@earendil-works/pi-ai";
import type { EntryId, EntryRecord } from "@earendil-works/pi-durable";
import { calculateCredits, DEFAULT_RATE_CARD, type RateCard } from "@watchx/shared";

export interface ExtractedLlmUsage {
  provider: string;
  model: string;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  estimatedCredits: number;
}

/**
 * Extracts aggregate LLM token usage from newly appended assistant entries after `afterEntryId`.
 */
export function extractLlmUsageFromEntries(
  entries: readonly EntryRecord[],
  afterEntryId?: EntryId | string,
  rateCard: RateCard = DEFAULT_RATE_CARD,
): ExtractedLlmUsage | null {
  let startIndex = 0;
  if (afterEntryId !== undefined) {
    const target = String(afterEntryId);
    const idx = entries.findIndex((e) => String(e.id) === target);
    if (idx >= 0) {
      startIndex = idx + 1;
    }
  }

  let provider = "";
  let model = "";
  let inputTokens = 0;
  let cachedTokens = 0;
  let outputTokens = 0;
  let found = false;

  for (let i = startIndex; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry?.model) continue;
    for (const msg of entry.model) {
      if (msg.role !== "assistant") continue;
      const assistantMsg = msg as AssistantMessage;
      const usage = assistantMsg.usage;
      if (!usage) continue;
      found = true;
      provider = assistantMsg.provider || provider || "watchx-llm";
      model = assistantMsg.model || model || "default";
      // Pi reports three disjoint input buckets. WatchX's rate card expects
      // total input and discounts cache reads only (writes cost normal input).
      inputTokens += (usage.input ?? 0) + (usage.cacheRead ?? 0) + (usage.cacheWrite ?? 0);
      cachedTokens += usage.cacheRead ?? 0;
      outputTokens += usage.output ?? 0;
    }
  }

  if (!found || (inputTokens === 0 && outputTokens === 0 && cachedTokens === 0)) {
    return null;
  }

  const estimatedCredits = calculateCredits(
    {
      category: "llm",
      provider,
      modelOrTool: model,
      inputTokens,
      cachedTokens,
      outputTokens,
      toolUnits: 0,
      durationMs: 0,
    },
    rateCard,
  );

  return {
    provider,
    model,
    inputTokens,
    cachedTokens,
    outputTokens,
    estimatedCredits,
  };
}

export interface ChatTranscriptMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: number;
  toolNames?: string[];
}

/**
 * Projects raw Pi Durable transcript entries into a clean chat message list for the Web UI.
 */
export function projectChatTranscript(entries: readonly EntryRecord[]): ChatTranscriptMessage[] {
  const out: ChatTranscriptMessage[] = [];

  for (const entry of entries) {
    if (!entry.model || entry.model.length === 0) continue;
    // Skip internal app-injected entries unless explicitly user/assistant conversational messages
    if (entry.kind.startsWith("app.")) continue;

    const entryId = String(entry.id);

    for (const msg of entry.model) {
      if (msg.role === "user") {
        const text =
          typeof msg.content === "string"
            ? msg.content
            : msg.content
                .filter((part) => part.type === "text")
                .map((part) => part.text)
                .join("\n")
                .trim();
        if (text) {
          out.push({
            id: entryId,
            role: "user",
            text,
            timestamp: msg.timestamp ?? Date.now(),
          });
        }
      } else if (msg.role === "assistant") {
        const assistantMsg = msg as AssistantMessage;
        const text = assistantMsg.content
          .filter((part) => part.type === "text")
          .map((part) => part.text)
          .join("\n")
          .trim();
        const toolNames = assistantMsg.content
          .filter((part) => part.type === "toolCall")
          .map((part) => part.name);

        if (text) {
          out.push({
            id: entryId,
            role: "assistant",
            text,
            timestamp: assistantMsg.timestamp ?? Date.now(),
            toolNames: toolNames.length > 0 ? toolNames : undefined,
          });
        }
      }
    }
  }

  return out;
}
