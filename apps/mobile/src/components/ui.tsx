import { TOPIC_STATUS, type Tone, topicPortrait } from "@watchx/client";
import type { TopicStatus } from "@watchx/shared";
import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import Svg, { Circle, G, Path, Rect } from "react-native-svg";

/** Raw token colors, for props that take a color instead of a className (icons, spinners, SVG). */
export const color = {
  fg: "#15171a",
  fg2: "#4a4f57",
  fg3: "#6b7079",
  disabled: "#a3a8b0",
  line: "#e3e5e9",
  signal: "#2f80ed",
  signal600: "#1868d6",
  hot: "#f76b15",
  warning: "#e8a317",
  white: "#ffffff",
};

export function Logo({ size = 40 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32" fill="none">
      <Rect width={32} height={32} rx={8} fill="#0f172a" />
      <Circle cx={16} cy={16} r={8.5} stroke="#f8fafc" strokeWidth={1.8} />
      <Circle cx={16} cy={16} r={4.5} stroke="#94a3b8" strokeWidth={1.6} />
      <Circle cx={16} cy={16} r={1.8} fill="#2f80ed" />
      <Path d="M16 16L22 10" stroke="#2f80ed" strokeWidth={1.8} strokeLinecap="round" />
    </Svg>
  );
}

export function TopicPortrait({ id, size = 40 }: { id: string; size?: number }) {
  const p = topicPortrait(id);
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, overflow: "hidden", backgroundColor: p.sky }}>
      <Svg width={size} height={size} viewBox="0 0 40 40">
        <G transform={p.mirrored ? "translate(40 0) scale(-1 1)" : undefined}>
          <Circle cx={26} cy={p.sunY} r={6} fill="white" />
          <Path d={p.hillsPath} fill={p.hills} />
          <Path d={p.foregroundPath} fill={p.foreground} />
        </G>
      </Svg>
    </View>
  );
}

export function Avatar({ name, onPress, size = 32 }: { name: string; onPress?: () => void; size?: number }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="账户菜单"
      hitSlop={8}
      className="items-center justify-center rounded-full bg-signal-600"
      style={{ width: size, height: size }}
    >
      <Text className="text-body-sm font-semibold text-white">{name.trim().slice(0, 1).toUpperCase() || "?"}</Text>
    </Pressable>
  );
}

const TONE: Record<Tone, { badge: string; text: string; dot: string }> = {
  signal: { badge: "bg-signal-50", text: "text-signal-700", dot: "bg-signal-500" },
  success: { badge: "bg-success-bg", text: "text-success-fg", dot: "bg-success-dot" },
  warning: { badge: "bg-warning-bg", text: "text-warning-fg", dot: "bg-warning-dot" },
  danger: { badge: "bg-danger-bg", text: "text-danger-fg", dot: "bg-danger-dot" },
  hot: { badge: "bg-hot-bg", text: "text-hot-fg", dot: "bg-hot-dot" },
  neutral: { badge: "bg-subtle", text: "text-fg-2", dot: "bg-fg-disabled" },
};

/** Status = dot + text, never color alone. */
export function StatusText({ status }: { status: TopicStatus }) {
  const meta = TOPIC_STATUS[status];
  return (
    <View className="flex-row items-center gap-1.5">
      <View className={`size-1.5 rounded-full ${TONE[meta.tone].dot}`} />
      <Text className={`text-body-sm ${TONE[meta.tone].text}`}>{meta.label}</Text>
    </View>
  );
}

export function TopicStatusBadge({ status }: { status: TopicStatus }) {
  const meta = TOPIC_STATUS[status];
  return (
    <View className={`flex-row items-center gap-1.5 self-start rounded-tag px-2 py-0.5 ${TONE[meta.tone].badge}`}>
      <View className={`size-1.5 rounded-full ${TONE[meta.tone].dot}`} />
      <Text className={`text-caption font-medium ${TONE[meta.tone].text}`}>{meta.label}</Text>
    </View>
  );
}

export function PillButton({ label, onPress, variant = "secondary", disabled, icon }: {
  label: string;
  onPress: () => void;
  variant?: "primary" | "secondary";
  disabled?: boolean;
  icon?: ReactNode;
}) {
  const primary = variant === "primary";
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      className={`h-9 flex-row items-center justify-center gap-1.5 rounded-full px-4 ${
        primary ? "bg-ink active:bg-ink-hover" : "border border-line-strong bg-surface active:bg-subtle"
      } ${disabled ? "opacity-50" : ""}`}
    >
      {icon}
      <Text className={`text-body font-semibold ${primary ? "text-white" : "text-fg"}`}>{label}</Text>
    </Pressable>
  );
}

export function EmptyState({ title, body }: { title: string; body?: string }) {
  return (
    <View className="items-center px-8 py-16">
      <Text className="text-title font-semibold text-fg">{title}</Text>
      {body && <Text className="mt-1 text-center text-body text-fg-3">{body}</Text>}
    </View>
  );
}
