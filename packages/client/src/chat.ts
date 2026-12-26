import type { FeedUpdateItem } from "./api";

export const MASTER_AGENT_ID = "watchx_master";

export function masterThreadId(userId: string): string {
  return `user:${userId}`;
}

// PiHarness already stores the conversation in the user's Durable Object, so send only the newest message.
export function latestUserMessageFilter<T>(messages: T[]): T[] {
  return messages.length > 0 ? messages.slice(-1) : messages;
}

export const TOOL_LABELS: Record<string, string> = {
  list_topics: "查看主题列表",
  find_similar_topics: "查重比对",
  get_topic_detail: "读取主题详情",
  get_recent_updates: "查看近期简报",
  web_search: "网络调研",
  web_fetch: "读取网页正文",
  twitter_search: "X/Twitter 检索",
  propose_topic_action: "生成变更提案",
  confirm_topic_proposal: "执行主题变更",
  pause_or_resume_topic: "调整运行状态",
  trigger_topic_run: "触发立即巡检",
};

export const CHAT_SUGGESTIONS = [
  { title: "追踪 NVIDIA 与 AI 芯片管制", message: "帮我持续关注 NVIDIA 和美国 AI 芯片出口管制的最新进展" },
  { title: "每天盯 OpenAI / Anthropic 发布", message: "每天盯一下 OpenAI 和 Anthropic 最新的 API 或模型发布" },
  { title: "跟踪 Cloudflare Agents 更新", message: "帮我跟踪 Cloudflare Agents 和 Pi Durable 的版本更新" },
];

export const CHAT_DISCLAIMER = "WatchX 主助手会自动查重并做轻量调研，所有主题变更均需你确认后执行。";

export const ASK_SUGGESTIONS = ["这条动态意味着什么？", "接下来我该重点关注什么？", "调整这个主题的追踪规则"];

/** The message sent to the master agent when someone asks about one update. */
export function updateQuestion(item: FeedUpdateItem, question: string): string {
  return `关于主题「${item.topicTitle ?? "未命名主题"}」的动态「${item.title}」（主题 ID：${item.topicId}，动态 ID：${item.id}）：${question.trim()}`;
}

export function greeting(now: Date = new Date()): string {
  const hour = now.getHours();
  if (hour < 5) return "夜深了";
  if (hour < 12) return "早上好";
  if (hour < 18) return "下午好";
  return "晚上好";
}

export function summarizeToolParameters(name: string, params: unknown): string | null {
  if (!params || typeof params !== "object") return null;
  const obj = params as Record<string, unknown>;
  if (name === "web_search" && typeof obj.query === "string" && obj.query.trim()) {
    return obj.query.trim();
  }
  if (name === "twitter_search") {
    if (typeof obj.handle === "string" && obj.handle.trim()) {
      const clean = obj.handle.trim().replace(/^@+/, "");
      return `@${clean}`;
    }
    if (typeof obj.query === "string" && obj.query.trim()) {
      return obj.query.trim();
    }
    if (typeof obj.tweetId === "string" && obj.tweetId.trim()) {
      return obj.tweetId.trim();
    }
    if (obj.mode === "trends") {
      return "热搜趋势";
    }
  }
  if (name === "find_similar_topics" && typeof obj.query === "string" && obj.query.trim()) {
    return obj.query.trim();
  }
  if (name === "web_fetch" && Array.isArray(obj.urls) && obj.urls.length > 0) {
    return `${obj.urls.length} 个网页`;
  }
  return null;
}

export function parseProposalToolResult(raw: string | undefined): {
  proposalId?: string;
  diffSummary?: string;
  actionType?: string;
} | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      proposalId: typeof parsed.proposalId === "string" ? parsed.proposalId : undefined,
      diffSummary: typeof parsed.diffSummary === "string" ? parsed.diffSummary : undefined,
      actionType: typeof parsed.actionType === "string" ? parsed.actionType : undefined,
    };
  } catch {
    return null;
  }
}
