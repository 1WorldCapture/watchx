"use client";

import type { TopicPortfolioItem, TopicStatus, UpdateSource } from "@watchx/shared";
import { Activity, AlertTriangle, ArrowLeft, ArrowUpRight, Flame, Link2, Pause, Play, RefreshCw, Sparkles } from "lucide-react";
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

// Stable, local topic portraits: no third-party requests as the timeline scrolls.
const landscapes = [
  ["#94d5ff", "#4289ed", "#143a91"], ["#ffcca6", "#fb8060", "#9b3657"],
  ["#8de4d7", "#15ac9c", "#075563"], ["#323675", "#7766dc", "#14183d"],
  ["#eed0fc", "#b284ef", "#6035ad"], ["#ffe8a4", "#8fc096", "#206655"],
];

export function TopicPortrait({ id, className = "size-10" }: { id: string; className?: string }) {
  let seed = 0;
  for (const char of id) seed = (seed * 31 + char.charCodeAt(0)) >>> 0;
  const [sky, hills, foreground] = landscapes[seed % landscapes.length]!;
  return (
    <svg aria-hidden="true" viewBox="0 0 40 40" className={`shrink-0 rounded-full ${className}`} style={{ backgroundColor: sky }}>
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

// Plain-text preview of the opening prose. Briefs often open with a heading, a bold label such as
// "**时间线**", or a sentence ending in "：" that introduces a list, so keep reading past those.
function remarkPreview(sources: UpdateSource[]) {
  return (tree: Root) => {
    findAndReplace(tree, [/\s*\[(\d+)\]/g, (_, index: string) => sources[Number(index) - 1] ? "" : false],
      { ignore: ["link", "linkReference"] });
    const parts: string[] = [];
    for (const node of tree.children) {
      if (parts.join("").length > 200) break;
      if (node.type === "paragraph") {
        const label = node.children.every((child) => child.type === "strong" || (child.type === "text" && !child.value.trim()));
        if (!label) parts.push(toString(node, { includeHtml: false }));
      } else if (node.type === "list") {
        parts.push(...node.children.map((item) => toString(item, { includeHtml: false })));
      } else if (node.type === "blockquote") {
        parts.push(toString(node, { includeHtml: false }));
      }
    }
    tree.children = [{ type: "text", value: parts.join(" ") }];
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
  const preview = useMemo(() => (
    <Markdown remarkPlugins={[remarkGfm, remarkCjkFriendly, [remarkPreview, item.sources]]}>{item.summaryMd}</Markdown>
  ), [item.summaryMd, item.sources]);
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

const ASK_SUGGESTIONS = ["这条动态意味着什么？", "接下来我该重点关注什么？", "调整这个主题的追踪规则"];

/** One update on its own page, with a composer that continues the conversation with the master agent. */
export function UpdateDetail({ item, onBack, onAsk }: {
  item: FeedUpdateItem;
  onBack: () => void;
  onAsk: (message: string) => void;
}) {
  const [question, setQuestion] = useState("");
  function ask(text: string) {
    if (!text.trim()) return;
    onAsk(`关于主题「${item.topicTitle ?? "未命名主题"}」的动态「${item.title}」（主题 ID：${item.topicId}，动态 ID：${item.id}）：${text.trim()}`);
  }

  return (
    <div className="mx-auto w-full max-w-[680px]">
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
        {item.sources.length > 0 && (
          <div className="mt-4 divide-y divide-line rounded-card border border-line">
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
        <p className="mt-4 text-body-sm text-fg-3">
          {new Date(item.createdAt).toLocaleString("zh-CN", { dateStyle: "medium", timeStyle: "short" })}
          {item.sources.length > 0 && ` · ${item.sources.length} 个来源`}
        </p>
      </article>

      <form
        onSubmit={(event) => { event.preventDefault(); ask(question); }}
        className="border-y border-line px-4 py-3"
      >
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-ink text-white">
            <Sparkles className="size-[18px]" />
          </span>
          <textarea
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
            placeholder="就这条动态问主助手，比如它意味着什么、接下来要盯什么…"
            className="min-h-10 flex-1 resize-none bg-transparent py-2 text-[15px] leading-6 text-fg outline-none placeholder:text-fg-3"
          />
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2 pl-[52px]">
          {ASK_SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => ask(suggestion)}
              className="h-8 cursor-pointer rounded-full border border-line-strong px-3 text-body-sm text-fg-2 hover:bg-subtle hover:text-fg"
            >
              {suggestion}
            </button>
          ))}
          <Button type="submit" variant="primary" disabled={!question.trim()} className="ml-auto rounded-full px-4">
            提问
          </Button>
        </div>
      </form>
      <p className="px-4 py-3 text-caption text-fg-3">提问会带上这条动态，在主助手对话里继续。</p>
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
