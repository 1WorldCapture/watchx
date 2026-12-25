import {
  type AssistantMessage as AgUiAssistantMessage,
  type BaseEvent,
  EventType,
  type Message as AgUiMessage,
  type ToolCall as AgUiToolCall,
  type ToolMessage as AgUiToolMessage,
  type UserMessage as AgUiUserMessage,
} from "@ag-ui/core";
import type { AssistantMessage, ToolResultMessage } from "@earendil-works/pi-ai";
import type { ConversationView, EntryRecord, LiveState } from "@earendil-works/pi-durable";

function extractUserText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter(
      (part): part is { type: "text"; text: string } =>
        Boolean(part && typeof part === "object" && part.type === "text" && typeof part.text === "string"),
    )
    .map((part) => part.text)
    .join("\n")
    .trim();
}

function extractAssistantText(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return content
    .filter(
      (part): part is { type: "text"; text: string } =>
        Boolean(part && typeof part === "object" && part.type === "text" && typeof part.text === "string"),
    )
    .map((part) => part.text)
    .join("");
}

interface PiToolCallPart {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

function extractAssistantToolCalls(content: unknown): PiToolCallPart[] {
  if (!Array.isArray(content)) return [];
  const calls: PiToolCallPart[] = [];
  for (const part of content) {
    if (
      part &&
      typeof part === "object" &&
      part.type === "toolCall" &&
      typeof part.id === "string" &&
      part.id.length > 0 &&
      typeof part.name === "string" &&
      part.name.length > 0
    ) {
      calls.push({
        id: part.id,
        name: part.name,
        arguments:
          part.arguments && typeof part.arguments === "object"
            ? (part.arguments as Record<string, unknown>)
            : {},
      });
    }
  }
  return calls;
}

function extractToolResultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter(
      (part): part is { type: "text"; text: string } =>
        Boolean(part && typeof part === "object" && part.type === "text" && typeof part.text === "string"),
    )
    .map((part) => part.text)
    .join("\n");
}

/**
 * Projects Pi Durable transcript entries into standard AG-UI 1.0 Messages
 * (preserving user turns, assistant text + toolCalls, and tool results) for MESSAGES_SNAPSHOT hydration.
 */
export function projectEntriesToAgUiMessages(entries: readonly EntryRecord[]): AgUiMessage[] {
  const messages: AgUiMessage[] = [];

  for (const entry of entries) {
    if (!entry.model || entry.model.length === 0) continue;
    if (entry.kind.startsWith("app.")) continue;

    const entryId = String(entry.id);

    for (let i = 0; i < entry.model.length; i++) {
      const msg = entry.model[i];
      if (!msg) continue;

      if (msg.role === "user") {
        const text = extractUserText(msg.content);
        if (!text) continue;
        const userMsg: AgUiUserMessage = {
          id: i === 0 ? `user:${entryId}` : `user:${entryId}:${i}`,
          role: "user",
          content: text,
        };
        messages.push(userMsg);
      } else if (msg.role === "assistant") {
        const assistant = msg as AssistantMessage;
        const text = extractAssistantText(assistant.content).trim();
        const piCalls = extractAssistantToolCalls(assistant.content);
        const toolCalls: AgUiToolCall[] = piCalls.map((tc) => ({
          id: tc.id,
          type: "function",
          function: {
            name: tc.name,
            arguments: JSON.stringify(tc.arguments),
          },
        }));

        if (!text && toolCalls.length === 0) continue;

        const asstMsg: AgUiAssistantMessage = {
          id: i === 0 ? `asst:${entryId}` : `asst:${entryId}:${i}`,
          role: "assistant",
          ...(text ? { content: text } : {}),
          ...(toolCalls.length > 0 ? { toolCalls } : {}),
        };
        messages.push(asstMsg);
      } else if (msg.role === "toolResult") {
        const toolRes = msg as ToolResultMessage;
        if (!toolRes.toolCallId) continue;
        const toolMsg: AgUiToolMessage = {
          id: `tool:${entryId}:${toolRes.toolCallId}`,
          role: "tool",
          toolCallId: toolRes.toolCallId,
          content: extractToolResultText(toolRes.content),
        };
        messages.push(toolMsg);
      }
    }
  }

  return messages;
}

