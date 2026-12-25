"use client";

import { CopilotKitProvider, type Message as AgUiMessage } from "@copilotkit/react-core/v2";
import type { TopicPortfolioItem, TopicStatus, UserProfile } from "@watchx/shared";
import {
  Activity,
  ChevronLeft,
  Clock,
  Layers,
  LogOut,
  MessageSquare,
  PanelRight,
  Radar,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  confirmTopicProposal,
  fetchChatHistory,
  fetchCurrentUser,
  fetchFeedUpdates,
  fetchTopicDetail,
  fetchTopics,
  fetchUsageSummary,
  formatCadence,
  logoutUser,
  markUpdateAsRead,
  rejectTopicProposal,
  type FeedUpdateItem,
  type TopicDetailResponse,
  type TopicProposalItem,
  triggerTopicRun,
  updateTopicStatus,
  type UsageSummary,
} from "@/lib/api";
import { AuthGate } from "./auth-gate";
import { MasterChatPane } from "./master-chat-pane";
import { TopicInspector } from "./topic-inspector";
import { UpdatesFeed } from "./updates-feed";

type ActiveView = "chat" | "topics" | "feed";

/**
 * PiHarness stores the full conversation durably inside the user's Durable Object,
 * so each AG-UI run only needs the newest user message.
 */
function latestUserMessageFilter(messages: AgUiMessage[]): AgUiMessage[] {
  return messages.length > 0 ? messages.slice(-1) : messages;
}

