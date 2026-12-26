import { type Message, useAgent, useCopilotKit } from "@copilotkit/react-native/headless";
import {
  CHAT_DISCLAIMER, CHAT_SUGGESTIONS, greeting, MASTER_AGENT_ID, masterThreadId, parseProposalToolResult,
  summarizeToolParameters, TOOL_LABELS, useWorkspaceData,
} from "@watchx/client";
import type { TopicProposalRecord } from "@watchx/shared";
import { router } from "expo-router";
import { ArrowLeft, Check } from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ChatMarkdown } from "@/components/brief-markdown";
import { Composer } from "@/components/composer";
import { ProposalCard } from "@/components/proposal-card";
import { color } from "@/components/ui";
import { useHandoff } from "@/lib/handoff";
import { useUser } from "@/lib/session";

type ToolCall = { id: string; function: { name: string; arguments: string } };

function messageText(message: Message): string {
  const content = (message as { content?: unknown }).content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((part) => (part as { text?: string }).text ?? "").join("");
  return "";
}

function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function ChatScreen() {
  const user = useUser();
  const insets = useSafeAreaInsets();
  const data = useWorkspaceData(null, "all");
  const { syncProposals, onRunFinished, confirmProposal, rejectProposal, pendingProposals } = data;
  const { agent, isReady } = useAgent({ agentId: MASTER_AGENT_ID });
  const { copilotkit } = useCopilotKit();
  // Same object; pnpm installs @ag-ui/client once per zod peer, so its type is declared twice.
  const coreAgent = agent as unknown as Parameters<typeof copilotkit.runAgent>[0]["agent"];
  const { prompt, setPrompt } = useHandoff();
  const [connected, setConnected] = useState(false);
  const [input, setInput] = useState("");
  const [runError, setRunError] = useState<string | null>(null);

  // Load the saved conversation and pending proposals from the user's workspace.
  useEffect(() => {
    if (!isReady) return;
    agent.threadId = masterThreadId(user.id);
    let cancelled = false;
    copilotkit.connectAgent({ agent: coreAgent })
      .catch((error: unknown) => console.warn("[watchx] connect failed", error))
      .finally(() => { if (!cancelled) setConnected(true); });
    return () => { cancelled = true; };
  }, [agent, coreAgent, copilotkit, isReady, user.id]);

  useEffect(() => {
    if (!isReady) return;
    const subscription = agent.subscribe({
      onStateChanged: ({ state }) => {
        const snapshot = state as { pendingProposals?: TopicProposalRecord[]; llmConfigured?: boolean } | undefined;
        if (Array.isArray(snapshot?.pendingProposals)) syncProposals(snapshot.pendingProposals, snapshot.llmConfigured);
      },
      onRunFinalized: () => { onRunFinished(); },
      onRunErrorEvent: ({ event }) => { setRunError(`主助手回复失败：${event.message || "请稍后重试"}`); },
    });
    return () => subscription.unsubscribe();
  }, [agent, isReady, syncProposals, onRunFinished]);

  const send = useCallback(async (text: string) => {
    if (!text.trim()) return;
    if (agent.isRunning) {
      await new Promise<void>((resolve) => {
        const subscription = agent.subscribe({ onRunFinalized: () => { subscription.unsubscribe(); resolve(); } });
      });
    }
    setRunError(null);
    agent.addMessage({ id: newId(), role: "user", content: text.trim() });
    await copilotkit.runAgent({ agent: coreAgent });
  }, [agent, coreAgent, copilotkit]);

  // A question asked from an update's page.
  useEffect(() => {
    if (!connected || !prompt) return;
    setPrompt(null);
    void send(prompt).catch((error: unknown) => console.warn("[watchx] handoff failed", error));
  }, [connected, prompt, send, setPrompt]);

  // agent.messages is mutated in place as events stream in, so derive from it on every render.
  const messages = agent.messages;
  const results = new Map<string, string>();
  for (const message of messages) {
    if (message.role === "tool") results.set((message as { toolCallId: string }).toolCallId, messageText(message));
  }
  const proposalsById = new Map(pendingProposals.map((p) => [p.id, p]));
  const shownProposalIds = new Set<string>();
  for (const result of results.values()) {
    const id = parseProposalToolResult(result)?.proposalId;
    if (id) shownProposalIds.add(id);
  }
  const looseProposals = pendingProposals.filter((p) => !shownProposalIds.has(p.id));
  const visible = messages.filter((m) => m.role === "user" || m.role === "assistant").reverse();
  const running = agent.isRunning;
  const thinking = running && (visible[0]?.role === "user" || (visible[0]?.role === "assistant" && !messageText(visible[0]) && !(visible[0] as { toolCalls?: ToolCall[] }).toolCalls?.length));

  function renderToolCall(call: ToolCall) {
    const result = results.get(call.id);
    const done = result !== undefined;
    const name = call.function.name;
    if (name === "propose_topic_action" && done) {
      const parsed = parseProposalToolResult(result);
      const live = parsed?.proposalId ? proposalsById.get(parsed.proposalId) : undefined;
      if (live) return <View key={call.id} className="my-2"><ProposalCard proposal={live} onConfirm={confirmProposal} onReject={rejectProposal} /></View>;
      return (
        <View key={call.id} className="my-2 flex-row items-center gap-2 rounded-card bg-subtle px-3.5 py-2.5">
          <Check size={16} color={color.fg2} />
          <Text className="flex-1 text-body-sm text-fg-2">已处理提案{parsed?.diffSummary ? `：${parsed.diffSummary}` : ""}</Text>
        </View>
      );
    }
    let args: unknown = null;
    try { args = JSON.parse(call.function.arguments || "null"); } catch { /* still streaming */ }
    const detail = summarizeToolParameters(name, args);
    return (
      <View key={call.id} className="min-h-[26px] flex-row items-center gap-2">
        {done ? <Check size={14} color={color.fg3} /> : <ActivityIndicator size="small" color={color.fg3} />}
        <Text className={`text-body-sm font-medium ${done ? "text-fg-2" : "text-fg"}`}>
          {name === "propose_topic_action" ? "正在生成提案…" : TOOL_LABELS[name] ?? name}
        </Text>
        {detail && <Text numberOfLines={1} className="flex-1 text-body-sm text-fg-3">· {detail}</Text>}
      </View>
    );
  }

  function renderMessage(message: Message) {
    const text = messageText(message);
    if (message.role === "user") {
      return (
        <View className="my-2 max-w-[85%] self-end rounded-sheet bg-subtle px-4 py-2.5">
          <Text className="text-body text-fg">{text}</Text>
        </View>
      );
    }
    const calls = (message as { toolCalls?: ToolCall[] }).toolCalls ?? [];
    return (
      <View className="my-2 gap-1">
        {calls.map(renderToolCall)}
        {text ? <ChatMarkdown markdown={text} /> : null}
      </View>
    );
  }

  const empty = connected && visible.length === 0;
  return (
    <KeyboardAvoidingView behavior="padding" className="flex-1 bg-surface" style={{ paddingTop: insets.top }}>
      <View className="h-[52px] flex-row items-center gap-4 border-b border-line px-2">
        <Pressable onPress={() => router.back()} accessibilityLabel="返回" hitSlop={8} className="size-11 items-center justify-center rounded-full active:bg-subtle">
          <ArrowLeft size={22} color={color.fg} />
        </Pressable>
        <Text className="text-title font-semibold text-fg">主助手</Text>
      </View>
      {!data.llmConfigured && (
        <Text className="bg-warning-bg px-gutter py-2.5 text-body-sm text-warning-fg">平台模型密钥未配置，主助手暂时无法回复。请管理员在网页版管理后台配置。</Text>
      )}
      {!connected ? (
        <View className="flex-1 items-center justify-center gap-2">
          <ActivityIndicator color={color.fg3} />
          <Text className="text-body-sm text-fg-3">正在恢复主助手对话记录…</Text>
        </View>
      ) : empty && looseProposals.length === 0 ? (
        <View className="flex-1 justify-center px-6">
          <Text className="text-center text-display font-semibold text-fg">{greeting()}，{user.displayName}</Text>
          <Text className="mt-3 text-center text-body text-fg-2">
            告诉我你想持续关注的人、公司或事件。我会先查重、做一次快速调研，再给你提案，你确认后才会开始巡检。
          </Text>
        </View>
      ) : (
        <FlatList
          inverted
          data={visible}
          keyExtractor={(message) => message.id}
          renderItem={({ item }) => renderMessage(item)}
          contentContainerClassName="px-gutter py-2"
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={thinking ? (
            <View className="my-2 flex-row items-center gap-2">
              <ActivityIndicator size="small" color={color.fg3} />
              <Text className="text-body-sm text-fg-3">正在思考…</Text>
            </View>
          ) : undefined}
          ListFooterComponent={looseProposals.length > 0 ? (
            <View className="gap-3 py-2">
              {looseProposals.map((p) => <ProposalCard key={p.id} proposal={p} onConfirm={confirmProposal} onReject={rejectProposal} />)}
            </View>
          ) : undefined}
        />
      )}
      {runError && <Text className="bg-danger-bg px-gutter py-2 text-body-sm text-danger-fg">{runError}</Text>}
      {/* KeyboardAvoidingView owns its own bottom padding, so the safe area goes here, as on the update page. */}
      <View style={{ paddingBottom: insets.bottom + 8 }}>
        <Composer
          value={input}
          onChange={setInput}
          onSend={(text) => { setInput(""); void send(text).catch((error: unknown) => console.warn("[watchx] run failed", error)); }}
          placeholder="告诉我你想持续关注的人、公司或事件"
          suggestions={empty ? CHAT_SUGGESTIONS.map((s) => ({ label: s.title, message: s.message })) : []}
          running={running}
          onStop={() => copilotkit.stopAgent({ agent: coreAgent })}
          disabled={!connected}
        />
        <Text className="mt-1.5 px-gutter text-center text-caption text-fg-3">{CHAT_DISCLAIMER}</Text>
      </View>
    </KeyboardAvoidingView>
  );
}
