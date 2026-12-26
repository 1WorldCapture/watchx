"use client";

import type { TopicPortfolioItem, TopicStatus, UpdateSource } from "@watchx/shared";
import { Activity, AlertTriangle, ArrowUpRight, ChevronDown, Flame, Link2, Pause, Play, RefreshCw } from "lucide-react";
import type { Root } from "mdast";
import { findAndReplace } from "mdast-util-find-and-replace";
import { toString } from "mdast-util-to-string";
import { useEffect, useMemo, useRef, useState } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkCjkFriendly from "remark-cjk-friendly";
import remarkGfm from "remark-gfm";
import { type FeedFilter, type FeedUpdateItem, formatCadence, formatRelativeTime } from "@/lib/api";
import { Button, TopicStatusBadge } from "./ui";

interface UpdatesFeedProps {
  updates: FeedUpdateItem[];
  filter: FeedFilter;
  selectedTopic: TopicPortfolioItem | null;
  onMarkRead: (updateId: string) => Promise<void>;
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

// Stable, local topic portraits: no third-party requests as the timeline scrolls.
const landscapes = [
  ["#94d5ff", "#4289ed", "#143a91"], ["#ffcca6", "#fb8060", "#9b3657"],
  ["#8de4d7", "#15ac9c", "#075563"], ["#323675", "#7766dc", "#14183d"],
  ["#eed0fc", "#b284ef", "#6035ad"], ["#ffe8a4", "#8fc096", "#206655"],
];

function TopicPortrait({ id }: { id: string }) {
  let seed = 0;
  for (const char of id) seed = (seed * 31 + char.charCodeAt(0)) >>> 0;
  const [sky, hills, foreground] = landscapes[seed % landscapes.length]!;
  return (
    <svg aria-hidden="true" viewBox="0 0 40 40" className="size-10 shrink-0 rounded-full" style={{ backgroundColor: sky }}>
      <g transform={seed % 2 ? "translate(40 0) scale(-1 1)" : undefined}>
        <circle cx="26" cy={11 + seed % 5} r="6" fill="white" />
        <path d={seed % 3 ? "M0 23 12 10 28 27 40 15V40H0Z" : "M0 14Q8 11 19 22T40 15V40H0Z"} fill={hills} />
        <path d="M0 27Q11 31 23 23T40 20V40H0Z" fill={foreground} />
      </g>
    </svg>
  );
}

// Resolve citations in parsed text only, leaving code and Markdown links intact.
function remarkCitations(sources: UpdateSource[]) {
  return (tree: Root) => {
    findAndReplace(
      tree,
      [/\[(\d+)\]/g, (_, index: string) => {
        const source = sources[Number(index) - 1];
        if (!source) return false;
        return {
          type: "link",
          url: source.url,
          title: source.title,
          data: { hProperties: { className: ["brief-citation"] } },
          children: [{ type: "text", value: index }],
        };
      }],
      { ignore: ["link", "linkReference"] },
    );
  };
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

// Keep the preview plain text so the disclosure button never contains links.
function remarkPreview(sources: UpdateSource[]) {
  return (tree: Root) => {
    const lead = tree.children.find((node) => node.type === "paragraph" || node.type === "list");
    const first = lead?.type === "list" ? lead.children[0] : lead;
    if (first) {
      findAndReplace(first, [/\s*\[(\d+)\]/g, (_, index: string) => sources[Number(index) - 1] ? "" : false],
        { ignore: ["link", "linkReference"] });
    }
    tree.children = [{ type: "text", value: toString(first, { includeHtml: false }) }];
  };
}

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

function sourceHost(src: UpdateSource): string {
  try {
    return new URL(src.url).hostname.replace(/^www\./, "");
  } catch {
    return src.siteName ?? src.url;
  }
}

function UpdateRow({ item, showTopic, onMarkRead }: {
  item: FeedUpdateItem;
  showTopic: boolean;
  onMarkRead: UpdatesFeedProps["onMarkRead"];
}) {
  const [expanded, setExpanded] = useState(false);
  const [marking, setMarking] = useState(false);
  const header = useRef<HTMLButtonElement>(null);
  const preview = useMemo(() => (
    <Markdown remarkPlugins={[remarkGfm, remarkCjkFriendly, [remarkPreview, item.sources]]}>{item.summaryMd}</Markdown>
  ), [item.summaryMd, item.sources]);

  async function toggle() {
    setExpanded(!expanded);
    if (expanded || item.isRead || marking) return;
    setMarking(true);
    try {
      await onMarkRead(item.id);
    } finally {
      setMarking(false);
    }
  }

  const topic = showTopic && item.topicTitle;
  const firstSource = item.sources[0];
  return (
    <article className="border-b border-line bg-surface">
      <button
        ref={header}
        type="button"
        aria-expanded={expanded}
        onClick={() => void toggle()}
        className="group flex w-full cursor-pointer items-start gap-3 px-4 pt-4 text-left hover:bg-subtle/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-signal-500"
      >
        {topic && <TopicPortrait id={item.topicId} />}
        <span className="min-w-0 flex-1">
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
          <span className="mt-1 block text-title font-semibold text-balance wrap-anywhere text-fg">{item.title}</span>
          {!expanded && <span className="mt-1 line-clamp-4 wrap-anywhere text-[15px] leading-6 text-fg-2 empty:hidden">{preview}</span>}
          {!expanded && <span className="flex min-h-11 items-center justify-end gap-2 text-body-sm">
            {firstSource && (
              <span className="mr-auto inline-flex min-w-0 items-center gap-1 text-fg-3">
                <Link2 className="size-4 shrink-0" />
                <span className="truncate">{sourceHost(firstSource)}</span>
                {item.sources.length > 1 && <span className="shrink-0">等 {item.sources.length} 个来源</span>}
              </span>
            )}
            <span className="inline-flex shrink-0 items-center gap-0.5 font-medium text-signal-600 group-hover:text-signal-700">
              展开全文 <ChevronDown className="size-3.5" />
            </span>
          </span>}
        </span>
      </button>
      {expanded && (
        <div className={`pt-1 pr-4 ${topic ? "pl-[68px]" : "pl-4"}`}>
          <BriefSummary markdown={item.summaryMd} sources={item.sources} />
          {item.sources.length > 0 && (
            <div className="mt-3 divide-y divide-line rounded-control border border-line">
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
          <button
            type="button"
            aria-expanded="true"
            onClick={() => {
              header.current?.focus({ preventScroll: true });
              header.current?.scrollIntoView?.({ block: "nearest" });
              setExpanded(false);
            }}
            className="ml-auto flex h-11 cursor-pointer items-center gap-0.5 text-body-sm font-medium text-signal-600 hover:text-signal-700"
          >
            收起 <ChevronDown className="size-3.5 rotate-180" />
          </button>
        </div>
      )}
    </article>
  );
}

export function UpdatesFeed({
  updates,
  filter,
  selectedTopic,
  onMarkRead,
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
            <UpdateRow key={item.id} item={item} showTopic={!selectedTopic} onMarkRead={onMarkRead} />
          ))}
        </div>
      )}
    </div>
  );
}
