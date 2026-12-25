"use client";

import { CopilotKitProvider, type Message as AgUiMessage } from "@copilotkit/react-core/v2";
import type { TopicPortfolioItem, TopicStatus, UserProfile } from "@watchx/shared";
import {
  Activity,
  Check,
  ChevronLeft,
  Layers,
  Loader2,
  LogOut,
  MessageSquare,
  PanelRight,
  Radar,
  RefreshCw,
  ShieldCheck,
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
  formatRelativeTime,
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
import { Button, CountBadge, StatusDot, TOPIC_STATUS, TopicStatusBadge } from "./ui";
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
      showToast("已取消这条提案");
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
    const label = status === "active" ? "已恢复巡检" : status === "paused" ? "已暂停巡检" : "已归档，后台巡检已停止";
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
      <div className="flex min-h-dvh items-center justify-center gap-2 bg-canvas text-body-sm text-fg-3">
        <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
        正在打开 WatchX 工作台…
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

  const navItemClass = (current: boolean) =>
    `flex h-9 w-full items-center gap-2.5 rounded-control px-2.5 text-body-sm font-medium transition-colors duration-[120ms] ${
      current ? "bg-muted text-fg" : "text-fg-2 hover:bg-subtle hover:text-fg"
    }`;

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-[60px] shrink-0 items-center justify-between px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-control bg-ink text-white">
            <Radar className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="text-body font-semibold text-fg">WatchX</div>
            <div className="truncate text-caption text-fg-3">{user.displayName}</div>
          </div>
        </div>
        <div className="flex items-center gap-0.5">
          {user.isAdmin && (
            <a
              href="/admin"
              title="管理后台"
              aria-label="管理后台"
              className="flex h-7 w-7 items-center justify-center rounded-tag text-fg-3 transition-colors duration-[120ms] hover:bg-subtle hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-500"
            >
              <ShieldCheck className="h-4 w-4" />
            </a>
          )}
          <Button variant="icon" size="sm" onClick={handleLogout} title="退出登录" aria-label="退出登录">
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="space-y-0.5 px-2.5">
        <button
          type="button"
          aria-current={activeView === "chat" && !selectedTopicId ? "page" : undefined}
          onClick={() => {
            setSelectedTopicId(null);
            setActiveView("chat");
          }}
          className={navItemClass(activeView === "chat" && !selectedTopicId)}
        >
          <MessageSquare className="h-4 w-4" />
          <span>主助手对话</span>
          {pendingProposals.length > 0 && (
            <span className="ml-auto">
              <CountBadge tone="warning">{pendingProposals.length} 待确认</CountBadge>
            </span>
          )}
        </button>

        <button
          type="button"
          aria-current={activeView === "feed" && !selectedTopicId ? "page" : undefined}
          onClick={() => {
            setSelectedTopicId(null);
            setActiveView("feed");
          }}
          className={navItemClass(activeView === "feed" && !selectedTopicId)}
        >
          <Activity className="h-4 w-4" />
          <span>最新动态</span>
          {totalUnread > 0 && (
            <span className="ml-auto">
              <CountBadge tone="signal">{totalUnread}</CountBadge>
            </span>
          )}
        </button>
      </div>

      <div className="px-5 pt-4 pb-1 text-caption font-medium text-fg-3">关注主题 · {topics.length}</div>

      <div className="flex-1 space-y-0.5 overflow-y-auto px-2.5 pb-4">
        {topics.length === 0 ? (
          <div className="mx-2.5 mt-1 rounded-card border border-dashed border-line-strong p-3 text-body-sm text-fg-2">
            还没有关注主题。在主助手对话里告诉我你想持续关注的人、公司或事件。
          </div>
        ) : (
          topics.map((topic) => {
            const current = selectedTopicId === topic.id;
            const status = TOPIC_STATUS[topic.status];
            return (
              <button
                key={topic.id}
                type="button"
                aria-current={current ? "page" : undefined}
                onClick={() => {
                  setSelectedTopicId(topic.id);
                  setActiveView("topics");
                }}
                className={`grid w-full grid-cols-[1fr_auto] gap-x-2 gap-y-0.5 rounded-control px-2.5 py-2 text-left transition-colors duration-[120ms] ${
                  current ? "bg-muted" : "hover:bg-subtle"
                }`}
              >
                <span
                  className={`truncate text-body-sm text-fg ${topic.unreadCount > 0 ? "font-semibold" : "font-medium"}`}
                >
                  {topic.title}
                </span>
                {topic.unreadCount > 0 ? <CountBadge tone="signal">{topic.unreadCount}</CountBadge> : <span />}
                {/* fg-3 on the selected muted background is only 4.17:1, so selected rows use fg-2 */}
                <span
                  className={`col-span-2 flex items-center gap-1.5 text-caption ${current ? "text-fg-2" : "text-fg-3"}`}
                >
                  <StatusDot tone={status.tone} />
                  <span className="truncate">
                    {topic.status === "active"
                      ? `${formatCadence(topic.cadenceMinutes)}${topic.lastRunAt ? ` · ${formatRelativeTime(topic.lastRunAt)}巡检` : ""}`
                      : `${status.label} · ${formatCadence(topic.cadenceMinutes)}`}
                  </span>
                </span>
              </button>
            );
          })
        )}
      </div>

      <div className="flex items-center justify-between border-t border-line px-5 py-3 text-caption text-fg-3">
        <span>估算消耗</span>
        <span className="font-medium text-fg tabular-nums">{(usage?.totalCredits ?? 0).toFixed(3)} 积分</span>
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
      <div className="flex h-dvh w-full overflow-hidden bg-canvas">
        {/* Desktop (>=1024px) & Tablet (>=768px) Left Navigation / Topics Column */}
        <aside className="hidden w-[280px] shrink-0 border-r border-line bg-surface md:block">
          {sidebarContent}
        </aside>

        {/* Center Primary Pane (Mobile full-width / Tablet right / Desktop middle) */}
        <main className="flex min-w-0 flex-1 flex-col bg-surface pb-[calc(56px+env(safe-area-inset-bottom))] md:pb-0">
          <header className="flex h-[52px] shrink-0 items-center justify-between gap-2 border-b border-line px-4">
            <div className="flex min-w-0 items-center gap-1.5">
              {selectedTopic && (
                <Button
                  variant="icon"
                  size="sm"
                  onClick={() => setSelectedTopicId(null)}
                  className="md:hidden"
                  aria-label="返回主题列表"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
              )}
              <h2 className="truncate text-body font-semibold text-fg">
                {selectedTopic
                  ? selectedTopic.title
                  : activeView === "feed"
                    ? "最新动态"
                    : activeView === "topics"
                      ? "关注主题"
                      : "主助手"}
              </h2>
            </div>

            <div className="flex items-center gap-1">
              {user.isAdmin && (
                <a
                  href="/admin"
                  title="管理后台"
                  aria-label="管理后台"
                  className="flex h-7 w-7 items-center justify-center rounded-tag text-fg-3 hover:bg-subtle hover:text-fg md:hidden"
                >
                  <ShieldCheck className="h-4 w-4" />
                </a>
              )}
              <Button
                variant="icon"
                size="sm"
                disabled={refreshing}
                onClick={() => {
                  void loadWorkspaceData();
                  if (selectedTopicId) void loadSelectedTopicDetail(selectedTopicId);
                }}
                title="刷新"
                aria-label="刷新"
                className="disabled:bg-transparent"
              >
                <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin motion-reduce:animate-none" : ""}`} />
              </Button>

              <Button variant="secondary" size="sm" onClick={() => setInspectorOpen(true)} className="lg:hidden">
                <PanelRight className="h-3.5 w-3.5" />
                详情
              </Button>
            </div>
          </header>

          {/* Master Chat Pane stays mounted so active AG-UI streams persist across tab switches */}
          <div className={showingChat ? "min-h-0 flex-1 overflow-hidden p-3 sm:p-5" : "hidden"}>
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
            <div className="min-h-0 flex-1 overflow-y-auto bg-canvas p-3 sm:p-5">
              {activeView === "topics" && !selectedTopic ? (
                <div className="mx-auto max-w-[680px] space-y-2">
                  {topics.length === 0 ? (
                    <div className="rounded-card border border-dashed border-line-strong bg-surface p-8 text-center text-body-sm text-fg-2">
                      还没有关注主题，去「对话」告诉主助手你想追踪的内容。
                    </div>
                  ) : (
                    topics.map((topic) => (
                      <button
                        key={topic.id}
                        type="button"
                        onClick={() => setSelectedTopicId(topic.id)}
                        className="w-full rounded-card border border-line bg-surface p-4 text-left transition-colors duration-[120ms] hover:border-line-strong"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`truncate text-body text-fg ${topic.unreadCount > 0 ? "font-semibold" : "font-medium"}`}
                          >
                            {topic.title}
                          </span>
                          {topic.unreadCount > 0 && <CountBadge tone="signal">{topic.unreadCount}</CountBadge>}
                        </div>
                        <p className="mt-1 text-body-sm text-fg-2">{topic.summary}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-caption text-fg-3">
                          <TopicStatusBadge status={topic.status} />
                          <span>{formatCadence(topic.cadenceMinutes)}</span>
                          {topic.lastRunAt && <span>· {formatRelativeTime(topic.lastRunAt)}巡检</span>}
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
        <aside className="hidden w-80 shrink-0 border-l border-line bg-surface lg:block">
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
          <div className="fixed inset-0 z-50 flex justify-end bg-fg/30 lg:hidden" onClick={() => setInspectorOpen(false)}>
            <div
              className="h-full w-[360px] max-w-[85vw] bg-surface shadow-dialog"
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

        {/* Toast confirms the action that just finished; ink background regardless of outcome */}
        {toast && (
          <div
            role="status"
            className="fixed bottom-[calc(68px+env(safe-area-inset-bottom))] left-1/2 z-50 flex max-w-[min(420px,calc(100vw-32px))] -translate-x-1/2 items-center gap-2.5 rounded-control bg-ink py-2.5 pr-3 pl-3.5 text-body-sm text-white shadow-popover md:bottom-6"
          >
            <Check className="h-3.5 w-3.5 shrink-0" />
            <span>{toast}</span>
          </div>
        )}

        {/* Mobile (<768px) Bottom Tab Navigation */}
        <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-3 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
          {(
            [
              { key: "chat", label: "对话", Icon: MessageSquare, pip: pendingProposals.length > 0 ? "bg-warning-dot" : null },
              { key: "topics", label: "主题", Icon: Layers, pip: null },
              { key: "feed", label: "动态", Icon: Activity, pip: totalUnread > 0 ? "bg-signal-500" : null },
            ] as const
          ).map(({ key, label, Icon, pip }) => {
            const current = key === "topics" ? activeView === "topics" || Boolean(selectedTopicId) : activeView === key && !selectedTopicId;
            return (
              <button
                key={key}
                type="button"
                aria-current={current ? "page" : undefined}
                onClick={() => {
                  setSelectedTopicId(null);
                  setActiveView(key);
                }}
                className={`relative flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] leading-[14px] font-medium ${
                  current ? "text-fg" : "text-fg-3"
                }`}
              >
                <Icon className="h-[22px] w-[22px]" strokeWidth={current ? 2 : 1.75} />
                <span>{label}</span>
                {pip && (
                  <span className={`absolute top-2 left-[calc(50%+6px)] h-2 w-2 rounded-full ring-2 ring-surface ${pip}`} />
                )}
              </button>
            );
          })}
        </nav>
      </div>
    </CopilotKitProvider>
  );
}
