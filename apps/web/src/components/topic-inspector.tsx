"use client";

import type { TopicStatus } from "@watchx/shared";
import { Archive, Clock, Loader2, MinusCircle, X, XCircle } from "lucide-react";
import {
  type AgentRunItem,
  formatCadence,
  formatRelativeTime,
  type TopicDetailResponse,
  type UsageSummary,
} from "@/lib/api";
import { Badge, Button, Tag } from "./ui";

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

// Success with nothing new stays neutral; only a run that produced a brief is blue, and failures are red.
function RunRow({ run }: { run: AgentRunItem }) {
  const inFlight = run.status === "running" || run.status === "queued";
  const failed = run.status === "failed" || run.status === "aborted";
  const produced = run.status === "succeeded" && run.hasNewUpdate;

  const icon = inFlight ? (
    <Loader2 className="h-3.5 w-3.5 animate-spin text-fg-3 motion-reduce:animate-none" />
  ) : failed ? (
    <XCircle className="h-3.5 w-3.5 text-danger-fg" />
  ) : produced ? (
    <span className="mx-[3px] h-2 w-2 rounded-full bg-signal-500" />
  ) : (
    <MinusCircle className="h-3.5 w-3.5 text-fg-3" />
  );
  const label = inFlight
    ? run.status === "queued"
      ? "排队中"
      : "巡检中…"
    : failed
      ? "执行失败"
      : produced
        ? "产出新简报"
        : "无新增进展";
  const labelClass = failed
    ? "font-medium text-danger-fg"
    : produced
      ? "font-medium text-signal-700"
      : inFlight
        ? "text-fg"
        : "text-fg-2";

  return (
    <div className="grid grid-cols-[14px_1fr_auto] items-center gap-x-2.5 border-b border-line py-2 text-body-sm last:border-b-0">
      <span className="flex justify-center">{icon}</span>
      <span className={labelClass}>{label}</span>
      <span className="text-caption text-fg-2 tabular-nums">
        {inFlight ? "进行中" : `${(run.durationMs / 1000).toFixed(1)}s`}
      </span>
      <span className="col-start-2 col-end-4 text-caption text-fg-3">
        <time dateTime={run.startedAt} title={new Date(run.startedAt).toLocaleString()}>
          {formatRelativeTime(run.startedAt)}
        </time>
      </span>
      {run.errorMessage && (
        <span className="col-start-2 col-end-4 text-caption text-danger-fg">{run.errorMessage}</span>
      )}
    </div>
  );
}

