import { formatCadence, PROPOSAL_ACTION_LABELS } from "@watchx/client";
import type { TopicProposalRecord } from "@watchx/shared";
import { useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { color } from "./ui";

type Action = "confirm" | "confirm_run" | "reject";

/** A change the master agent proposes. Nothing changes until the user confirms it here. */
export function ProposalCard({ proposal, onConfirm, onReject }: {
  proposal: TopicProposalRecord;
  onConfirm: (proposalId: string, runNow: boolean) => Promise<unknown>;
  onReject: (proposalId: string) => Promise<unknown>;
}) {
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);
  const specs = proposal.payload.proposedSpecs ?? [];
  const isArchive = proposal.actionType === "archive";
  const label = PROPOSAL_ACTION_LABELS[proposal.actionType] ?? PROPOSAL_ACTION_LABELS.create;

  async function act(kind: Action) {
    setError(null);
    setBusy(kind);
    try {
      if (kind === "reject") await onReject(proposal.id);
      else await onConfirm(proposal.id, kind === "confirm_run");
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作失败，请重试");
    } finally {
      setBusy(null);
    }
  }

  const primary = isArchive
    ? { kind: "confirm" as const, text: busy === "confirm" ? "归档中…" : "确认归档" }
    : proposal.actionType === "create"
      ? { kind: "confirm_run" as const, text: busy === "confirm_run" ? "创建并巡检中…" : error ? "重试" : "确认并立即巡检" }
      : { kind: "confirm" as const, text: busy === "confirm" ? "执行中…" : `确认${label.slice(0, 2)}` };

  return (
    <View className={`overflow-hidden rounded-card border bg-surface ${busy ? "border-line" : "border-warning-line"}`}>
      <View className="flex-row items-center gap-2 px-4 pt-3">
        <View className={`rounded-tag px-2 py-0.5 ${isArchive ? "bg-danger-bg" : "bg-subtle"}`}>
          <Text className={`text-caption font-medium ${isArchive ? "text-danger-fg" : "text-fg-2"}`}>{label}</Text>
        </View>
        <View className="ml-auto rounded-tag bg-warning-bg px-2 py-0.5">
          <Text className="text-caption font-medium text-warning-fg">{busy ? "执行中…" : "待你确认"}</Text>
        </View>
      </View>
      <View className="px-4 pb-3.5 pt-2.5">
        <Text className="text-title font-semibold text-fg">{proposal.diffSummary}</Text>
        <Text className="mt-1 text-body-sm text-fg-2">{proposal.payload.rationale}</Text>
        {specs.map((spec, index) => (
          <View key={index} className="mt-3 flex-row items-center justify-between gap-2 border-t border-line pt-3">
            <Text className="flex-1 text-body-sm font-semibold text-fg">{spec.title}</Text>
            <Text className="text-caption text-fg-2">{formatCadence(spec.cadenceMinutes)}</Text>
          </View>
        ))}
        {error && <Text className="mt-3 rounded-control bg-danger-bg px-3 py-2.5 text-body-sm text-danger-fg">{error}</Text>}
      </View>
      <View className="flex-row flex-wrap items-center gap-2 border-t border-line bg-canvas px-4 py-3">
        <Pressable
          onPress={() => void act(primary.kind)}
          disabled={busy !== null}
          className={`h-9 flex-row items-center gap-1.5 rounded-control px-3 ${isArchive ? "border border-danger-line bg-surface" : "bg-ink"}`}
        >
          {busy === primary.kind && <ActivityIndicator size="small" color={isArchive ? color.fg3 : color.white} />}
          <Text className={`text-body font-semibold ${isArchive ? "text-danger-fg" : "text-white"}`}>{primary.text}</Text>
        </Pressable>
        {proposal.actionType === "create" && (
          <Pressable onPress={() => void act("confirm")} disabled={busy !== null} className="h-9 justify-center rounded-control border border-line-strong bg-surface px-3">
            <Text className="text-body font-semibold text-fg">{busy === "confirm" ? "创建中…" : "仅确认创建"}</Text>
          </Pressable>
        )}
        {!busy && (
          <Pressable onPress={() => void act("reject")} className="h-9 justify-center px-2">
            <Text className="text-body text-fg-2">暂不执行</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}
