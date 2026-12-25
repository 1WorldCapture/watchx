import type {
  ProposalActionType,
  RegistrationMode,
  RuntimeConfigResponse,
  TestLlmConfigRequest,
  TestLlmConfigResponse,
  TopicPortfolioItem,
  TopicProposalPayload,
  TopicSpec,
  TopicStatus,
  UpdateImportance,
  UpdateRuntimeConfigRequest,
  UpdateSource,
  UserProfile,
} from "@watchx/shared";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: number;
  toolNames?: string[];
}

export interface TopicProposalItem {
  id: string;
  userId: string;
  actionType: ProposalActionType;
  payload: TopicProposalPayload;
  diffSummary: string;
  status: "pending" | "confirmed" | "rejected" | "expired";
  createdAt: string;
  resolvedAt: string | null;
}

export interface ChatHistoryResponse {
  messages: ChatMessage[];
  pendingProposals: TopicProposalItem[];
  llmConfigured: boolean;
}

export interface SendChatResponse {
  reply: string;
  status: "done" | "unanswered";
  reason?: string;
  messages: ChatMessage[];
  pendingProposals: TopicProposalItem[];
}

export interface FeedUpdateItem {
  id: string;
  topicId: string;
  topicTitle?: string;
  runId: string | null;
  title: string;
  summaryMd: string;
  importance: UpdateImportance;
  sources: UpdateSource[];
  isRead: boolean;
  createdAt: string;
}

export interface AgentRunItem {
  id: string;
  topicId: string | null;
  agentType: "master" | "topic";
  status: "queued" | "running" | "succeeded" | "failed" | "aborted";
  startedAt: string;
  finishedAt: string | null;
  durationMs: number;
  hasNewUpdate: boolean;
  errorMessage: string | null;
}

export interface TopicDetailResponse {
  topic: TopicPortfolioItem;
  spec: TopicSpec | null;
  state: {
    knownSummary: string;
    seenUrlsCount: number;
    consecutiveEmptyRuns: number;
    lastCheckedAt: string | null;
  } | null;
  updates: FeedUpdateItem[];
  runs: AgentRunItem[];
}

export interface UsageSummary {
  totalCredits: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalToolUnits: number;
  totalDurationMs: number;
  eventCount: number;
}

export interface ConfirmProposalResponse {
  proposalId: string;
  actionType: ProposalActionType;
  affectedTopicIds: string[];
  summary: string;
  initialRun?: {
    topicId: string;
    runId: string;
    hasNewUpdate: boolean;
    summary: string;
  } | null;
}

export interface TriggerTopicRunResponse {
  runId: string;
  hasNewUpdate: boolean;
  summary: string;
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });

  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error ?? `请求失败 (HTTP ${res.status})`);
  }
  return data;
}

export async function fetchCurrentUser(): Promise<UserProfile | null> {
  const res = await fetch("/api/auth/me");
  if (!res.ok) return null;
  const data = (await res.json()) as { user: UserProfile };
  return data.user;
}

export async function logoutUser(): Promise<void> {
  await fetch("/api/auth/logout", { method: "POST" });
}

export async function fetchRegistrationMode(): Promise<RegistrationMode> {
  const data = await apiJson<{ mode: RegistrationMode }>("/api/auth/registration");
  return data.mode;
}

export async function joinWaitlist(email: string, note?: string): Promise<void> {
  await apiJson("/api/auth/waitlist", {
    method: "POST",
    body: JSON.stringify({ email, note }),
  });
}

export interface InviteItem {
  id: string;
  code: string;
  email: string | null;
  note: string;
  createdAt: string;
  usedAt: string | null;
  usedByEmail: string | null;
  revokedAt: string | null;
}

export interface WaitlistItem {
  id: string;
  email: string;
  note: string;
  createdAt: string;
  status: "waiting" | "invited" | "registered";
  inviteCode: string | null;
}

export async function fetchAdminSettings(): Promise<RegistrationMode> {
  const data = await apiJson<{ registrationMode: RegistrationMode }>("/api/admin/settings");
  return data.registrationMode;
}

export async function updateRegistrationMode(registrationMode: RegistrationMode): Promise<RegistrationMode> {
  const data = await apiJson<{ registrationMode: RegistrationMode }>("/api/admin/settings", {
    method: "PATCH",
    body: JSON.stringify({ registrationMode }),
  });
  return data.registrationMode;
}

export async function fetchRuntimeConfig(): Promise<RuntimeConfigResponse> {
  return apiJson<RuntimeConfigResponse>("/api/admin/runtime-config");
}

