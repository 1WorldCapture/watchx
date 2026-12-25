"use client";

import type { ProposalActionType, TopicSpec } from "@watchx/shared";
import {
  AlertTriangle,
  Archive,
  Check,
  Clock,
  GitMerge,
  Layers,
  Loader2,
  Play,
  PlusCircle,
  RefreshCw,
  Split,
} from "lucide-react";
import { useState } from "react";
import { formatCadence, type TopicProposalItem } from "@/lib/api";
import { Badge, Button, Tag } from "./ui";

interface ProposalCardProps {
  proposal: TopicProposalItem;
  onConfirm: (proposalId: string, runNow: boolean) => Promise<void>;
  onReject: (proposalId: string) => Promise<void>;
}

// Action types share one neutral chip and differ by icon; only archive is red because it stops monitoring.
const ACTION_META: Record<ProposalActionType, { label: string; Icon: typeof Layers }> = {
  create: { label: "新建主题", Icon: PlusCircle },
  expand: { label: "扩展主题", Icon: Layers },
  merge: { label: "合并主题", Icon: GitMerge },
  split: { label: "拆分主题", Icon: Split },
  update_schedule: { label: "调整周期", Icon: Clock },
  archive: { label: "归档主题", Icon: Archive },
};

function SpecFields({ spec, showCadence }: { spec: TopicSpec; showCadence: boolean }) {
  return (
    <dl className="mt-3 grid grid-cols-[64px_1fr] gap-x-3 gap-y-2 text-body-sm">
      {spec.entities.length > 0 && (
        <>
          <dt className="text-fg-3">关注对象</dt>
          <dd className="flex flex-wrap gap-1.5">
            {spec.entities.map((e) => (
              <Tag key={e} kind="entity">
                {e}
              </Tag>
            ))}
          </dd>
        </>
      )}
      {spec.keywords.length > 0 && (
        <>
          <dt className="text-fg-3">关键词</dt>
          <dd className="flex flex-wrap gap-1.5">
            {spec.keywords.slice(0, 6).map((kw) => (
              <Tag key={kw} kind="keyword">
                #{kw}
              </Tag>
            ))}
          </dd>
        </>
      )}
      {spec.exclusions.length > 0 && (
        <>
          <dt className="text-fg-3">排除</dt>
          <dd className="flex flex-wrap gap-1.5">
            {spec.exclusions.map((ex) => (
              <Tag key={ex} kind="exclude">
                {ex}
              </Tag>
            ))}
          </dd>
        </>
      )}
      {showCadence && (
        <>
          <dt className="text-fg-3">周期</dt>
          <dd className="text-fg">{formatCadence(spec.cadenceMinutes)}</dd>
        </>
      )}
      <dt className="text-fg-3">何时汇报</dt>
      <dd className="text-fg-2">{spec.updateCriteria}</dd>
    </dl>
  );
}

export function ProposalCard({ proposal, onConfirm, onReject }: ProposalCardProps) {
  const [busyMode, setBusyMode] = useState<"confirm" | "confirm_run" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const meta = ACTION_META[proposal.actionType] ?? ACTION_META.create;
  const specs = proposal.payload.proposedSpecs ?? [];
  const isArchive = proposal.actionType === "archive";
  const busy = busyMode !== null;

  async function handleAction(kind: "confirm" | "confirm_run" | "reject") {
    setError(null);
    setBusyMode(kind);
    try {
      if (kind === "reject") {
        await onReject(proposal.id);
      } else {
        await onConfirm(proposal.id, kind === "confirm_run");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作失败，请重试");
    } finally {
      setBusyMode(null);
    }
  }

  return (
    <div
      className={`overflow-hidden rounded-card border bg-surface shadow-card transition-[border-color,box-shadow] duration-200 ease-wx ${
        busy ? "border-line" : "border-warning-line ring-3 ring-warning-bg"
      }`}
    >
      <div className="flex items-center gap-2 px-4 pt-3">
        <Badge tone={isArchive ? "danger" : "neutral"} icon={<meta.Icon className="h-3.5 w-3.5" />}>
          {meta.label}
        </Badge>
        <span className="ml-auto">
          {busy ? (
            <Badge
              tone="neutral"
              icon={<Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />}
            >
              执行中…
            </Badge>
          ) : (
            <Badge tone="warning">待你确认</Badge>
          )}
        </span>
      </div>

      <div className="px-4 pt-2.5 pb-3.5">
        <p className="text-title font-semibold text-fg">{proposal.diffSummary}</p>
        <p className="mt-1 text-body-sm text-fg-2">{proposal.payload.rationale}</p>

        {specs.length === 1 && specs[0] && <SpecFields spec={specs[0]} showCadence />}
        {specs.length > 1 &&
          specs.map((spec, idx) => (
            <div key={`${proposal.id}-spec-${idx}`} className="mt-3 border-t border-line pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-body-sm font-semibold text-fg">{spec.title}</span>
                <span className="inline-flex items-center gap-1 text-caption text-fg-2">
                  <Clock className="h-3.5 w-3.5" />
                  {formatCadence(spec.cadenceMinutes)}
                </span>
              </div>
              <SpecFields spec={spec} showCadence={false} />
            </div>
          ))}

        {error && (
          <div className="mt-3 flex items-start gap-2.5 rounded-control bg-danger-bg px-3 py-2.5 text-body-sm text-danger-fg">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-line bg-canvas px-4 py-3">
        {isArchive ? (
          <Button variant="danger" disabled={busy} onClick={() => void handleAction("confirm")}>
            {busyMode === "confirm" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
            ) : (
              <Archive className="h-3.5 w-3.5" />
            )}
            {busyMode === "confirm" ? "归档中…" : "确认归档"}
          </Button>
        ) : proposal.actionType === "create" ? (
          <>
            <Button variant="primary" disabled={busy} onClick={() => void handleAction("confirm_run")}>
              {busyMode === "confirm_run" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
              ) : error ? (
                <RefreshCw className="h-3.5 w-3.5" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              {busyMode === "confirm_run" ? "创建并巡检中…" : error ? "重试" : "确认并立即巡检"}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => void handleAction("confirm")}>
              <Check className="h-3.5 w-3.5" />
              {busyMode === "confirm" ? "创建中…" : "仅确认创建"}
            </Button>
          </>
        ) : (
          <Button variant="primary" disabled={busy} onClick={() => void handleAction("confirm")}>
            {busyMode === "confirm" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
            ) : (
              <Check className="h-3.5 w-3.5" />
            )}
            {busyMode === "confirm" ? "执行中…" : `确认${meta.label.slice(0, 2)}`}
          </Button>
        )}

        {!busy && (
          <>
            <Button variant="ghost" onClick={() => void handleAction("reject")}>
              暂不执行
            </Button>
            <span className="ml-auto hidden text-caption text-fg-3 sm:inline">也可以直接回复修改</span>
          </>
        )}
      </div>
    </div>
  );
}
