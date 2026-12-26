"use client";

import type { TopicPortfolioItem, TopicStatus, UpdateSource } from "@watchx/shared";
import { Activity, AlertTriangle, ArrowLeft, ArrowUp, ArrowUpRight, ChevronDown, Flame, Link2, Pause, Play, Quote, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkCjkFriendly from "remark-cjk-friendly";
import remarkGfm from "remark-gfm";
import {
  ASK_SUGGESTIONS, type FeedFilter, type FeedUpdateItem, briefPreview, formatCadence, formatRelativeTime,
  remarkCitations, sourceHost, topicPortrait, updateQuestion,
} from "@watchx/client";
import { Button, TopicStatusBadge } from "./ui";

interface UpdatesFeedProps {
  updates: FeedUpdateItem[];
  filter: FeedFilter;
  selectedTopic: TopicPortfolioItem | null;
  onOpen: (item: FeedUpdateItem) => void;
  onTriggerRun?: (topicId: string) => Promise<string>;
  onToggleStatus?: (
    topicId: string,
    nextStatus: Extract<TopicStatus, "active" | "paused">,
  ) => Promise<void>;
}

export function FeedMore({ loading, failed, load }: { loading: boolean; failed: boolean; load: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (loading || failed || !button.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) load();
    }, { root: button.current.parentElement, rootMargin: "0px 0px 500px" });
    observer.observe(button.current);
    return () => observer.disconnect();
  }, [loading, failed, load]);

  return (
    <button ref={button} type="button" disabled={loading} onClick={() => load()} className="w-full py-4 text-body text-signal-600 disabled:text-fg-3">
      {loading ? "正在加载…" : failed ? "加载失败，点击重试" : "加载更多"}
    </button>
  );
}

export function TopicPortrait({ id, className = "size-10" }: { id: string; className?: string }) {
  const p = topicPortrait(id);
  return (
    <svg aria-hidden="true" viewBox="0 0 40 40" className={`shrink-0 rounded-full ${className}`} style={{ backgroundColor: p.sky }}>
      <g transform={p.mirrored ? "translate(40 0) scale(-1 1)" : undefined}>
        <circle cx="26" cy={p.sunY} r="6" fill="white" />
        <path d={p.hillsPath} fill={p.hills} />
        <path d={p.foregroundPath} fill={p.foreground} />
      </g>
    </svg>
  );
}