export async function updateRuntimeConfig(
  patch: UpdateRuntimeConfigRequest,
): Promise<RuntimeConfigResponse> {
  return apiJson<RuntimeConfigResponse>("/api/admin/runtime-config", {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export async function testLlmConfig(
  input: TestLlmConfigRequest = {},
): Promise<TestLlmConfigResponse> {
  return apiJson<TestLlmConfigResponse>("/api/admin/runtime-config/test-llm", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function fetchInvites(): Promise<InviteItem[]> {
  const data = await apiJson<{ invites: InviteItem[] }>("/api/admin/invites");
  return data.invites;
}

export async function createInvite(input: { email?: string; note?: string }): Promise<InviteItem> {
  const data = await apiJson<{ invite: InviteItem }>("/api/admin/invites", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return data.invite;
}

export async function revokeInvite(inviteId: string): Promise<void> {
  await apiJson(`/api/admin/invites/${encodeURIComponent(inviteId)}`, { method: "DELETE" });
}

export async function fetchWaitlist(): Promise<WaitlistItem[]> {
  const data = await apiJson<{ entries: WaitlistItem[] }>("/api/admin/waitlist");
  return data.entries;
}

export function inviteLink(code: string): string {
  return `${window.location.origin}/?invite=${encodeURIComponent(code)}`;
}

export async function fetchChatHistory(): Promise<ChatHistoryResponse> {
  return apiJson<ChatHistoryResponse>("/api/chat/history");
}

export async function sendChatMessage(
  message: string,
  requestId?: string,
): Promise<SendChatResponse> {
  return apiJson<SendChatResponse>("/api/chat/messages", {
    method: "POST",
    body: JSON.stringify({ message, requestId }),
  });
}

export async function fetchTopics(): Promise<TopicPortfolioItem[]> {
  const data = await apiJson<{ topics: TopicPortfolioItem[] }>("/api/topics");
  return data.topics;
}

export async function fetchTopicDetail(topicId: string): Promise<TopicDetailResponse> {
  return apiJson<TopicDetailResponse>(`/api/topics/${encodeURIComponent(topicId)}`);
}

export async function confirmTopicProposal(
  proposalId: string,
  options: { runNow?: boolean } = {},
): Promise<ConfirmProposalResponse> {
  return apiJson<ConfirmProposalResponse>(
    `/api/topics/proposals/${encodeURIComponent(proposalId)}/confirm`,
    {
      method: "POST",
      body: JSON.stringify({ runNow: Boolean(options.runNow) }),
    },
  );
}

export async function rejectTopicProposal(proposalId: string): Promise<void> {
  await apiJson(`/api/topics/proposals/${encodeURIComponent(proposalId)}/reject`, {
    method: "POST",
  });
}

export async function updateTopicStatus(
  topicId: string,
  status: Extract<TopicStatus, "active" | "paused" | "archived">,
): Promise<TopicPortfolioItem> {
  const data = await apiJson<{ topic: TopicPortfolioItem }>(
    `/api/topics/${encodeURIComponent(topicId)}/status`,
    {
      method: "PATCH",
      body: JSON.stringify({ status }),
    },
  );
  return data.topic;
}

export async function triggerTopicRun(topicId: string): Promise<TriggerTopicRunResponse> {
  return apiJson<TriggerTopicRunResponse>(
    `/api/topics/${encodeURIComponent(topicId)}/run`,
    {
      method: "POST",
    },
  );
}

export async function fetchFeedUpdates(): Promise<FeedUpdateItem[]> {
  const data = await apiJson<{ updates: FeedUpdateItem[] }>("/api/updates");
  return data.updates;
}

export async function markUpdateAsRead(updateId: string): Promise<void> {
  await apiJson(`/api/updates/${encodeURIComponent(updateId)}/read`, {
    method: "PATCH",
  });
}

export async function fetchUsageSummary(): Promise<UsageSummary> {
  const data = await apiJson<{ usage: UsageSummary }>("/api/usage/summary");
  return data.usage;
}

/** "刚刚" / "12 分钟前" / "3 小时前" / "昨天 14:50"; dates older than 7 days show as "12月18日". */
export function formatRelativeTime(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  const diffMinutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (diffMinutes < 1) return "刚刚";
  if (diffMinutes < 60) return `${diffMinutes} 分钟前`;
  if (diffMinutes < 24 * 60) return `${Math.floor(diffMinutes / 60)} 小时前`;

  const hhmm = date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayDiff = Math.ceil((startOfToday - date.getTime()) / 86_400_000);
  if (dayDiff <= 1) return `昨天 ${hhmm}`;
  if (dayDiff < 7) return `${dayDiff} 天前`;
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

export function formatCadence(minutes: number): string {
  if (minutes < 60) return `每 ${minutes} 分钟`;
  if (minutes % 1440 === 0) {
    const days = minutes / 1440;
    return days === 1 ? "每天" : `每 ${days} 天`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours === 1 ? "每小时" : `每 ${hours} 小时`;
  }
  return `每 ${minutes} 分钟`;
}