function Metric({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="rounded-control border border-line bg-surface px-3 py-2.5">
      <div className="text-caption text-fg-3">{label}</div>
      <div className="text-title-lg font-semibold tabular-nums">
        {value}
        {unit && <small className="ml-0.5 text-caption font-medium text-fg-3">{unit}</small>}
      </div>
    </div>
  );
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
      <div className="flex h-[52px] shrink-0 items-center justify-between border-b border-line px-4">
        <span className="text-body font-semibold text-fg">
          {selectedTopicId ? "追踪规则与巡检记录" : "工作台状态"}
        </span>
        {onClose && (
          <Button variant="icon" size="sm" onClick={onClose} aria-label="关闭详情" className="lg:hidden">
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {selectedTopicId ? (
          loadingDetail ? (
            <div className="space-y-2.5 py-2" aria-label="正在加载">
              <div className="h-3 w-1/3 animate-pulse rounded-tag bg-muted" />
              <div className="h-3 w-11/12 animate-pulse rounded-tag bg-subtle" />
              <div className="h-3 w-2/3 animate-pulse rounded-tag bg-subtle" />
            </div>
          ) : detail ? (
            <>
              <section>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-body font-semibold text-fg">
                    追踪规则 · 第 {detail.topic.currentSpecVersion} 版
                  </span>
                  <span className="inline-flex h-6 items-center gap-1 rounded-tag px-2 text-caption text-fg-2 ring-1 ring-line ring-inset">
                    <Clock className="h-3.5 w-3.5" />
                    {formatCadence(detail.topic.cadenceMinutes)}
                  </span>
                </div>
                {detail.spec && (
                  <>
                    <p className="mt-1.5 text-body-sm text-fg-2">{detail.spec.goal}</p>
                    <dl className="mt-3 grid grid-cols-[64px_1fr] gap-x-3 gap-y-2 text-body-sm">
                      {detail.spec.entities.length > 0 && (
                        <>
                          <dt className="text-fg-3">关注对象</dt>
                          <dd className="flex flex-wrap gap-1.5">
                            {detail.spec.entities.map((e) => (
                              <Tag key={e} kind="entity">
                                {e}
                              </Tag>
                            ))}
                          </dd>
                        </>
                      )}
                      {detail.spec.keywords.length > 0 && (
                        <>
                          <dt className="text-fg-3">关键词</dt>
                          <dd className="flex flex-wrap gap-1.5">
                            {detail.spec.keywords.map((kw) => (
                              <Tag key={kw} kind="keyword">
                                #{kw}
                              </Tag>
                            ))}
                          </dd>
                        </>
                      )}
                      {detail.spec.exclusions.length > 0 && (
                        <>
                          <dt className="text-fg-3">排除</dt>
                          <dd className="flex flex-wrap gap-1.5">
                            {detail.spec.exclusions.map((ex) => (
                              <Tag key={ex} kind="exclude">
                                {ex}
                              </Tag>
                            ))}
                          </dd>
                        </>
                      )}
                      <dt className="text-fg-3">何时汇报</dt>
                      <dd className="text-fg-2">{detail.spec.updateCriteria}</dd>
                    </dl>
                  </>
                )}
              </section>

              {detail.state && (
                <section className="mt-4 border-t border-line pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-body-sm font-semibold text-fg">已知进展</span>
                    <span className="text-caption text-fg-3">
                      已去重 <span className="tabular-nums">{detail.state.seenUrlsCount}</span> 个网址
                    </span>
                  </div>
                  <p className="mt-1.5 text-body-sm text-fg-2">
                    {detail.state.knownSummary || "首次巡检后会在这里记录已掌握的事实，之后只汇报新的部分。"}
                  </p>
                  {detail.state.consecutiveEmptyRuns > 0 && (
                    <p className="mt-1.5 text-caption text-fg-3">
                      已连续 <span className="tabular-nums">{detail.state.consecutiveEmptyRuns}</span> 次没有新进展
                    </p>
                  )}
                </section>
              )}

              <section className="mt-4 border-t border-line pt-4">
                <div className="mb-1 text-body-sm font-semibold text-fg">巡检记录</div>
                {detail.runs.length === 0 ? (
                  <p className="text-body-sm text-fg-3">还没有巡检过</p>
                ) : (
                  detail.runs.slice(0, 8).map((run) => <RunRow key={run.id} run={run} />)
                )}
              </section>

              {onArchiveTopic && detail.topic.status !== "archived" && (
                <div className="mt-4 border-t border-line pt-4">
                  <Button
                    variant="danger"
                    size="sm"
                    className="w-full"
                    onClick={() => void onArchiveTopic(detail.topic.id, "archived")}
                  >
                    <Archive className="h-3.5 w-3.5" />
                    归档主题
                  </Button>
                  <p className="mt-1.5 text-center text-caption text-fg-3">归档后停止后台巡检，已有简报会保留</p>
                </div>
              )}
            </>
          ) : (
            <p className="text-body-sm text-fg-3">无法读取这个主题的详情</p>
          )
        ) : (
          <div className="space-y-4">
            <section className="space-y-2 text-body-sm">
              <div className="flex items-center justify-between">
                <span className="text-fg-2">主助手模型</span>
                {llmConfigured ? <Badge tone="neutral">已就绪</Badge> : <Badge tone="warning">待配置密钥</Badge>}
              </div>
              <div className="flex items-center justify-between">
                <span className="text-fg-2">搜索与抓取</span>
                <span className="text-fg">TinyFish</span>
              </div>
            </section>

            <section className="border-t border-line pt-4">
              <div className="mb-2 text-body-sm font-semibold text-fg">用量（估算）</div>
              <div className="grid grid-cols-2 gap-2">
                <Metric label="估算消耗" value={(usage?.totalCredits ?? 0).toFixed(3)} unit="积分" />
                <Metric
                  label="累计运行"
                  value={((usage?.totalDurationMs ?? 0) / 1000).toFixed(1)}
                  unit="秒"
                />
                <Metric
                  label="Token 输入 / 输出"
                  value={`${usage?.totalInputTokens ?? 0}`}
                  unit={`/ ${usage?.totalOutputTokens ?? 0}`}
                />
                <Metric label="工具调用" value={`${usage?.totalToolUnits ?? 0}`} unit="次" />
              </div>
              <p className="mt-2 text-caption text-fg-3">
                共 <span className="tabular-nums">{usage?.eventCount ?? 0}</span> 条计量记录
              </p>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