const briefComponents: Components = {
  a: ({ node, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" />,
  // Don't automatically request third-party images in generated briefs.
  img: ({ alt }) => alt,
  table: ({ children }) => (
    <div className="overflow-x-auto">
      <table>{children}</table>
    </div>
  ),
};

function BriefSummary({ markdown, sources }: { markdown: string; sources: UpdateSource[] }) {
  return (
    <div className="brief-markdown wrap-anywhere text-[15px] leading-6 text-fg">
      <Markdown
        remarkPlugins={[remarkGfm, remarkCjkFriendly, [remarkCitations, sources]]}
        components={briefComponents}
        skipHtml
      >
        {markdown}
      </Markdown>
    </div>
  );
}

function UpdateMeta({ item, topic }: { item: FeedUpdateItem; topic: string | undefined }) {
  return (
    <span className="flex items-center gap-1.5 text-body-sm whitespace-nowrap text-fg-3">
      {topic && <><span className="truncate text-[15px] font-semibold text-fg" title={topic}>{topic}</span>·</>}
      <time className="shrink-0" dateTime={item.createdAt} title={new Date(item.createdAt).toLocaleString()}>
        {formatRelativeTime(item.createdAt)}
      </time>
      {!item.isRead && <span className="size-2 shrink-0 rounded-full bg-signal-500" aria-label="未读" />}
      {item.importance === "high" && (
        <span className="ml-auto inline-flex shrink-0 items-center gap-0.5 text-caption font-medium text-hot-fg">
          <Flame className="size-3.5 fill-hot-dot text-hot-dot" />重要
        </span>
      )}
    </span>
  );
}

function UpdateRow({ item, showTopic, onOpen }: {
  item: FeedUpdateItem;
  showTopic: boolean;
  onOpen: UpdatesFeedProps["onOpen"];
}) {
  const preview = useMemo(() => briefPreview(item.summaryMd, item.sources), [item.summaryMd, item.sources]);
  const topic = showTopic ? item.topicTitle : undefined;
  const firstSource = item.sources[0];
  return (
    <article className="border-b border-line bg-surface">
      <button
        type="button"
        onClick={() => onOpen(item)}
        className="flex w-full cursor-pointer items-start gap-3 px-4 pt-3.5 pb-3 text-left transition-colors duration-[120ms] hover:bg-subtle/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-signal-500"
      >
        {topic && <TopicPortrait id={item.topicId} />}
        <span className="min-w-0 flex-1">
          <UpdateMeta item={item} topic={topic} />
          <span className="mt-1 block text-title font-semibold wrap-anywhere text-fg">{item.title}</span>
          <span className="mt-1 line-clamp-4 wrap-anywhere text-[15px] leading-6 text-fg-2 empty:hidden">{preview}</span>
          {firstSource && (
            <span className="mt-2 flex min-w-0 items-center gap-1 text-body-sm text-fg-3">
              <Link2 className="size-4 shrink-0" />
              <span className="truncate">{sourceHost(firstSource)}</span>
              {item.sources.length > 1 && <span className="shrink-0">等 {item.sources.length} 个来源</span>}
            </span>
          )}
        </span>
      </button>
    </article>
  );
}

/** One update on its own page, with a composer that continues the conversation with the master agent. */
export function UpdateDetail({ item, onBack, onAsk }: {
  item: FeedUpdateItem;
  onBack: () => void;
  onAsk: (message: string) => void;
}) {
  const [question, setQuestion] = useState("");
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [menu, setMenu] = useState<{ text: string; left: number } | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (event: Event) => {
      if (!(event.target as Element).closest?.("[role=menu]")) setMenu(null);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [menu]);
  function ask(text: string) {
    if (!text.trim()) return;
    onAsk(updateQuestion(item, text));
  }

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[680px] flex-col">
      <div className="sticky top-0 z-10 flex h-[52px] items-center gap-2 bg-surface/95 px-2 backdrop-blur">
        <Button variant="icon" size="lg" onClick={onBack} aria-label="返回" title="返回" className="rounded-full">
          <ArrowLeft className="size-5" />
        </Button>
        <h2 className="text-title font-semibold text-fg">动态</h2>
      </div>

      <article className="px-4 pb-4">
        <div className="flex items-center gap-3">
          <TopicPortrait id={item.topicId} />
          <div className="min-w-0 flex-1">
            <UpdateMeta item={{ ...item, isRead: true }} topic={item.topicTitle} />
          </div>
        </div>
        <h1 className="mt-3 text-title-lg font-semibold wrap-anywhere text-fg">{item.title}</h1>
        <div className="mt-3">
          <BriefSummary markdown={item.summaryMd} sources={item.sources} />
        </div>
        <p className="mt-4 text-body-sm text-fg-3">
          {new Date(item.createdAt).toLocaleString("zh-CN", { dateStyle: "medium", timeStyle: "short" })}
        </p>
        {item.sources.length > 0 && (
          // Briefs can cite many sources; keep the list folded until the reader asks for it.
          <div className="mt-4 rounded-card border border-line">
            <button
              type="button"
              aria-expanded={sourcesOpen}
              onClick={() => setSourcesOpen(!sourcesOpen)}
              className="flex min-h-11 w-full cursor-pointer items-center gap-2 px-3 text-left text-body-sm font-semibold text-fg-2 hover:bg-subtle"
            >
              <Link2 className="size-4 shrink-0 text-fg-3" />
              <span className="flex-1">来源 · {item.sources.length}</span>
              <ChevronDown className={`size-4 text-fg-3 transition-transform duration-[120ms] ${sourcesOpen ? "rotate-180" : ""}`} />
            </button>
            {sourcesOpen && (
              <div className="divide-y divide-line border-t border-line">
                {item.sources.map((src, idx) => (
                  <a
                    key={`${item.id}-src-${idx}`}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={src.url}
                    className="flex min-h-11 items-center gap-2 px-3 text-body-sm text-fg-2 hover:bg-subtle hover:text-fg"
                  >
                    <span className="font-semibold text-fg-3 tabular-nums">{idx + 1}</span>
                    <span className="min-w-0 flex-1 py-1.5">
                      {src.title && <span className="block truncate font-medium text-fg">{src.title}</span>}
                      <span className="block truncate text-caption text-fg-3">{sourceHost(src)}</span>
                    </span>
                    <ArrowUpRight className="size-4 shrink-0 text-fg-3" />
                  </a>
                ))}
              </div>
            )}
          </div>
        )}
      </article>

      <form
        onSubmit={(event) => { event.preventDefault(); ask(question); }}
        className="sticky bottom-0 mt-auto bg-gradient-to-t from-surface from-80% to-transparent px-3 pt-4 pb-3"
      >
        <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-2.5 [scrollbar-width:none]">
          {ASK_SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => ask(suggestion)}
              onContextMenu={(event) => {
                event.preventDefault();
                const chip = event.currentTarget.getBoundingClientRect();
                const form = event.currentTarget.form!.getBoundingClientRect();
                setMenu(menu?.text === suggestion ? null : { text: suggestion, left: chip.left - form.left + 24 });
              }}
              title="右键或长按可以先编辑再发送"
              className="flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-full border border-line bg-surface pr-3.5 pl-1.5 text-body font-medium text-fg hover:bg-subtle"
            >
              <span className="grid size-7 place-items-center rounded-full bg-ink text-white">
                <ArrowUp className="size-4" />
              </span>
              {suggestion}
            </button>
          ))}
        </div>
        {menu && (
          // Outside the scrolling chip row, which would clip it.
          <div role="menu" style={{ left: menu.left }} className="absolute bottom-[calc(100%-12px)] z-20 w-36 overflow-hidden rounded-control bg-surface py-1 shadow-popover ring-1 ring-line">
            <button type="button" role="menuitem" onClick={() => { setMenu(null); ask(menu.text); }} className="block h-9 w-full cursor-pointer px-3 text-left text-body text-fg hover:bg-subtle">
              发送
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => { setMenu(null); setQuestion(menu.text); input.current?.focus(); }}
              className="block h-9 w-full cursor-pointer px-3 text-left text-body text-fg hover:bg-subtle"
            >
              编辑后发送
            </button>
          </div>
        )}
        <div className="rounded-[20px] border border-line-strong bg-surface px-3.5 pt-2.5 pb-2 shadow-card focus-within:border-fg-3">
          <textarea
            ref={input}
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                ask(question);
              }
            }}
            rows={2}
            aria-label="就这条动态问主助手"
            placeholder="就这条动态问主助手…"
            className="block max-h-32 w-full resize-none bg-transparent text-[15px] leading-6 text-fg outline-none placeholder:text-fg-3"
          />
          <div className="mt-1 flex items-center gap-2">
            <span className="flex min-w-0 flex-1 items-center gap-1.5 text-caption text-fg-3">
              <Quote className="size-3.5 shrink-0" />
              <span className="truncate">引用动态：{item.title}</span>
            </span>
            <button
              type="submit"
              aria-label="提问"
              title="提问"
              disabled={!question.trim()}
              className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full bg-ink text-white hover:bg-ink-hover disabled:cursor-default disabled:bg-fg-disabled"
            >
              <ArrowUp className="size-[18px]" />
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

