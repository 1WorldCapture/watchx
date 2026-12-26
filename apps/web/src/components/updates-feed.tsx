"use client";

import type { TopicPortfolioItem, TopicStatus, UpdateImportance, UpdateSource } from "@watchx/shared";
import { Activity, AlertTriangle, ChevronDown, Pause, Play, RefreshCw } from "lucide-react";
import type { Root } from "mdast";
import { findAndReplace } from "mdast-util-find-and-replace";
import { toString } from "mdast-util-to-string";
import { useMemo, useState } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkCjkFriendly from "remark-cjk-friendly";
import remarkGfm from "remark-gfm";
import { type FeedUpdateItem, formatCadence, formatRelativeTime } from "@/lib/api";
import { Badge, Button, TopicStatusBadge } from "./ui";

interface UpdatesFeedProps {
  updates: FeedUpdateItem[];
  selectedTopic: TopicPortfolioItem | null;
  onMarkRead: (updateId: string) => Promise<void>;
  onTriggerRun?: (topicId: string) => Promise<string>;
  onToggleStatus?: (
    topicId: string,
    nextStatus: Extract<TopicStatus, "active" | "paused">,
  ) => Promise<void>;
}

// Most briefs are "medium", so only "high" gets a color; coloring every brief would make the whole feed colorful.
function ImportanceLabel({ importance }: { importance: UpdateImportance }) {
  if (importance === "high") return <Badge tone="hot">重要进展</Badge>;
  if (importance === "low") return <span className="shrink-0 text-fg-3">常规参考</span>;
  return <span className="shrink-0 text-fg-2">新进展</span>;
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
    <div className="brief-markdown text-body wrap-anywhere text-fg-2">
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

function UpdateCard({ item, showTopic, onMarkRead }: {
  item: FeedUpdateItem;
  showTopic: boolean;
  onMarkRead: UpdatesFeedProps["onMarkRead"];
}) {
  const [expanded, setExpanded] = useState(false);
  const [marking, setMarking] = useState(false);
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

  return (
    <article
      className={`rounded-card border bg-surface transition-[border-color,box-shadow] duration-200 ease-wx ${
        item.isRead ? "border-line" : "border-signal-100 shadow-[inset_3px_0_0_var(--color-signal-500)]"
      }`}
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => void toggle()}
        className="group block w-full cursor-pointer rounded-card px-4 py-3 text-left hover:bg-subtle/50 focus-visible:outline-2 focus-visible:outline-signal-500"
      >
        <span className="flex items-center gap-2 text-caption whitespace-nowrap text-fg-3">
          {!item.isRead && <span className="h-2 w-2 shrink-0 rounded-full bg-signal-500" aria-label="未读" />}
          {item.topicTitle && showTopic && (
            <span className="min-w-0 truncate font-medium text-fg">{item.topicTitle}</span>
          )}
          <ImportanceLabel importance={item.importance} />
          <time className="shrink-0" dateTime={item.createdAt} title={new Date(item.createdAt).toLocaleString()}>
            {formatRelativeTime(item.createdAt)}
          </time>
          <span className="ml-auto inline-flex shrink-0 items-center gap-1 group-hover:text-signal-700">
            {expanded ? "收起" : "展开"}
            <ChevronDown className={`h-3.5 w-3.5 transition-transform motion-reduce:transition-none ${expanded ? "rotate-180" : ""}`} />
          </span>
        </span>
        <span className={`mt-1 text-title font-semibold text-balance wrap-anywhere text-fg ${expanded ? "block" : "line-clamp-2"}`}>
          {item.title}
        </span>
        {!expanded && <span className="mt-1 block truncate text-body-sm text-fg-2 empty:hidden">{preview}</span>}
      </button>
      {expanded && (
        <div className="px-4 pb-4">
          <BriefSummary markdown={item.summaryMd} sources={item.sources} />
          {item.sources.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5 border-t border-line pt-3">
              {item.sources.map((src, idx) => (
                <a
                  key={`${item.id}-src-${idx}`}
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={src.url}
                  className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-tag bg-subtle pr-2.5 pl-2 text-caption text-fg-2 transition-colors hover:bg-muted hover:text-fg"
                >
                  <span className="font-semibold text-fg-3 tabular-nums">{idx + 1}</span>
                  <span className="truncate">
                    {sourceHost(src)}
                    {src.title ? ` · ${src.title}` : ""}
                  </span>
                </a>
              ))}
            </div>
          )}
        </div>
      )}
    </article>
  );
}

export function UpdatesFeed({
  updates,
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
    <div className="mx-auto w-full max-w-[680px] space-y-3">
      {selectedTopic && (
        <div className="rounded-card border border-line bg-surface p-4">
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
        <div className="rounded-card border border-dashed border-line-strong bg-surface px-6 py-8 text-center">
          <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-card bg-subtle text-fg-3">
            <Activity className="h-4 w-4" />
          </div>
          <div className="text-title font-semibold text-fg">还没有新进展</div>
          <p className="mx-auto mt-1 max-w-[320px] text-body-sm text-fg-2">
            {selectedTopic
              ? "后台会按周期自动巡检，有值得汇报的变化时出现在这里。"
              : "在主助手对话里创建关注主题后，后台会持续把去重后的新进展推送到这里。"}
          </p>
        </div>
      ) : (
        updates.map((item) => (
          <UpdateCard key={item.id} item={item} showTopic={!selectedTopic} onMarkRead={onMarkRead} />
        ))
      )}
    </div>
  );
}
