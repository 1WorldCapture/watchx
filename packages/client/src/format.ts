import type { ProposalActionType, TopicStatus } from "@watchx/shared";

/** Status colors, each with one meaning; see the tokens in @watchx/theme. */
export type Tone = "signal" | "success" | "warning" | "danger" | "hot" | "neutral";

export const PROPOSAL_ACTION_LABELS: Record<ProposalActionType, string> = {
  create: "新建主题",
  expand: "扩展主题",
  merge: "合并主题",
  split: "拆分主题",
  update_schedule: "调整周期",
  archive: "归档主题",
};

export const TOPIC_STATUS: Record<TopicStatus, { label: string; tone: Tone }> = {
  active: { label: "运行中", tone: "success" },
  paused: { label: "已暂停", tone: "warning" },
  archived: { label: "已归档", tone: "neutral" },
  merged: { label: "已合并", tone: "neutral" },
};

/** "刚刚" / "12 分钟前" / "3 小时前" / "昨天 14:50"; dates older than 7 days show as "12月18日". */
export function formatRelativeTime(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  const diffMinutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (diffMinutes < 1) return "刚刚";
  if (diffMinutes < 60) return `${diffMinutes} 分钟前`;
  if (diffMinutes < 24 * 60) return `${Math.floor(diffMinutes / 60)} 小时前`;

  const hhmm = date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayDiff = Math.ceil((startOfToday - date.getTime()) / 86_400_000);
  if (dayDiff <= 1) return `昨天 ${hhmm}`;
  if (dayDiff < 7) return `${dayDiff} 天前`;
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

export function formatCadence(minutes: number): string {
  if (minutes < 60) return `每 ${minutes} 分钟`;
  if (minutes % 1440 === 0) {
    const days = minutes / 1440;
    return days === 1 ? "每天" : `每 ${days} 天`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours === 1 ? "每小时" : `每 ${hours} 小时`;
  }
  return `每 ${minutes} 分钟`;
}