/**
 * Stateful delta emitter that converts Pi Durable `ConversationView` snapshots
 * (`entries` + `docs["pi.live"]`) into a strictly ordered stream of AG-UI 1.0 events.
 */
export class AgUiLiveStreamTracker {
  private readonly seenEntryIds: Set<string>;
  private readonly startedToolCallIds = new Set<string>();
  private readonly endedToolCallIds = new Set<string>();
  private readonly resultEmittedToolCallIds = new Set<string>();

  private messageSeq = 0;
  private activeTextMessageId: string | null = null;
  private emittedText = "";
  private activeTurnMessageId: string | null = null;

  constructor(
    private readonly runId: string,
    initialEntries: readonly EntryRecord[] = [],
  ) {
    this.seenEntryIds = new Set(initialEntries.map((e) => String(e.id)));
  }

  private ensureTurnMessageId(fallbackId?: string): string {
    if (!this.activeTurnMessageId) {
      this.activeTurnMessageId = fallbackId ?? `${this.runId}:msg:${++this.messageSeq}`;
    }
    return this.activeTurnMessageId;
  }

  private closeOpenText(events: BaseEvent[]): void {
    if (!this.activeTextMessageId) return;
    events.push({
      type: EventType.TEXT_MESSAGE_END,
      messageId: this.activeTextMessageId,
    } as BaseEvent);
    this.activeTextMessageId = null;
    this.emittedText = "";
  }

  private processEntries(entries: readonly EntryRecord[], events: BaseEvent[]): void {
    for (const entry of entries) {
      const entryId = String(entry.id);
      if (this.seenEntryIds.has(entryId)) continue;
      this.seenEntryIds.add(entryId);

      if (!entry.model || entry.model.length === 0) continue;
      if (entry.kind.startsWith("app.")) continue;

      for (const msg of entry.model) {
        if (msg.role === "assistant") {
          const assistant = msg as AssistantMessage;
          const committedText = extractAssistantText(assistant.content);
          const committedCalls = extractAssistantToolCalls(assistant.content);

          // Reconcile assistant text with any in-flight streamed partial
          if (this.activeTextMessageId) {
            if (committedText.startsWith(this.emittedText)) {
              const remainder = committedText.slice(this.emittedText.length);
              if (remainder.length > 0) {
                events.push({
                  type: EventType.TEXT_MESSAGE_CONTENT,
                  messageId: this.activeTextMessageId,
                  delta: remainder,
                } as BaseEvent);
              }
            }
            this.closeOpenText(events);
          } else if (committedText.length > 0) {
            const msgId = this.ensureTurnMessageId(`asst:${entryId}`);
            events.push(
              {
                type: EventType.TEXT_MESSAGE_START,
                messageId: msgId,
                role: "assistant",
              } as BaseEvent,
              {
                type: EventType.TEXT_MESSAGE_CONTENT,
                messageId: msgId,
                delta: committedText,
              } as BaseEvent,
              {
                type: EventType.TEXT_MESSAGE_END,
                messageId: msgId,
              } as BaseEvent,
            );
          }

          // Emit tool calls with final arguments
          if (committedCalls.length > 0) {
            const parentMessageId = this.ensureTurnMessageId(`asst:${entryId}`);
            for (const tc of committedCalls) {
              if (!this.startedToolCallIds.has(tc.id)) {
                events.push({
                  type: EventType.TOOL_CALL_START,
                  toolCallId: tc.id,
                  toolCallName: tc.name,
                  parentMessageId,
                } as BaseEvent);
                this.startedToolCallIds.add(tc.id);
              }
              if (!this.endedToolCallIds.has(tc.id)) {
                const argsJson = JSON.stringify(tc.arguments);
                if (argsJson.length > 0) {
                  events.push({
                    type: EventType.TOOL_CALL_ARGS,
                    toolCallId: tc.id,
                    delta: argsJson,
                  } as BaseEvent);
                }
                events.push({
                  type: EventType.TOOL_CALL_END,
                  toolCallId: tc.id,
                } as BaseEvent);
                this.endedToolCallIds.add(tc.id);
              }
            }
          }

          // Committed assistant turn finished; next turn gets a fresh message ID
          this.activeTurnMessageId = null;
        } else if (msg.role === "toolResult") {
          const toolRes = msg as ToolResultMessage;
          if (!toolRes.toolCallId) continue;

          // Ensure tool lifecycle events exist even if assistant entry was skipped/batched
          if (!this.startedToolCallIds.has(toolRes.toolCallId)) {
            events.push({
              type: EventType.TOOL_CALL_START,
              toolCallId: toolRes.toolCallId,
              toolCallName: toolRes.toolName || "tool",
            } as BaseEvent);
            this.startedToolCallIds.add(toolRes.toolCallId);
          }
          if (!this.endedToolCallIds.has(toolRes.toolCallId)) {
            events.push({
              type: EventType.TOOL_CALL_END,
              toolCallId: toolRes.toolCallId,
            } as BaseEvent);
            this.endedToolCallIds.add(toolRes.toolCallId);
          }

          if (!this.resultEmittedToolCallIds.has(toolRes.toolCallId)) {
            events.push({
              type: EventType.TOOL_CALL_RESULT,
              messageId: `tool:${entryId}:${toolRes.toolCallId}`,
              toolCallId: toolRes.toolCallId,
              content: extractToolResultText(toolRes.content),
              role: "tool",
            } as BaseEvent);
            this.resultEmittedToolCallIds.add(toolRes.toolCallId);
          }
        }
      }
    }
  }