export function UpdatesFeed({
  updates,
  filter,
  selectedTopic,
  onOpen,
  onTriggerRun,
  onToggleStatus,
}: UpdatesFeedProps) {
  const [runningNow, setRunningNow] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleRunNow() {
    if (!selectedTopic || !onTriggerRun || runningNow) return;
    setError(null);
    setFeedback(null);
    setRunningNow(true);
    try {
      const summary = await onTriggerRun(selectedTopic.id);
      setFeedback(summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : "立即巡检失败");
    } finally {
      setRunningNow(false);
    }
  }

  async function handleToggleStatus() {
    if (!selectedTopic || !onToggleStatus || toggling) return;
    const nextStatus = selectedTopic.status === "active" ? "paused" : "active";
    setError(null);
    setToggling(true);
    try {
      await onToggleStatus(selectedTopic.id, nextStatus);
    } catch (err) {
      setError(err instanceof Error ? err.message : "更新状态失败");
    } finally {
      setToggling(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[680px]">
      {selectedTopic && (
        <div className="mb-3 rounded-card border border-line bg-surface p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-title font-semibold text-fg">{selectedTopic.title}</h3>
                <TopicStatusBadge status={selectedTopic.status} />
              </div>
              <p className="mt-1 text-body-sm text-fg-2">{selectedTopic.summary}</p>
              <div className="mt-2 text-caption text-fg-3">
                {formatCadence(selectedTopic.cadenceMinutes)} · 追踪规则第 {selectedTopic.currentSpecVersion} 版
                {selectedTopic.lastRunAt && ` · ${formatRelativeTime(selectedTopic.lastRunAt)}巡检`}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {onToggleStatus &&
                (selectedTopic.status === "active" || selectedTopic.status === "paused") && (
                  <Button variant="ghost" size="sm" disabled={toggling} onClick={() => void handleToggleStatus()}>
                    {selectedTopic.status === "active" ? (
                      <>
                        <Pause className="h-3.5 w-3.5" />
                        暂停
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5" />
                        恢复
                      </>
                    )}
                  </Button>
                )}
              {onTriggerRun && (
                <Button variant="secondary" size="sm" disabled={runningNow} onClick={() => void handleRunNow()}>
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${runningNow ? "animate-spin motion-reduce:animate-none" : ""}`}
                  />
                  {runningNow ? "巡检中…" : "立即巡检"}
                </Button>
              )}
            </div>
          </div>

          {feedback && (
            <div className="mt-3 rounded-control bg-subtle px-3 py-2 text-body-sm text-fg-2">{feedback}</div>
          )}
          {error && (
            <div className="mt-3 flex items-start gap-2.5 rounded-control bg-danger-bg px-3 py-2 text-body-sm text-danger-fg">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>
      )}

      {updates.length === 0 ? (
        <div className="bg-surface px-6 py-10 text-center">
          <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-card bg-subtle text-fg-3">
            <Activity className="h-4 w-4" />
          </div>
          <div className="text-title font-semibold text-fg">
            {filter === "unread" ? "没有未读动态" : filter === "high" ? "暂无重要动态" : "还没有新进展"}
          </div>
          {filter === "all" && <p className="mx-auto mt-1 max-w-[320px] text-body-sm text-fg-2">
            {selectedTopic
              ? "后台会按周期自动巡检，有值得汇报的变化时出现在这里。"
              : "在主助手对话里创建关注主题后，后台会持续把去重后的新进展推送到这里。"}
          </p>}
        </div>
      ) : (
        <div className={selectedTopic ? "overflow-hidden rounded-card border border-line [&>article:last-child]:border-0" : ""}>
          {updates.map((item) => (
            <UpdateRow key={item.id} item={item} showTopic={!selectedTopic} onOpen={onOpen} />
          ))}
        </div>
      )}
    </div>
  );
}
