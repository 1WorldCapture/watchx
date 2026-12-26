"use client";

import type { TopicStatus, UserProfile } from "@watchx/shared";
import {
  Activity,
  ChevronLeft,
  Ellipsis,
  Layers,
  LogOut,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  Plug,
  Radar,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import dynamic from "next/dynamic";
import { type TouchEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type FeedFilter, type FeedUpdateItem, formatCadence, formatRelativeTime, logoutUser } from "@/lib/api";
import { SessionGate } from "./session-gate";
import { useToast } from "./toast";
import { TopicInspector } from "./topic-inspector";
import { Button, CountBadge, StatusDot, TOPIC_STATUS, TopicStatusBadge } from "./ui";
import { FeedMore, TopicPortrait, UpdateDetail, UpdatesFeed } from "./updates-feed";
import { useWorkspaceData } from "./use-workspace-data";

type View = { page: "chat" } | { page: "feed"; filter?: FeedFilter } | { page: "topics"; topicId?: string };

const MasterChatPane = dynamic(() => import("./master-chat-pane").then((module) => module.MasterChatPane), {
  loading: () => <p role="status" className="text-body-sm text-fg-3">正在加载主助手…</p>,
});

const SIDEBAR_COLLAPSED_KEY = "watchx:sidebar-collapsed";
const PULL_THRESHOLD = 60;

export function WorkspaceShell() {
  return <SessionGate>{(user, onLoggedOut) => <Workspace user={user} onLoggedOut={onLoggedOut} />}</SessionGate>;
}

function UserMenu({ user, credits, compact, placement, onOpenStatus, onLogout }: {
  user: UserProfile;
  credits: number;
  compact: boolean;
  placement: "above" | "below";
  onOpenStatus: () => void;
  onLogout: () => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const item = "flex h-11 w-full cursor-pointer items-center gap-3 px-4 text-left text-body font-medium text-fg hover:bg-subtle";
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="账户菜单"
        title={compact ? user.displayName : undefined}
        onClick={() => setOpen(!open)}
        className={`flex cursor-pointer items-center gap-3 rounded-full text-left transition-colors duration-[120ms] hover:bg-subtle ${
          compact ? "p-1" : "w-full p-2.5"
        }`}
      >
        <span
          className={`grid shrink-0 place-items-center rounded-full bg-signal-600 font-semibold text-white ${
            placement === "below" ? "size-8 text-body-sm" : "size-10 text-body"
          }`}
        >
          {user.displayName.trim().slice(0, 1).toUpperCase() || "?"}
        </span>
        {!compact && (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-body font-semibold text-fg">{user.displayName}</span>
              <span className="block truncate text-body-sm text-fg-3">{user.email}</span>
            </span>
            <Ellipsis className="size-5 shrink-0 text-fg" />
          </>
        )}
      </button>
      {open && (
        <div
          role="menu"
          className={`absolute left-0 z-50 w-64 overflow-hidden rounded-card bg-surface py-2 shadow-popover ring-1 ring-line ${
            placement === "above" ? "bottom-full mb-2" : "top-full mt-2"
          }`}
        >
          <div className="border-b border-line px-4 pt-1 pb-3">
            <div className="truncate text-body font-semibold text-fg">{user.displayName}</div>
            <div className="truncate text-body-sm text-fg-3">{user.email}</div>
            <div className="mt-1 text-caption text-fg-3">估算消耗 {credits.toFixed(3)} 积分</div>
          </div>
          <div className="pt-1">
            <a role="menuitem" href="/connections" className={item}>
              <Plug className="size-[18px]" />
              Agent 连接
            </a>
            {user.isAdmin && (
              <a role="menuitem" href="/admin" className={item}>
                <ShieldCheck className="size-[18px]" />
                管理后台
              </a>
            )}
            <button role="menuitem" type="button" className={`${item} lg:hidden`} onClick={() => { setOpen(false); onOpenStatus(); }}>
              <PanelRight className="size-[18px]" />
              工作台状态
            </button>
            <button role="menuitem" type="button" className={item} onClick={() => { setOpen(false); onLogout(); }}>
              <LogOut className="size-[18px]" />
              退出登录
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Pull down at the top of a touch scroller to refresh, as in mobile timelines. */
function usePullToRefresh(onRefresh: () => Promise<unknown>) {
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const origin = useRef<number | null>(null);
  const handlers = {
    onTouchStart: (event: TouchEvent<HTMLElement>) => {
      origin.current = !busy && event.currentTarget.scrollTop <= 0 ? event.touches[0]!.clientY : null;
    },
    onTouchMove: (event: TouchEvent<HTMLElement>) => {
      if (origin.current === null) return;
      setPull(Math.max(0, Math.min(96, (event.touches[0]!.clientY - origin.current) / 2)));
    },
    onTouchEnd: () => {
      if (pull >= PULL_THRESHOLD) {
        setBusy(true);
        void onRefresh().finally(() => setBusy(false));
      }
      origin.current = null;
      setPull(0);
    },
  };
  return { pull, busy, handlers };
}

function Workspace({ user, onLoggedOut }: { user: UserProfile; onLoggedOut: () => void }) {
  const [view, setView] = useState<View>({ page: "chat" });
  const activeView = view.page;
  const showingFeed = view.page === "feed";
  const filter = showingFeed ? view.filter ?? "all" : "all";
  const selectedTopicId = view.page === "topics" ? view.topicId ?? null : null;
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1");
  // The update open on its own page, kept as a snapshot so it stays even if a refresh filters it out.
  const [reading, setReading] = useState<FeedUpdateItem | null>(null);
  const [chatPrompt, setChatPrompt] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const listScrollTop = useRef(0);
  const { toast, showToast } = useToast();
  const {
    topics, topicsReady, feed, usage, pendingProposals, llmConfigured,
    topicDetail, loadingTopicDetail, refreshing, failed, refresh, syncProposals,
    onRunFinished, confirmProposal, rejectProposal, runTopic, changeStatus, markRead,
  } = useWorkspaceData(selectedTopicId, filter);

  async function handleLogout() {
    try {
      await logoutUser();
      onLoggedOut();
    } catch {
      showToast("退出登录失败，请重试", true);
    }
  }

  const handleConfirmProposal = useCallback(
    async (proposalId: string, runNow: boolean) => {
      const result = await confirmProposal(proposalId, runNow);
      const topicId = result.affectedTopicIds[0];
      if (topicId) go({ page: "topics", topicId });

      const runNote = result.initialRun ? ` · 首次巡检：${result.initialRun.summary}` : "";
      showToast(`${result.summary}${runNote}`);
    },
    [confirmProposal, showToast],
  );

  const handleRejectProposal = useCallback(
    async (proposalId: string) => {
      await rejectProposal(proposalId);
      showToast("已取消这条提案");
    },
    [rejectProposal, showToast],
  );

  async function handleChangeTopicStatus(
    topicId: string,
    status: Extract<TopicStatus, "active" | "paused" | "archived">,
  ) {
    try {
      await changeStatus(topicId, status);
    } catch {
      showToast("更新主题状态失败，请重试", true);
      return;
    }
    const label = status === "active" ? "已恢复巡检" : status === "paused" ? "已暂停巡检" : "已归档，后台巡检已停止";
    showToast(label);
  }

  async function handleMarkRead(updateId: string) {
    try {
      await markRead(updateId);
    } catch {
      showToast("标为已读失败，请重试", true);
    }
  }

  const selectedTopic = topics.find((t) => t.id === selectedTopicId) ?? topicDetail?.topic ?? null;
  const totalUnread = topics.reduce((sum, topic) => sum + topic.unreadCount, 0);
  const updates = feed.data?.pages.flatMap((page) => page.updates) ?? [];
  const displayedUpdates = selectedTopic
    ? (topicDetail?.updates ?? updates.filter((u) => u.topicId === selectedTopic.id))
    : updates;

  function go(next: View) {
    setView(next);
    setReading(null);
    listScrollTop.current = 0;
  }

  function openUpdate(item: FeedUpdateItem) {
    listScrollTop.current = scroller.current?.scrollTop ?? 0;
    setReading({ ...item, topicTitle: item.topicTitle ?? selectedTopic?.title });
    if (!item.isRead) void handleMarkRead(item.id);
  }

  // A detail page opens at its top; going back returns to where the reader left the list.
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = reading ? 0 : listScrollTop.current;
  }, [reading]);

  // Like X: choosing the timeline you are already on jumps to its top and checks for new updates.
  function showFeed(next: FeedFilter = showingFeed ? filter : "all") {
    if (showingFeed && !reading && next === filter) {
      scroller.current?.scrollTo?.({ top: 0, behavior: "smooth" });
      void refresh();
    } else {
      go({ page: "feed", filter: next });
    }
  }

  function askAgent(message: string) {
    setChatPrompt(message);
    go({ page: "chat" });
  }
  const clearChatPrompt = useCallback(() => setChatPrompt(null), []);

  function toggleSidebar() {
    localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? "0" : "1");
    setCollapsed(!collapsed);
  }

  const pullToRefresh = usePullToRefresh(refresh);
  const userMenu = (compact: boolean, placement: "above" | "below") => (
    <UserMenu
      user={user}
      credits={usage?.totalCredits ?? 0}
      compact={compact}
      placement={placement}
      onOpenStatus={() => setInspectorOpen(true)}
      onLogout={() => void handleLogout()}
    />
  );

  const navItems = [
    {
      key: "chat", label: "主助手对话", Icon: MessageSquare, current: activeView === "chat", onClick: () => go({ page: "chat" }),
      badge: pendingProposals.length > 0 && <CountBadge tone="warning">{pendingProposals.length} 待确认</CountBadge>, dot: "bg-warning-dot",
    },
    {
      key: "feed", label: "最新动态", Icon: Activity, current: showingFeed, onClick: () => showFeed(),
      badge: totalUnread > 0 && <CountBadge tone="signal">{totalUnread}</CountBadge>, dot: "bg-signal-500",
    },
  ];

  // X-style navigation on the same white surface as the timeline, collapsible to an icon rail.
  const sidebar = (
    <aside
      className={`hidden h-full shrink-0 flex-col bg-surface py-2 transition-[width] duration-200 ease-wx motion-reduce:transition-none md:flex ${
        collapsed ? "w-[76px] items-center px-2" : "w-[272px] px-3"
      }`}
    >
      <div className={`flex shrink-0 items-center ${collapsed ? "flex-col gap-1" : "h-14 justify-between pl-1.5"}`}>
        <div className={`flex items-center gap-2.5 ${collapsed ? "h-14" : ""}`}>
          <span className="grid size-9 place-items-center rounded-[10px] bg-ink text-white">
            <Radar className="size-[18px]" />
          </span>
          {!collapsed && <span className="text-title font-semibold text-fg">WatchX</span>}
        </div>
        <Button
          variant="icon"
          size="lg"
          onClick={toggleSidebar}
          aria-label={collapsed ? "展开侧边栏" : "收起侧边栏"}
          title={collapsed ? "展开侧边栏" : "收起侧边栏"}
          className="rounded-full"
        >
          {collapsed ? <PanelLeftOpen className="size-5" /> : <PanelLeftClose className="size-5" />}
        </Button>
      </div>

      <nav className={`mt-2 space-y-1 ${collapsed ? "flex flex-col items-center" : ""}`}>
        {navItems.map(({ key, label, Icon, current, onClick, badge, dot }) => (
          <button
            key={key}
            type="button"
            aria-current={current ? "page" : undefined}
            aria-label={collapsed ? label : undefined}
            title={collapsed ? label : undefined}
            onClick={onClick}
            className={`relative flex h-12 cursor-pointer items-center gap-4 rounded-full text-[17px] transition-colors duration-[120ms] hover:bg-subtle ${
              collapsed ? "w-12 justify-center" : "w-full px-3"
            } ${current ? "font-semibold text-fg" : "text-fg-2 hover:text-fg"}`}
          >
            <Icon className="size-6 shrink-0" strokeWidth={current ? 2.25 : 1.75} />
            {collapsed ? (
              badge && <span className={`absolute top-2.5 right-2.5 size-2.5 rounded-full ring-2 ring-surface ${dot}`} />
            ) : (
              <>
                <span>{label}</span>
                {badge && <span className="ml-auto">{badge}</span>}
              </>
            )}
          </button>
        ))}
      </nav>

      {!collapsed && (
        <div className="px-3 pt-6 pb-1 text-body-sm font-medium text-fg-3">关注主题 · {topicsReady ? topics.length : "…"}</div>
      )}
      <div className={`min-h-0 flex-1 overflow-y-auto pb-4 ${collapsed ? "mt-4 flex flex-col items-center gap-1" : "space-y-0.5"}`}>
        {topicsReady && topics.length === 0 ? (
          !collapsed && (
            <p className="mx-3 mt-1 text-body-sm text-fg-2">还没有关注主题。在主助手对话里告诉我你想持续关注的人、公司或事件。</p>
          )
        ) : (
          topics.map((topic) => {
            const current = selectedTopicId === topic.id;
            const status = TOPIC_STATUS[topic.status];
            return collapsed ? (
              <button
                key={topic.id}
                type="button"
                aria-current={current ? "page" : undefined}
                aria-label={topic.title}
                title={topic.title}
                onClick={() => go({ page: "topics", topicId: topic.id })}
                className={`relative cursor-pointer rounded-full p-1.5 hover:bg-subtle ${current ? "bg-subtle" : ""}`}
              >
                <TopicPortrait id={topic.id} className="size-9" />
                {topic.unreadCount > 0 && (
                  <span className="absolute top-1 right-1 size-2.5 rounded-full bg-signal-500 ring-2 ring-surface" />
                )}
              </button>
            ) : (
              <button
                key={topic.id}
                type="button"
                aria-current={current ? "page" : undefined}
                onClick={() => go({ page: "topics", topicId: topic.id })}
                className={`flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors duration-[120ms] ${
                  current ? "bg-subtle" : "hover:bg-subtle"
                }`}
              >
                <TopicPortrait id={topic.id} className="size-8" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className={`min-w-0 flex-1 truncate text-body text-fg ${topic.unreadCount > 0 ? "font-semibold" : "font-medium"}`}>
                      {topic.title}
                    </span>
                    {topic.unreadCount > 0 && <CountBadge tone="signal">{topic.unreadCount}</CountBadge>}
                  </span>
                  {/* Selected rows use fg-2 so the caption keeps its contrast on the subtle background */}
                  <span className={`mt-0.5 flex items-center gap-1.5 text-caption ${current ? "text-fg-2" : "text-fg-3"}`}>
                    <StatusDot tone={status.tone} />
                    <span className="truncate">
                      {topic.status === "active"
                        ? `${formatCadence(topic.cadenceMinutes)}${topic.lastRunAt ? ` · ${formatRelativeTime(topic.lastRunAt)}巡检` : ""}`
                        : `${status.label} · ${formatCadence(topic.cadenceMinutes)}`}
                    </span>
                  </span>
                </span>
              </button>
            );
          })
        )}
      </div>

      <div className={`w-full shrink-0 pt-2 ${collapsed ? "flex justify-center" : ""}`}>{userMenu(collapsed, "above")}</div>
    </aside>
  );

  const showingChat = activeView === "chat";
  // The timeline needs no page title, and a detail page brings its own back bar.
  const showHeader = !showingFeed && !reading;
  const pull = pullToRefresh.pull;

  return (
    <>
      <div className="flex h-dvh w-full overflow-hidden bg-surface">
        {sidebar}

        <main className="flex min-w-0 flex-1 flex-col bg-surface pb-[calc(56px+env(safe-area-inset-bottom))] md:pb-0">
          {showHeader && (
            <header className="flex h-[52px] shrink-0 items-center justify-between gap-2 border-b border-line px-4">
              <div className="flex min-w-0 items-center gap-1.5">
                {selectedTopic ? (
                  <Button
                    variant="icon"
                    size="sm"
                    onClick={() => go({ page: "topics" })}
                    className="md:hidden"
                    aria-label="返回主题列表"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                ) : (
                  <div className="-ml-2 md:hidden">{userMenu(true, "below")}</div>
                )}
                <h2 className="truncate text-body font-semibold text-fg">
                  {selectedTopic ? selectedTopic.title : activeView === "topics" ? "关注主题" : "主助手"}
                </h2>
              </div>

              <div className="flex items-center gap-1">
                <Button
                  variant="icon"
                  size="sm"
                  disabled={refreshing}
                  onClick={() => void refresh()}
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
          )}

          {showingFeed && !reading && (
            <div className="flex shrink-0 items-center border-b border-line">
              <div className="shrink-0 pl-2 md:hidden">{userMenu(true, "below")}</div>
              <div role="group" aria-label="筛选动态" className="mx-auto grid w-full max-w-[680px] grid-cols-3">
                {([["all", "全部"], ["unread", "未读"], ["high", "重要"]] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={filter === key}
                    onClick={() => showFeed(key)}
                    className="group flex h-[53px] cursor-pointer items-center justify-center text-[15px] text-fg-3 transition-colors duration-[120ms] hover:bg-subtle aria-pressed:font-semibold aria-pressed:text-fg"
                  >
                    <span className="relative flex h-full items-center gap-1.5 after:absolute after:inset-x-0 after:bottom-0 after:h-1 after:rounded-full group-aria-pressed:after:bg-signal-500">
                      {label}
                      {key === "unread" && totalUnread > 0 && <span className="text-body-sm tabular-nums text-signal-600">{totalUnread}</span>}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {failed && (
            <div role="alert" className="flex items-center justify-between gap-3 bg-warning-bg px-4 py-2 text-body-sm text-warning-fg">
              <span>部分数据加载失败，已显示的内容可能不是最新。</span>
              <button type="button" onClick={() => void refresh()} className="shrink-0 cursor-pointer font-semibold hover:underline">
                重试
              </button>
            </div>
          )}

          {/* Master Chat Pane stays mounted so active AG-UI streams persist across tab switches */}
          <div className={showingChat ? "min-h-0 flex-1 overflow-hidden p-3 sm:p-5" : "hidden"}>
            <MasterChatPane
              userId={user.id}
              displayName={user.displayName}
              pendingProposals={pendingProposals}
              llmConfigured={llmConfigured}
              onSyncProposals={syncProposals}
              onRunFinished={onRunFinished}
              onConfirmProposal={handleConfirmProposal}
              onRejectProposal={handleRejectProposal}
              prompt={chatPrompt}
              onPromptSent={clearChatPrompt}
            />
          </div>

          {!showingChat && (
            <div
              key={selectedTopicId ?? `${activeView}-${filter}`}
              ref={scroller}
              {...(showingFeed || selectedTopic) && !reading ? pullToRefresh.handlers : {}}
              className={`min-h-0 flex-1 overflow-y-auto overscroll-y-contain ${showingFeed || reading ? "" : "bg-canvas p-3 sm:p-5"}`}
            >
              {(pull > 0 || pullToRefresh.busy) && (
                <div
                  role="status"
                  style={{ height: pullToRefresh.busy ? 48 : pull }}
                  className="flex items-center justify-center gap-2 overflow-hidden text-body-sm text-fg-3"
                >
                  <RefreshCw
                    className={`size-4 ${pullToRefresh.busy ? "animate-spin motion-reduce:animate-none" : ""}`}
                    style={pullToRefresh.busy ? undefined : { transform: `rotate(${pull * 4}deg)` }}
                  />
                  {pullToRefresh.busy ? "正在刷新…" : pull >= PULL_THRESHOLD ? "松开刷新" : "下拉刷新"}
                </div>
              )}
              {reading ? (
                <UpdateDetail item={reading} onBack={() => setReading(null)} onAsk={askAgent} />
              ) : activeView === "topics" && !selectedTopic ? (
                <div className="mx-auto max-w-[680px] space-y-2">
                  {topicsReady && topics.length === 0 ? (
                    <div className="rounded-card border border-dashed border-line-strong bg-surface p-8 text-center text-body-sm text-fg-2">
                      还没有关注主题，去「对话」告诉主助手你想追踪的内容。
                    </div>
                  ) : (
                    topics.map((topic) => (
                      <button
                        key={topic.id}
                        type="button"
                        onClick={() => go({ page: "topics", topicId: topic.id })}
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
              ) : selectedTopic || feed.data ? (
                <UpdatesFeed
                  updates={displayedUpdates}
                  filter={filter}
                  selectedTopic={selectedTopic}
                  onOpen={openUpdate}
                  onTriggerRun={runTopic}
                  onToggleStatus={handleChangeTopicStatus}
                />
              ) : feed.isPending && (
                <p role="status" className="py-10 text-center text-body text-fg-3">正在加载动态…</p>
              )}
              {showingFeed && !reading && feed.hasNextPage && (
                <FeedMore loading={feed.isFetching} failed={feed.isFetchNextPageError} load={feed.fetchNextPage} />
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

        {/* Mobile (<768px) Bottom Tab Navigation */}
        <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-3 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
          {(
            [
              { key: "chat", label: "对话", Icon: MessageSquare, pip: pendingProposals.length > 0 ? "bg-warning-dot" : null },
              { key: "topics", label: "主题", Icon: Layers, pip: null },
              { key: "feed", label: "动态", Icon: Activity, pip: totalUnread > 0 ? "bg-signal-500" : null },
            ] as const
          ).map(({ key, label, Icon, pip }) => {
            const current = activeView === key;
            return (
              <button
                key={key}
                type="button"
                aria-current={current ? "page" : undefined}
                onClick={() => (key === "feed" ? showFeed() : go({ page: key }))}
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
      {toast}
    </>
  );
}
