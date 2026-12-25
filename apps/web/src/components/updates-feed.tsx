"use client";

import type { TopicPortfolioItem, TopicStatus, UpdateImportance } from "@watchx/shared";
import {
  Activity,
  CheckCheck,
  ExternalLink,
  Loader2,
  Pause,
  Play,
  RefreshCw,
} from "lucide-react";
import { useState } from "react";
import { type FeedUpdateItem, formatCadence } from "@/lib/api";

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

const IMPORTANCE_BADGE: Record<UpdateImportance, { label: string; className: string }> = {
  high: { label: "重要进展", className: "bg-rose-50 text-rose-700 border-rose-200" },
  medium: { label: "新进展", className: "bg-blue-50 text-blue-700 border-blue-200" },
  low: { label: "常规参考", className: "bg-slate-100 text-slate-600 border-slate-200" },
};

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
    <div className="mx-auto w-full max-w-2xl space-y-4">
      {selectedTopic && (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-900">{selectedTopic.title}</h3>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    selectedTopic.status === "active"
                      ? "bg-emerald-100 text-emerald-700"
                      : "bg-slate-200 text-slate-600"
                  }`}
                >
                  {selectedTopic.status === "active" ? "运行中" : selectedTopic.status}
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">{selectedTopic.summary}</p>
              <div className="mt-2 text-[11px] text-slate-500">
                周期：{formatCadence(selectedTopic.cadenceMinutes)} · 规格 v
                {selectedTopic.currentSpecVersion}
                {selectedTopic.lastRunAt &&
                  ` · 上次巡检 ${new Date(selectedTopic.lastRunAt).toLocaleString()}`}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {onTriggerRun && (
                <button
                  type="button"
                  disabled={runningNow}
                  onClick={() => void handleRunNow()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-slate-800 disabled:opacity-50"
                >
                  {runningNow ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  {runningNow ? "巡检中..." : "立即巡检"}
                </button>
              )}

              {onToggleStatus &&
                (selectedTopic.status === "active" || selectedTopic.status === "paused") && (
                  <button
                    type="button"
                    disabled={toggling}
                    onClick={() => void handleToggleStatus()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
                  >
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
                  </button>
                )}
            </div>
          </div>

          {feedback && (
            <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-800">
              {feedback}
            </div>
          )}
          {error && (
            <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs text-red-700">
              {error}
            </div>
          )}
        </div>
      )}

      {updates.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-8 text-center">
          <Activity className="mx-auto mb-2 h-6 w-6 text-slate-400" />
          <div className="text-sm font-medium text-slate-800">暂无增量进展简报</div>
          <p className="mt-1 text-xs text-slate-500">
            {selectedTopic
              ? "点击上方「立即巡检」立刻跑一次抓取比对，或等待后台定时唤醒。"
              : "在「主助手对话」中创建关注主题后，后台 Topic Agent 会持续在这里输出去重后的增量简报。"}
          </p>
        </div>
      ) : (
        updates.map((item) => {
          const badge = IMPORTANCE_BADGE[item.importance] ?? IMPORTANCE_BADGE.medium;
          return (
            <article
              key={item.id}
              className={`rounded-2xl border bg-white p-4 shadow-2xs transition ${
                item.isRead ? "border-slate-200" : "border-blue-200 ring-1 ring-blue-100"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <div className="flex items-center gap-2">
                  {!item.isRead && <span className="h-2 w-2 rounded-full bg-blue-600" />}
                  {item.topicTitle && !selectedTopic && (
                    <span className="font-medium text-slate-800">{item.topicTitle}</span>
                  )}
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge.className}`}
                  >
                    {badge.label}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <span>{new Date(item.createdAt).toLocaleString()}</span>
                  {!item.isRead && (
                    <button
                      type="button"
                      onClick={() => void onMarkRead(item.id)}
                      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                    >
                      <CheckCheck className="h-3 w-3" />
                      标为已读
                    </button>
                  )}
                </div>
              </div>

              <h3 className="mt-2 text-sm font-semibold text-slate-900">{item.title}</h3>
              <div className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">
                {item.summaryMd}
              </div>

              {item.sources.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-100 pt-2.5">
                  {item.sources.map((src, idx) => (
                    <a
                      key={`${item.id}-src-${idx}`}
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex max-w-full items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-600 transition hover:border-slate-400 hover:text-slate-900"
                    >
                      <ExternalLink className="h-3 w-3 shrink-0" />
                      <span className="truncate">{src.title || src.siteName || src.url}</span>
                    </a>
                  ))}
                </div>
              )}
            </article>
          );
        })
      )}
    </div>
  );
}
