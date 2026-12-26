import type {
  AppliedProposalResult,
  CreateInviteRequest,
  InviteItem,
  RegistrationMode,
  RuntimeConfigResponse,
  TestLlmConfigRequest,
  TestLlmConfigResponse,
  TopicPortfolioItem,
  TopicProposalRecord,
  TopicSpec,
  TopicStatus,
  TopicUpdate,
  UpdateRuntimeConfigRequest,
  UsageSummary,
  UserProfile,
  WaitlistItem,
} from "@watchx/shared";
import { SESSION_TOKEN_HEADER } from "@watchx/shared";

export interface ChatSnapshot {
  pendingProposals: TopicProposalRecord[];
  llmConfigured: boolean;
}

export type FeedUpdateItem = TopicUpdate & { topicTitle?: string };
export type FeedFilter = "all" | "unread" | "high";
export interface FeedPage {
  updates: FeedUpdateItem[];
  nextCursor: { createdAt: string; id: string } | null;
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

export interface ConfirmProposalResponse extends AppliedProposalResult {
  initialRun: (TriggerTopicRunResponse & { topicId: string }) | null;
}

export interface TriggerTopicRunResponse {
  runId: string;
  hasNewUpdate: boolean;
  summary: string;
}

export interface ClientConfig {
  /** Origin of the WatchX web app, such as "https://watchx.example.com". Empty for same-origin requests. */
  baseUrl: string;
  /** Session token for clients without cookies, sent as a Bearer token. */
  getToken?: () => string | null | Promise<string | null>;
}

let config: ClientConfig = { baseUrl: "" };

export function configureClient(next: ClientConfig) {
  config = next;
}

export function apiUrl(path: string): string {
  return config.baseUrl + path;
}

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await config.getToken?.();
  return fetch(apiUrl(path), {
    ...init,
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });
}

export async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(path, init);
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error ?? `请求失败 (HTTP ${res.status})`);
  }
  return res.json();
}

export interface AuthResult {
  ok: boolean;
  user?: UserProfile;
  /** Returned only when the request asks for a token instead of a cookie. */
  token?: string;
  error?: string;
  code?: string;
}

export interface AuthPayload {
  email: string;
  password: string;
  displayName?: string;
  inviteCode?: string;
}

/** Signs in or registers. Clients without cookies pass `withToken` and keep the returned session token. */
export async function authenticate(
  mode: "login" | "register",
  payload: AuthPayload,
  { withToken = false }: { withToken?: boolean } = {},
): Promise<AuthResult> {
  const res = await apiFetch(`/api/auth/${mode}`, {
    method: "POST",
    headers: withToken ? { [SESSION_TOKEN_HEADER]: "1" } : {},
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as Omit<AuthResult, "ok">;
  return { ...data, ok: res.ok && Boolean(data.user) };
}

export async function fetchCurrentUser(signal: AbortSignal): Promise<UserProfile | null> {
  const res = await apiFetch("/api/auth/me", { signal });
  if (res.status === 401) return null;
  if (!res.ok) throw new Error(`无法读取登录状态 (HTTP ${res.status})`);
  const data = (await res.json()) as { user: UserProfile };
  return data.user;
}

export async function logoutUser(): Promise<void> {
  const res = await apiFetch("/api/auth/logout", { method: "POST" });
  if (!res.ok && res.status !== 401) throw new Error(`退出登录失败 (HTTP ${res.status})`);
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

export async function createInvite(input: CreateInviteRequest): Promise<InviteItem> {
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

export async function fetchChatSnapshot(signal: AbortSignal): Promise<ChatSnapshot> {
  const { pendingProposals, llmConfigured } = await apiJson<ChatSnapshot>("/api/chat/history", { signal });
  return { pendingProposals, llmConfigured };
}

export async function fetchTopics(signal: AbortSignal): Promise<TopicPortfolioItem[]> {
  const data = await apiJson<{ topics: TopicPortfolioItem[] }>("/api/topics", { signal });
  return data.topics;
}

export async function fetchTopicDetail(topicId: string, signal: AbortSignal): Promise<TopicDetailResponse> {
  return apiJson<TopicDetailResponse>(`/api/topics/${encodeURIComponent(topicId)}`, { signal });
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

export async function fetchFeedUpdates(filter: FeedFilter, cursor: FeedPage["nextCursor"], signal: AbortSignal) {
  const params = new URLSearchParams(cursor ?? {});
  if (filter !== "all") params.set("filter", filter);
  return apiJson<FeedPage>(`/api/updates${params.size ? `?${params}` : ""}`, { signal });
}

export async function markUpdateAsRead(updateId: string): Promise<void> {
  await apiJson(`/api/updates/${encodeURIComponent(updateId)}/read`, {
    method: "PATCH",
  });
}

export async function fetchUsageSummary(signal: AbortSignal): Promise<UsageSummary> {
  const data = await apiJson<{ usage: UsageSummary }>("/api/usage/summary", { signal });
  return data.usage;
}
