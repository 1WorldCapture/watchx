"use client";

import type { TopicStatus } from "@watchx/shared";
import {
  Archive,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  Loader2,
  X,
  XCircle,
} from "lucide-react";
import {
  formatCadence,
  type TopicDetailResponse,
  type UsageSummary,
} from "@/lib/api";

interface TopicInspectorProps {
  selectedTopicId: string | null;
  detail: TopicDetailResponse | null;
  loadingDetail: boolean;
  usage: UsageSummary | null;
  llmConfigured: boolean;
  onClose?: () => void;
  onArchiveTopic?: (
    topicId: string,
    status: Extract<TopicStatus, "active" | "paused" | "archived">,
  ) => Promise<void>;
}

export function TopicInspector({
  selectedTopicId,
  detail,
  loadingDetail,
  usage,
  llmConfigured,
  onClose,
  onArchiveTopic,
}: TopicInspectorProps) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5">
        <span className="text-sm font-semibold text-slate-900">
          {selectedTopicId ? "Topic 规格与执行轨迹" : "工作台运行状态"}
        </span>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-slate-500 hover:bg-slate-100 lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs text-slate-600">
        {selectedTopicId ? (
          loadingDetail ? (
            <div className="flex items-center justify-center py-8 text-slate-400">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              加载 Topic 详情...
            </div>
          ) : detail ? (
            <>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">
                    TopicSpec v{detail.topic.currentSpecVersion}
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-500">
                    <Clock className="h-3 w-3" />
                    {formatCadence(detail.topic.cadenceMinutes)}
                  </span>
                </div>
                {detail.spec && (
                  <div className="mt-2 space-y-2">
                    <p className="leading-relaxed text-slate-700">{detail.spec.goal}</p>

                    {detail.spec.entities.length > 0 && (
                      <div>
                        <div className="mb-1 text-[11px] font-medium text-slate-500">关注实体</div>
                        <div className="flex flex-wrap gap-1">
                          {detail.spec.entities.map((e) => (
                            <span
                              key={e}
                              className="rounded-md bg-white px-1.5 py-0.5 text-[11px] text-slate-700 ring-1 ring-slate-200"
                            >
                              {e}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {detail.spec.keywords.length > 0 && (
                      <div>
                        <div className="mb-1 text-[11px] font-medium text-slate-500">关键词</div>
                        <div className="flex flex-wrap gap-1">
                          {detail.spec.keywords.map((kw) => (
                            <span
                              key={kw}
                              className="rounded-md bg-slate-200/70 px-1.5 py-0.5 text-[11px] text-slate-700"
                            >
                              #{kw}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {detail.spec.exclusions.length > 0 && (
                      <div className="text-[11px] text-slate-500">
                        <span className="font-medium text-slate-700">排除噪音：</span>
                        {detail.spec.exclusions.join("、")}
                      </div>
                    )}

                    <div className="text-[11px] text-slate-500">
                      <span className="font-medium text-slate-700">汇报标准：</span>
                      {detail.spec.updateCriteria}
                    </div>
                  </div>
                )}
              </div>

              {detail.state && (
                <div className="space-y-2 rounded-xl border border-slate-200 p-3">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                    <Database className="h-3.5 w-3.5" />
                    增量记忆（TopicState）
                  </div>
                  <p className="leading-relaxed text-slate-600">
                    {detail.state.knownSummary || "尚未生成滚动记忆（首次巡检后自动填充）。"}
                  </p>
                  <div className="flex justify-between pt-1 text-[11px] text-slate-500">
                    <span>已去重 URL 数</span>
                    <span className="font-mono text-slate-800">{detail.state.seenUrlsCount}</span>
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-500">
                    <span>连续空扫次数</span>
                    <span className="font-mono text-slate-800">
                      {detail.state.consecutiveEmptyRuns}
                    </span>
                  </div>
                </div>
              )}

              <div className="space-y-2 rounded-xl border border-slate-200 p-3">
                <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                  <Cpu className="h-3.5 w-3.5" />
                  最近执行记录 ({detail.runs.length})
                </div>
                {detail.runs.length === 0 ? (
                  <div className="text-[11px] text-slate-400">暂无后台执行记录</div>
                ) : (
                  <div className="space-y-1.5">
                    {detail.runs.slice(0, 8).map((run) => {
                      const isInFlight = run.status === "running" || run.status === "queued";
                      const isSucceeded = run.status === "succeeded";
                      const statusLabel = isInFlight
                        ? run.status === "queued"
                          ? "排队中..."
                          : "巡检中..."
                        : isSucceeded
                          ? run.hasNewUpdate
                            ? "产出新简报"
                            : "无新增进展"
                          : "执行失败";

                      return (
                        <div
                          key={run.id}
                          className="rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-2 text-[11px]"
                        >
                          <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1 font-medium text-slate-800">
                              {isInFlight ? (
                                <Loader2 className="h-3 w-3 animate-spin text-blue-600" />
                              ) : isSucceeded ? (
                                <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                              ) : (
                                <XCircle className="h-3 w-3 text-rose-600" />
                              )}
                              {statusLabel}
                            </span>
                            <span className="font-mono text-slate-500">
                              {isInFlight ? "进行中" : `${(run.durationMs / 1000).toFixed(1)}s`}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[10px] text-slate-400">
                            {new Date(run.startedAt).toLocaleString()}
                          </div>
                          {run.errorMessage && (
                            <div className="mt-1 truncate text-[10px] text-rose-600">
                              {run.errorMessage}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {onArchiveTopic && detail.topic.status !== "archived" && (
                <button
                  type="button"
                  onClick={() => void onArchiveTopic(detail.topic.id, "archived")}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 transition hover:bg-rose-100"
                >
                  <Archive className="h-3.5 w-3.5" />
                  归档此主题（停止后台巡检）
                </button>
              )}
            </>
          ) : (
            <div className="text-slate-400">无法读取该 Topic 详情</div>
          )
        ) : (
          <div className="space-y-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="font-semibold text-slate-900">双层 Agent 运行底座</div>
              <p className="mt-1 leading-relaxed text-slate-500">
                Cloudflare Durable Objects + PiHarness。每位用户拥有独立隔离的工作区与 DO
                Alarm 定时唤醒器，空闲自动休眠。
              </p>
            </div>

            <div className="space-y-2 rounded-xl border border-slate-200 p-3">
              <div className="font-semibold text-slate-900">运行配置</div>
              <div className="flex justify-between">
                <span>平台模型状态</span>
                <span
                  className={`font-medium ${llmConfigured ? "text-emerald-700" : "text-amber-700"}`}
                >
                  {llmConfigured ? "已就绪" : "待配置密钥"}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Search / Fetch 引擎</span>
                <span className="font-mono text-slate-900">TinyFish</span>
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-slate-200 p-3">
              <div className="font-semibold text-slate-900">用量观测（Credits 账本）</div>
              <div className="flex justify-between">
                <span>估算总消耗</span>
                <span className="font-mono font-semibold text-slate-900">
                  {(usage?.totalCredits ?? 0).toFixed(3)} cr
                </span>
              </div>
              <div className="flex justify-between">
                <span>Token 输入 / 输出</span>
                <span className="font-mono text-slate-800">
                  {usage?.totalInputTokens ?? 0} / {usage?.totalOutputTokens ?? 0}
                </span>
              </div>
              <div className="flex justify-between">
                <span>工具调用单位</span>
                <span className="font-mono text-slate-800">{usage?.totalToolUnits ?? 0}</span>
              </div>
              <div className="flex justify-between">
                <span>累计运行耗时</span>
                <span className="font-mono text-slate-800">
                  {((usage?.totalDurationMs ?? 0) / 1000).toFixed(1)}s
                </span>
              </div>
              <div className="flex justify-between">
                <span>已记账事件数</span>
                <span className="font-mono text-slate-800">{usage?.eventCount ?? 0}</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