export function WorkspaceShell() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  const [topics, setTopics] = useState<TopicPortfolioItem[]>([]);
  const [updates, setUpdates] = useState<FeedUpdateItem[]>([]);
  const [usage, setUsage] = useState<UsageSummary | null>(null);

  const [pendingProposals, setPendingProposals] = useState<TopicProposalItem[]>([]);
  const [llmConfigured, setLlmConfigured] = useState(true);

  const [activeView, setActiveView] = useState<ActiveView>("chat");
  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(null);
  const [topicDetail, setTopicDetail] = useState<TopicDetailResponse | null>(null);
  const [loadingTopicDetail, setLoadingTopicDetail] = useState(false);

  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 4_000);
  }, []);

  const loadSelectedTopicDetail = useCallback(async (topicId: string, silent = false) => {
    if (!silent) setLoadingTopicDetail(true);
    try {
      const detail = await fetchTopicDetail(topicId);
      setTopicDetail(detail);
    } catch {
      if (!silent) setTopicDetail(null);
    } finally {
      if (!silent) setLoadingTopicDetail(false);
    }
  }, []);

  const loadWorkspaceData = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true);
    try {
      const [topicsData, updatesData, usageData, chatData] = await Promise.all([
        fetchTopics().catch(() => [] as TopicPortfolioItem[]),
        fetchFeedUpdates().catch(() => [] as FeedUpdateItem[]),
        fetchUsageSummary().catch(() => null),
        fetchChatHistory().catch(() => null),
      ]);

      setTopics(topicsData);
      setUpdates(updatesData);
      setUsage(usageData);

      if (chatData) {
        setPendingProposals(chatData.pendingProposals);
        setLlmConfigured(chatData.llmConfigured);
      }
    } finally {
      if (!silent) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      try {
        const currentUser = await fetchCurrentUser();
        if (!cancelled && currentUser) {
          setUser(currentUser);
          await loadWorkspaceData();
        }
      } finally {
        if (!cancelled) setAuthLoading(false);
      }
    }
    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [loadWorkspaceData]);

  useEffect(() => {
    if (!selectedTopicId) {
      setTopicDetail(null);
      return;
    }
    void loadSelectedTopicDetail(selectedTopicId);
  }, [selectedTopicId, loadSelectedTopicDetail]);

  // Auto-poll every 3s while the selected Topic has an active running/queued background check
  const hasActiveTopicRun = Boolean(
    topicDetail?.runs.some((r) => r.status === "running" || r.status === "queued"),
  );
  useEffect(() => {
    if (!selectedTopicId || !hasActiveTopicRun) return;
    const timer = setInterval(() => {
      void loadSelectedTopicDetail(selectedTopicId, true);
      void loadWorkspaceData(true);
    }, 3_000);
    return () => clearInterval(timer);
  }, [selectedTopicId, hasActiveTopicRun, loadSelectedTopicDetail, loadWorkspaceData]);

  const handleSyncProposals = useCallback(
    (proposals: TopicProposalItem[], configured?: boolean) => {
      setPendingProposals(proposals);
      if (typeof configured === "boolean") {
        setLlmConfigured(configured);
      }
    },
    [],
  );

  const handleMasterRunFinished = useCallback(() => {
    void Promise.all([
      fetchTopics().then(setTopics).catch(() => undefined),
      fetchUsageSummary().then(setUsage).catch(() => undefined),
    ]);
  }, []);

  async function handleLogout() {
    await logoutUser();
    setUser(null);
    setTopics([]);
    setUpdates([]);
    setUsage(null);
    setPendingProposals([]);
    setSelectedTopicId(null);
    setTopicDetail(null);
  }

  const handleConfirmProposal = useCallback(
    async (proposalId: string, runNow: boolean) => {
      const result = await confirmTopicProposal(proposalId, { runNow });
      setPendingProposals((prev) => prev.filter((p) => p.id !== proposalId));
      await loadWorkspaceData();

      if (result.affectedTopicIds[0]) {
        setSelectedTopicId(result.affectedTopicIds[0]);
        setActiveView("topics");
      }

      const runNote = result.initialRun ? ` · 首次巡检：${result.initialRun.summary}` : "";
      showToast(`${result.summary}${runNote}`);
    },
    [loadWorkspaceData, showToast],
  );

  const handleRejectProposal = useCallback(
    async (proposalId: string) => {
      await rejectTopicProposal(proposalId);
      setPendingProposals((prev) => prev.filter((p) => p.id !== proposalId));
      showToast("已取消该变更提案");
    },
    [showToast],
  );

  async function handleTriggerTopicRun(topicId: string): Promise<string> {
    const res = await triggerTopicRun(topicId);
    await Promise.all([
      loadWorkspaceData(),
      loadSelectedTopicDetail(topicId),
    ]);
    return res.summary;
  }

  async function handleChangeTopicStatus(
    topicId: string,
    status: Extract<TopicStatus, "active" | "paused" | "archived">,
  ) {
    await updateTopicStatus(topicId, status);
    await Promise.all([
      loadWorkspaceData(),
      loadSelectedTopicDetail(topicId),
    ]);
    const label = status === "active" ? "已恢复巡检" : status === "paused" ? "已暂停巡检" : "已归档";
    showToast(label);
  }

  async function handleMarkRead(updateId: string) {
    await markUpdateAsRead(updateId);
    setUpdates((prev) => prev.map((u) => (u.id === updateId ? { ...u, isRead: true } : u)));
    setTopicDetail((prev) =>
      prev
        ? {
            ...prev,
            updates: prev.updates.map((u) => (u.id === updateId ? { ...u, isRead: true } : u)),
          }
        : prev,
    );
    const topicsData = await fetchTopics().catch(() => topics);
    setTopics(topicsData);
  }

  if (authLoading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50 text-sm text-slate-500">
        正在加载 WatchX 工作台...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGate
        onAuthenticated={(u) => {
          setUser(u);
          void loadWorkspaceData();
        }}
      />
    );
  }

  const selectedTopic = topics.find((t) => t.id === selectedTopicId) ?? null;
  const totalUnread = updates.filter((u) => !u.isRead).length;
  const displayedUpdates = selectedTopic
    ? (topicDetail?.updates ?? updates.filter((u) => u.topicId === selectedTopic.id))
    : updates;

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white">
            <Radar className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900">WatchX</div>
            <div className="truncate text-[11px] text-slate-500">{user.displayName}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          title="退出登录"
          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-1 p-3">
        <button
          type="button"
          onClick={() => {
            setSelectedTopicId(null);
            setActiveView("chat");
          }}
          className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
            activeView === "chat" && !selectedTopicId
              ? "bg-slate-900 text-white"
              : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          <MessageSquare className="h-4 w-4" />
          <span>主助手对话</span>
          {pendingProposals.length > 0 && (
            <span className="ml-auto rounded-full bg-emerald-500 px-2 py-0.5 text-[10px] font-semibold text-white">
              {pendingProposals.length} 提案
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setSelectedTopicId(null);
            setActiveView("feed");
          }}
          className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
            activeView === "feed" && !selectedTopicId
              ? "bg-slate-900 text-white"
              : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          <Activity className="h-4 w-4" />
          <span>最新动态</span>
          {totalUnread > 0 && (
            <span className="ml-auto rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-semibold text-white">
              {totalUnread}
            </span>
          )}
        </button>
      </div>

      <div className="mt-1 flex items-center justify-between px-4 pb-2 text-xs font-medium tracking-wide text-slate-400 uppercase">
        <span>关注主题 ({topics.length})</span>
      </div>

      <div className="flex-1 space-y-1 overflow-y-auto px-3 pb-4">
        {topics.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-500">
            还没有追踪主题。直接在「主助手对话」里告诉我你想持续关注的人、公司或事件。
          </div>
        ) : (
          topics.map((topic) => (
            <button
              key={topic.id}
              type="button"
              onClick={() => {
                setSelectedTopicId(topic.id);
                setActiveView("topics");
              }}
              className={`w-full rounded-lg border px-3 py-2.5 text-left transition ${
                selectedTopicId === topic.id
                  ? "border-slate-900 bg-slate-50"
                  : "border-transparent hover:bg-slate-100"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-medium text-slate-900">
                  {topic.title}
                </span>
                {topic.unreadCount > 0 && (
                  <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    {topic.unreadCount}
                  </span>
                )}
              </div>
              <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500">
                <Clock className="h-3 w-3 shrink-0" />
                <span>{formatCadence(topic.cadenceMinutes)}</span>
                <span>·</span>
                <span
                  className={
                    topic.status === "active"
                      ? "text-emerald-600"
                      : topic.status === "paused"
                        ? "text-amber-600"
                        : "text-slate-400"
                  }
                >
                  {topic.status === "active"
                    ? "运行中"
                    : topic.status === "paused"
                      ? "已暂停"
                      : topic.status}
                </span>
              </div>
            </button>
          ))
        )}
      </div>

      <div className="border-t border-slate-200 px-4 py-3 text-xs text-slate-500">
        <div className="flex items-center justify-between">
          <span>估算消耗（观测中）</span>
          <span className="font-mono font-medium text-slate-800">
            {(usage?.totalCredits ?? 0).toFixed(3)} cr
          </span>
        </div>
      </div>
    </div>
  );

  const showingChat = activeView === "chat" && !selectedTopic;

  return (
    <CopilotKitProvider
      runtimeUrl="/api/copilotkit"
      agentId="watchx_master"
      credentials="include"
      messageFilter={latestUserMessageFilter}
      enableInspector={false}
    >
      <div className="flex h-dvh w-full overflow-hidden bg-slate-50">
        {/* Desktop (>=1024px) & Tablet (>=768px) Left Navigation / Topics Column */}
        <aside className="hidden w-72 shrink-0 border-r border-slate-200 bg-white md:block">
          {sidebarContent}
        </aside>

        {/* Center Primary Pane (Mobile full-width / Tablet right / Desktop middle) */}
        <main className="flex min-w-0 flex-1 flex-col bg-white pb-16 md:pb-0">
          <header className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <div className="flex min-w-0 items-center gap-2">
              {selectedTopic && (
                <button
                  type="button"
                  onClick={() => setSelectedTopicId(null)}
                  className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 md:hidden"
                  aria-label="返回主题列表"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
              )}
              <Sparkles className="h-4 w-4 shrink-0 text-slate-700" />
              <h2 className="truncate text-sm font-semibold text-slate-900">
                {selectedTopic
                  ? selectedTopic.title
                  : activeView === "feed"
                    ? "全部主题最新进展"
                    : activeView === "topics"
                      ? "我的关注主题"
                      : "WatchX 主助手"}
              </h2>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={refreshing}
                onClick={() => {
                  void loadWorkspaceData();
                  if (selectedTopicId) void loadSelectedTopicDetail(selectedTopicId);
                }}
                title="刷新数据"
                className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
              </button>

              <button
                type="button"
                onClick={() => setInspectorOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 lg:hidden"
              >
                <PanelRight className="h-3.5 w-3.5" />
                详情
              </button>
            </div>
          </header>

          {toast && (
            <div className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-800">
              {toast}
            </div>
          )}

          {/* Master Chat Pane stays mounted so active AG-UI streams persist across tab switches */}
          <div
            className={
              showingChat
                ? "min-h-0 flex-1 overflow-hidden p-3 sm:p-5"
                : "hidden"
            }
          >
            <MasterChatPane
              userId={user.id}
              displayName={user.displayName}
              pendingProposals={pendingProposals}
              llmConfigured={llmConfigured}
              onSyncProposals={handleSyncProposals}
              onRunFinished={handleMasterRunFinished}
              onConfirmProposal={handleConfirmProposal}
              onRejectProposal={handleRejectProposal}
            />
          </div>

          {!showingChat && (
            <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
              {activeView === "topics" && !selectedTopic ? (
                <div className="space-y-2.5">
                  {topics.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-8 text-center text-sm text-slate-500">
                      暂无关注主题，去「对话」标签页告诉主助手你想追踪的内容。
                    </div>
                  ) : (
                    topics.map((topic) => (
                      <button
                        key={topic.id}
                        type="button"
                        onClick={() => setSelectedTopicId(topic.id)}
                        className="w-full rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:border-slate-400"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">{topic.title}</span>
                          {topic.unreadCount > 0 && (
                            <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[11px] font-semibold text-white">
                              {topic.unreadCount} 未读
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-slate-600">{topic.summary}</p>
                        <div className="mt-2 text-[11px] text-slate-400">
                          {formatCadence(topic.cadenceMinutes)} · {topic.status} · v
                          {topic.currentSpecVersion}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              ) : (
                <UpdatesFeed
                  updates={displayedUpdates}
                  selectedTopic={selectedTopic}
                  onMarkRead={handleMarkRead}
                  onTriggerRun={handleTriggerTopicRun}
                  onToggleStatus={handleChangeTopicStatus}
                />
              )}
            </div>
          )}
        </main>

        {/* Desktop (>=1024px) Right Inspector Column */}
        <aside className="hidden w-80 shrink-0 border-l border-slate-200 bg-white lg:block">
          <TopicInspector
            selectedTopicId={selectedTopicId}
            detail={topicDetail}
            loadingDetail={loadingTopicDetail}
            usage={usage}
            llmConfigured={llmConfigured}
            onArchiveTopic={handleChangeTopicStatus}
          />
        </aside>

        {/* Tablet & Mobile Slide-over Inspector Drawer */}
        {inspectorOpen && (
          <div
            className="fixed inset-0 z-50 flex justify-end bg-slate-900/30 lg:hidden"
            onClick={() => setInspectorOpen(false)}
          >
            <div
              className="h-full w-80 max-w-[85vw] bg-white shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <TopicInspector
                selectedTopicId={selectedTopicId}
                detail={topicDetail}
                loadingDetail={loadingTopicDetail}
                usage={usage}
                llmConfigured={llmConfigured}
                onClose={() => setInspectorOpen(false)}
                onArchiveTopic={handleChangeTopicStatus}
              />
            </div>
          </div>
        )}

        {/* Mobile (<768px) Bottom Tab Navigation */}
        <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-3 border-t border-slate-200 bg-white md:hidden">
          <button
            type="button"
            onClick={() => {
              setSelectedTopicId(null);
              setActiveView("chat");
            }}
            className={`relative flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium ${
              activeView === "chat" && !selectedTopicId ? "text-slate-900" : "text-slate-500"
            }`}
          >
            <MessageSquare className="h-4 w-4" />
            <span>对话</span>
            {pendingProposals.length > 0 && (
              <span className="absolute top-1.5 right-6 h-2 w-2 rounded-full bg-emerald-500" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setSelectedTopicId(null);
              setActiveView("topics");
            }}
            className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium ${
              activeView === "topics" || selectedTopicId ? "text-slate-900" : "text-slate-500"
            }`}
          >
            <Layers className="h-4 w-4" />
            <span>主题 ({topics.length})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSelectedTopicId(null);
              setActiveView("feed");
            }}
            className={`relative flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium ${
              activeView === "feed" && !selectedTopicId ? "text-slate-900" : "text-slate-500"
            }`}
          >
            <Activity className="h-4 w-4" />
            <span>动态</span>
            {totalUnread > 0 && (
              <span className="absolute top-1.5 right-6 h-2 w-2 rounded-full bg-blue-600" />
            )}
          </button>
        </nav>
      </div>
    </CopilotKitProvider>
  );
}
