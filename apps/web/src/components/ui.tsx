import type { TopicStatus } from "@watchx/shared";
import type { ButtonHTMLAttributes, ReactNode } from "react";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "icon";
type ButtonSize = "sm" | "md" | "lg";

const BUTTON_VARIANT: Record<ButtonVariant, string> = {
  primary: "border-transparent bg-ink text-white hover:bg-ink-hover",
  secondary: "border-line-strong bg-surface text-fg hover:bg-subtle",
  ghost: "border-transparent bg-transparent text-fg-2 hover:bg-subtle hover:text-fg",
  danger: "border-danger-line bg-surface text-danger-fg hover:bg-danger-bg",
  icon: "border-transparent bg-transparent text-fg-3 hover:bg-subtle hover:text-fg",
};

const BUTTON_SIZE: Record<ButtonSize, string> = {
  sm: "h-7 gap-1.5 rounded-tag px-2.5 text-caption",
  md: "h-8 gap-1.5 rounded-control px-3 text-body-sm",
  lg: "h-10 gap-2 rounded-control px-4 text-body",
};

const ICON_SIZE: Record<ButtonSize, string> = {
  sm: "h-7 w-7 rounded-tag",
  md: "h-8 w-8 rounded-control",
  lg: "h-10 w-10 rounded-control",
};

export function Button({
  variant = "secondary",
  size = "md",
  className = "",
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize }) {
  const sizing = variant === "icon" ? ICON_SIZE[size] : BUTTON_SIZE[size];
  return (
    <button
      type={type}
      className={`inline-flex shrink-0 items-center justify-center border font-medium whitespace-nowrap transition-colors duration-[120ms] ease-wx focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-500 disabled:cursor-not-allowed disabled:border-transparent disabled:bg-subtle disabled:text-fg-disabled ${BUTTON_VARIANT[variant]} ${sizing} ${className}`}
      {...props}
    />
  );
}

export type Tone = "signal" | "success" | "warning" | "danger" | "hot" | "neutral";

const BADGE_TONE: Record<Tone, { badge: string; dot: string }> = {
  signal: { badge: "bg-signal-50 text-signal-700", dot: "bg-signal-500" },
  success: { badge: "bg-success-bg text-success-fg", dot: "bg-success-dot" },
  warning: { badge: "bg-warning-bg text-warning-fg", dot: "bg-warning-dot" },
  danger: { badge: "bg-danger-bg text-danger-fg", dot: "bg-danger-dot" },
  hot: { badge: "bg-hot-bg text-hot-fg", dot: "bg-hot-dot" },
  neutral: { badge: "bg-subtle text-fg-2", dot: "bg-fg-disabled" },
};

/** Status = dot (or icon) + text, never color alone. */
export function Badge({
  tone,
  icon,
  live = false,
  className = "",
  children,
}: {
  tone: Tone;
  icon?: ReactNode;
  live?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const t = BADGE_TONE[tone];
  return (
    <span
      className={`inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded-full px-2 text-caption font-medium whitespace-nowrap ${t.badge} ${className}`}
    >
      {icon ?? <StatusDot tone={tone} live={live} />}
      {children}
    </span>
  );
}

export function StatusDot({ tone, live = false }: { tone: Tone; live?: boolean }) {
  return (
    <span
      className={`h-1.5 w-1.5 shrink-0 rounded-full ${BADGE_TONE[tone].dot} ${live ? "animate-live motion-reduce:animate-none" : ""}`}
    />
  );
}

export function CountBadge({ tone, children }: { tone: "signal" | "warning"; children: ReactNode }) {
  return (
    <span
      className={`inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-caption font-semibold tabular-nums ${
        tone === "signal" ? "bg-signal-600 text-white" : "bg-warning-bg text-warning-fg"
      }`}
    >
      {children}
    </span>
  );
}

const TAG_KIND = {
  entity: "bg-muted font-medium text-fg",
  keyword: "bg-surface text-fg-2 ring-1 ring-line ring-inset",
  exclude: "bg-surface text-fg-3 line-through decoration-fg-disabled ring-1 ring-line ring-inset",
} as const;

export function Tag({ kind, children }: { kind: keyof typeof TAG_KIND; children: ReactNode }) {
  return (
    <span
      className={`inline-flex h-6 items-center gap-1 rounded-tag px-2 text-caption whitespace-nowrap ${TAG_KIND[kind]}`}
    >
      {children}
    </span>
  );
}

export const TOPIC_STATUS: Record<TopicStatus, { label: string; tone: Tone }> = {
  active: { label: "运行中", tone: "success" },
  paused: { label: "已暂停", tone: "warning" },
  archived: { label: "已归档", tone: "neutral" },
  merged: { label: "已合并", tone: "neutral" },
};

export function TopicStatusBadge({ status }: { status: TopicStatus }) {
  const meta = TOPIC_STATUS[status];
  return (
    <Badge tone={meta.tone} live={status === "active"}>
      {meta.label}
    </Badge>
  );
}
