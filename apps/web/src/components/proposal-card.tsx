"use client";

import type { ProposalActionType } from "@watchx/shared";
import { Check, Clock, GitMerge, Layers, Play, PlusCircle, Split, X } from "lucide-react";
import { useState } from "react";
import { formatCadence, type TopicProposalItem } from "@/lib/api";

interface ProposalCardProps {
  proposal: TopicProposalItem;
  onConfirm: (proposalId: string, runNow: boolean) => Promise<void>;
  onReject: (proposalId: string) => Promise<void>;
}

const ACTION_META: Record<
  ProposalActionType,
  { label: string; tone: string }
> = {
  create: { label: "新建主题", tone: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  expand: { label: "扩展已有主题", tone: "bg-blue-50 text-blue-700 border-blue-200" },
  merge: { label: "合并主题", tone: "bg-indigo-50 text-indigo-700 border-indigo-200" },
  split: { label: "拆分重构", tone: "bg-amber-50 text-amber-700 border-amber-200" },
  update_schedule: { label: "调整周期", tone: "bg-slate-100 text-slate-700 border-slate-200" },
  archive: { label: "归档主题", tone: "bg-rose-50 text-rose-700 border-rose-200" },
};

function ActionIcon({ type }: { type: ProposalActionType }) {
  switch (type) {
    case "create":
      return <PlusCircle className="h-3.5 w-3.5" />;
    case "merge":
      return <GitMerge className="h-3.5 w-3.5" />;
    case "split":
      return <Split className="h-3.5 w-3.5" />;
    case "update_schedule":
      return <Clock className="h-3.5 w-3.5" />;
    default:
      return <Layers className="h-3.5 w-3.5" />;
  }
}

export function ProposalCard({ proposal, onConfirm, onReject }: ProposalCardProps) {
  const [busyMode, setBusyMode] = useState<"confirm" | "confirm_run" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const meta = ACTION_META[proposal.actionType] ?? ACTION_META.create;
  const specs = proposal.payload.proposedSpecs ?? [];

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
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${meta.tone}`}
        >
          <ActionIcon type={proposal.actionType} />
          {meta.label}
        </span>
        <span className="text-[11px] text-slate-400">待你确认</span>
      </div>

      <p className="mt-2.5 text-sm font-medium text-slate-900">{proposal.diffSummary}</p>
      <p className="mt-1 text-xs leading-relaxed text-slate-600">{proposal.payload.rationale}</p>

      {specs.length > 0 && (
        <div className="mt-3 space-y-2">
          {specs.map((spec, idx) => (
            <div
              key={`${proposal.id}-spec-${idx}`}
              className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">{spec.title}</span>
                <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-[11px] text-slate-600 ring-1 ring-slate-200">
                  <Clock className="h-3 w-3" />
                  {formatCadence(spec.cadenceMinutes)}
                </span>
              </div>
              <p className="mt-1 text-slate-600">{spec.goal}</p>
              {(spec.entities.length > 0 || spec.keywords.length > 0) && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {spec.entities.map((entity) => (
                    <span
                      key={entity}
                      className="rounded-md bg-slate-900/5 px-1.5 py-0.5 text-[11px] font-medium text-slate-700"
                    >
                      {entity}
                    </span>
                  ))}
                  {spec.keywords.slice(0, 6).map((kw) => (
                    <span
                      key={kw}
                      className="rounded-md bg-white px-1.5 py-0.5 text-[11px] text-slate-500 ring-1 ring-slate-200"
                    >
                      #{kw}
                    </span>
                  ))}
                </div>
              )}
              <div className="mt-2 text-[11px] text-slate-500">
                <span className="font-medium text-slate-700">汇报标准：</span>
                {spec.updateCriteria}
              </div>
            </div>
          ))}
        </div>
      )}

      {error && (
        <p className="mt-2.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs text-red-700">
          {error}
        </p>
      )}

      <div className="mt-3.5 flex flex-wrap items-center gap-2">
        {proposal.actionType === "create" ? (
          <>
            <button
              type="button"
              disabled={busyMode !== null}
              onClick={() => void handleAction("confirm_run")}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-slate-800 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {busyMode === "confirm_run" ? "创建并巡检中..." : "确认并立即巡检一次"}
            </button>
            <button
              type="button"
              disabled={busyMode !== null}
              onClick={() => void handleAction("confirm")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 transition hover:bg-slate-50 disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              {busyMode === "confirm" ? "处理中..." : "仅确认创建"}
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={busyMode !== null}
            onClick={() => void handleAction("confirm")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-slate-800 disabled:opacity-50"
          >
            <Check className="h-3.5 w-3.5" />
            {busyMode === "confirm" ? "执行中..." : "确认执行变更"}
          </button>
        )}

        <button
          type="button"
          disabled={busyMode !== null}
          onClick={() => void handleAction("reject")}
          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-50"
        >
          <X className="h-3.5 w-3.5" />
          {busyMode === "reject" ? "取消中..." : "暂不执行"}
        </button>
      </div>
    </div>
  );
}