  /**
   * Processes one live `ConversationView` snapshot from `session.watch()` and returns
   * any newly produced AG-UI events in strict protocol order.
   */
  ingestView(view: ConversationView): BaseEvent[] {
    const events: BaseEvent[] = [];

    // 1. Reconcile newly committed transcript entries first
    this.processEntries(view.entries, events);

    // 2. Stream live partial assistant text & emerging tool calls from `pi.live`
    const live = view.docs["pi.live"] as LiveState | undefined;
    if (!live?.run) {
      return events;
    }

    const partialMsg = live.generation?.message;
    if (partialMsg) {
      const liveText = extractAssistantText(partialMsg.content);
      if (liveText.length > 0) {
        if (!this.activeTextMessageId) {
          const msgId = this.ensureTurnMessageId();
          this.activeTextMessageId = msgId;
          this.emittedText = "";
          events.push({
            type: EventType.TEXT_MESSAGE_START,
            messageId: msgId,
            role: "assistant",
          } as BaseEvent);
        }

        if (liveText.startsWith(this.emittedText) && liveText.length > this.emittedText.length) {
          const delta = liveText.slice(this.emittedText.length);
          events.push({
            type: EventType.TEXT_MESSAGE_CONTENT,
            messageId: this.activeTextMessageId,
            delta,
          } as BaseEvent);
          this.emittedText = liveText;
        }
      }

      const liveCalls = extractAssistantToolCalls(partialMsg.content);
      for (const tc of liveCalls) {
        if (!this.startedToolCallIds.has(tc.id)) {
          const parentMessageId = this.ensureTurnMessageId();
          this.closeOpenText(events);
          events.push({
            type: EventType.TOOL_CALL_START,
            toolCallId: tc.id,
            toolCallName: tc.name,
            parentMessageId,
          } as BaseEvent);
          this.startedToolCallIds.add(tc.id);
        }
      }
    }

    if (live.tools && live.tools.length > 0) {
      for (const slot of live.tools) {
        if (slot.callId && slot.name && !this.startedToolCallIds.has(slot.callId)) {
          const parentMessageId = this.ensureTurnMessageId();
          this.closeOpenText(events);
          events.push({
            type: EventType.TOOL_CALL_START,
            toolCallId: slot.callId,
            toolCallName: slot.name,
            parentMessageId,
          } as BaseEvent);
          this.startedToolCallIds.add(slot.callId);
        }
      }
    }

    return events;
  }

  /**
   * Flushes any final committed entries and closes any open text or tool calls before RUN_FINISHED.
   */
  flushFinal(finalEntries: readonly EntryRecord[]): BaseEvent[] {
    const events: BaseEvent[] = [];
    this.processEntries(finalEntries, events);
    this.closeOpenText(events);

    for (const toolCallId of this.startedToolCallIds) {
      if (!this.endedToolCallIds.has(toolCallId)) {
        events.push({
          type: EventType.TOOL_CALL_END,
          toolCallId,
        } as BaseEvent);
        this.endedToolCallIds.add(toolCallId);
      }
    }

    return events;
  }
}
