"use client";

import type { TopicStatus, UserProfile } from "@watchx/shared";
import {
  Activity,
  ChevronLeft,
  Layers,
  LogOut,
  MessageSquare,
  PanelRight,
  Plug,
  Radar,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useState } from "react";
import { type FeedFilter, formatCadence, formatRelativeTime, logoutUser } from "@/lib/api";
import { SessionGate } from "./session-gate";
import { useToast } from "./toast";
import { TopicInspector } from "./topic-inspector";
import { Button, CountBadge, StatusDot, TOPIC_STATUS, TopicStatusBadge } from "./ui";
import { FeedMore, UpdatesFeed } from "./updates-feed";
import { useWorkspaceData } from "./use-workspace-data";

type View = { page: "chat" } | { page: "feed"; filter?: FeedFilter } | { page: "topics"; topicId?: string };

const MasterChatPane = dynamic(() => import("./master-chat-pane").then((module) => module.MasterChatPane), {
  loading: () => <p role="status" className="text-body-sm text-fg-3">正在加载主助手…</p>,
});

export function WorkspaceShell() {
  return <SessionGate>{(user, onLoggedOut) => <Workspace user={user} onLoggedOut={onLoggedOut} />}</SessionGate>;
}

function Workspace({ user, onLoggedOut }: { user: UserProfile; onLoggedOut: () => void }) {
  const [view, setView] = useState<View>({ page: "chat" });
  const activeView = view.page;
  const showingFeed = view.page === "feed";
  const filter = showingFeed ? view.filter ?? "all" : "all";
  const selectedTopicId = view.page === "topics" ? view.topicId ?? null : null;
  const [inspectorOpen, setInspectorOpen] = useState(false);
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
      if (topicId) setView({ page: "topics", topicId });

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
          aria-current={activeView === "chat" ? "page" : undefined}
          onClick={() => setView({ page: "chat" })}
          className={navItemClass(activeView === "chat")}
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
          aria-current={activeView === "feed" ? "page" : undefined}
          onClick={() => setView({ page: "feed" })}
          className={navItemClass(activeView === "feed")}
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

      <div className="px-5 pt-4 pb-1 text-caption font-medium text-fg-3">关注主题 · {topicsReady ? topics.length : "…"}</div>

      <div className="flex-1 space-y-0.5 overflow-y-auto px-2.5 pb-4">
        {topicsReady && topics.length === 0 ? (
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
                onClick={() => setView({ page: "topics", topicId: topic.id })}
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

  const showingChat = activeView === "chat";

  return (
    <>
      <div className="flex h-dvh w-full overflow-hidden bg-canvas">
        {/* Desktop (>=1024px) & Tablet (>=768px) Left Navigation / Topics Column */}
        <aside className="hidden w-[280px] shrink-0 border-r border-line bg-surface md:block">
          {sidebarContent}
        </aside>

        {/* Center Primary Pane (Mobile full-width / Tablet right / Desktop middle) */}
        <main className="flex min-w-0 flex-1 flex-col bg-surface pb-[calc(56px+env(safe-area-inset-bottom))] md:pb-0">
          <header className={`flex h-[52px] shrink-0 items-center justify-between gap-2 px-4 ${showingFeed ? "md:border-b md:border-line" : "border-b border-line"}`}>
            <div className="flex min-w-0 items-center gap-1.5">
              {showingFeed && (
                <span className="mr-0.5 grid size-7 place-items-center rounded-control bg-ink text-white md:hidden">
                  <Radar className="size-4" />
                </span>
              )}
              {selectedTopic && (
                <Button
                  variant="icon"
                  size="sm"
                  onClick={() => setView({ page: "topics" })}
                  className="md:hidden"
                  aria-label="返回主题列表"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
              )}
              <h2 className={`truncate font-semibold text-fg ${showingFeed ? "text-[18px] md:text-body" : "text-body"}`}>
                {selectedTopic
                  ? selectedTopic.title
                  : activeView === "feed"
                    ? "最新动态"
                    : activeView === "topics"
                      ? "关注主题"
                      : "主助手"}
              </h2>
            </div>

            <div className={`flex items-center gap-1 ${showingFeed ? "max-md:-mr-2 max-md:[&>*]:size-10 max-md:[&_svg]:size-[19px]" : ""}`}>
              <a
                href="/connections"
                title="Agent 连接"
                aria-label="Agent 连接"
                className="flex h-7 w-7 items-center justify-center rounded-tag text-fg-3 hover:bg-subtle hover:text-fg"
              >
                <Plug className="h-4 w-4" />
              </a>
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
                onClick={() => void refresh()}
                title="刷新"
                aria-label="刷新"
                className="disabled:bg-transparent"
              >
                <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin motion-reduce:animate-none" : ""}`} />
              </Button>

              <Button variant={showingFeed ? "icon" : "secondary"} size="sm" onClick={() => setInspectorOpen(true)} className="lg:hidden" aria-label="详情" title="详情">
                <PanelRight className="h-3.5 w-3.5" />
                {!showingFeed && "详情"}
              </Button>
            </div>
          </header>

          {showingFeed && (
            <div role="group" aria-label="筛选动态" className="mx-auto grid w-full max-w-[680px] shrink-0 grid-cols-3 border-b border-line">
              {([["all", "全部"], ["unread", "未读"], ["high", "重要"]] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={filter === key}
                  onClick={() => setView({ page: "feed", filter: key })}
                  className="group flex h-11 cursor-pointer items-center justify-center text-[15px] text-fg-3 hover:bg-subtle aria-pressed:font-semibold aria-pressed:text-fg"
                >
                  <span className="relative flex h-full items-center gap-1.5 after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:rounded-full group-aria-pressed:after:bg-signal-500">
                    {label}
                    {key === "unread" && totalUnread > 0 && <span className="text-body-sm tabular-nums text-signal-600">{totalUnread}</span>}
                  </span>
                </button>
              ))}
            </div>
          )}

          {failed && (
            <div role="alert" className="bg-warning-bg px-4 py-2 text-body-sm text-warning-fg">
              部分数据加载失败，已显示的内容可能不是最新。请点击右上角刷新重试。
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
            />
          </div>

          {!showingChat && (
            <div key={selectedTopicId ?? `${activeView}-${filter}`} className={`min-h-0 flex-1 overflow-y-auto ${showingFeed ? "" : "bg-canvas p-3 sm:p-5"}`}>
              {activeView === "topics" && !selectedTopic ? (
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
                        onClick={() => setView({ page: "topics", topicId: topic.id })}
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
                  onMarkRead={handleMarkRead}
                  onTriggerRun={runTopic}
                  onToggleStatus={handleChangeTopicStatus}
                />
              ) : feed.isPending && (
                <p role="status" className="py-10 text-center text-body text-fg-3">正在加载动态…</p>
              )}
              {showingFeed && feed.hasNextPage && (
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
                onClick={() => setView({ page: key })}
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
