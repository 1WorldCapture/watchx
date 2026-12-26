"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { InviteItem, RegistrationMode, UserProfile, WaitlistItem } from "@watchx/shared";
import { ArrowLeft, Check, Copy, Loader2, Mail, Plus, Users } from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import {
  createInvite,
  fetchAdminSettings,
  fetchInvites,
  fetchRuntimeConfig,
  fetchWaitlist,
  formatRelativeTime,
  revokeInvite,
  updateRegistrationMode,
} from "@watchx/client";
import { AdminRuntimeConfigSection } from "./admin-runtime-config";
import { SessionGate } from "./session-gate";
import { useToast } from "./toast";
import type { Tone } from "@watchx/client";
import { Badge, Button } from "./ui";

const MODE_OPTIONS: { value: RegistrationMode; title: string; description: string }[] = [
  {
    value: "invite_only",
    title: "仅邀请注册",
    description: "只有持邀请链接的人能注册，其他人只能加入 waitlist。",
  },
  {
    value: "open",
    title: "开放注册",
    description: "任何人都可以直接注册账号。",
  },
];

const WAITLIST_STATUS: Record<WaitlistItem["status"], { label: string; tone: Tone }> = {
  waiting: { label: "等待中", tone: "warning" },
  invited: { label: "已邀请", tone: "signal" },
  registered: { label: "已注册", tone: "success" },
};

function inviteStatus(invite: InviteItem): { label: string; tone: Tone } {
  if (invite.usedAt) return { label: "已使用", tone: "success" };
  if (invite.revokedAt) return { label: "已撤销", tone: "neutral" };
  return { label: "待使用", tone: "signal" };
}

function Section({ title, meta, children }: { title: string; meta?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-card border border-line bg-surface shadow-card">
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3 sm:px-5">
        <h2 className="text-title font-semibold text-fg">{title}</h2>
        {meta}
      </div>
      {children}
    </section>
  );
}

export function AdminConsole() {
  return <SessionGate admin>{(user) => <AdminPanel user={user} />}</SessionGate>;
}

function AdminPanel({ user }: { user: UserProfile }) {
  const client = useQueryClient();
  const settings = useQuery({ queryKey: ["settings"], queryFn: fetchAdminSettings });
  const runtime = useQuery({ queryKey: ["runtime"], queryFn: fetchRuntimeConfig });
  const inviteList = useQuery({ queryKey: ["access", "invites"], queryFn: fetchInvites });
  const waitlistEntries = useQuery({ queryKey: ["access", "waitlist"], queryFn: fetchWaitlist });
  const queries = [settings, runtime, inviteList, waitlistEntries];
  const registrationMode = settings.data;
  const runtimeConfig = runtime.data;
  const invites = inviteList.data ?? [];
  const waitlist = waitlistEntries.data ?? [];
  const [savingMode, setSavingMode] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteNote, setInviteNote] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const { toast, showToast } = useToast();
  const [error, setError] = useState<string | null>(null);

  async function runAction(id: string, action: () => Promise<void>) {
    if (busyId) return;
    setBusyId(id);
    setError(null);
    try {
      await action();
      await client.invalidateQueries({ queryKey: ["access"] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作失败");
    } finally {
      setBusyId(null);
    }
  }

  async function copyInviteLink(code: string, message = "邀请链接已复制") {
    const link = `${window.location.origin}/?invite=${encodeURIComponent(code)}`;
    try {
      await navigator.clipboard.writeText(link);
      showToast(message);
    } catch {
      showToast(link);
    }
  }

  async function handleModeChange(mode: RegistrationMode) {
    if (mode === registrationMode || savingMode) return;
    setSavingMode(true);
    setError(null);
    try {
      client.setQueryData(["settings"], await updateRegistrationMode(mode));
      showToast(mode === "open" ? "已开放注册" : "已切换为仅邀请注册");
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSavingMode(false);
    }
  }

  function handleCreateInvite(e: FormEvent) {
    e.preventDefault();
    void runAction("create", async () => {
      const invite = await createInvite({
        email: inviteEmail.trim() || undefined,
        note: inviteNote.trim() || undefined,
      });
      setInviteEmail("");
      setInviteNote("");
      await copyInviteLink(invite.code, "邀请已生成，链接已复制");
    });
  }

  function handleInviteFromWaitlist(entry: WaitlistItem) {
    void runAction(entry.id, async () => {
      const invite = await createInvite({ email: entry.email, note: "来自 waitlist" });
      await copyInviteLink(invite.code, `已邀请 ${entry.email}，链接已复制`);
    });
  }

  function handleRevoke(invite: InviteItem) {
    void runAction(invite.id, async () => {
      await revokeInvite(invite.id);
      showToast("邀请已撤销");
    });
  }

  if (queries.some((query) => !query.isFetched)) {
    return (
      <div className="flex min-h-dvh items-center justify-center gap-2 bg-canvas text-body-sm text-fg-3">
        <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
        正在打开管理后台…
      </div>
    );
  }

  const waitingCount = waitlist.filter((w) => w.status === "waiting").length;
  const inputClass =
    "h-9 w-full rounded-control border border-line-strong bg-surface px-3 text-body-sm text-fg outline-none placeholder:text-fg-3 focus:border-fg-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-500";

  return (
    <div className="min-h-dvh bg-canvas">
      <header className="sticky top-0 z-10 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex h-[52px] max-w-[880px] items-center gap-2 px-4">
          <a
            href="/"
            aria-label="返回工作台"
            title="返回工作台"
            className="flex h-7 w-7 items-center justify-center rounded-tag text-fg-3 hover:bg-subtle hover:text-fg"
          >
            <ArrowLeft className="h-4 w-4" />
          </a>
          <h1 className="text-body font-semibold text-fg">管理后台</h1>
          <span className="ml-auto truncate text-caption text-fg-3">{user.email}</span>
        </div>
      </header>

      <main className="mx-auto max-w-[880px] space-y-4 px-3 py-4 sm:px-4 sm:py-6">
        {queries.some((query) => query.isError) && (
          <div role="alert" className="flex items-center justify-between rounded-control bg-danger-bg px-3 py-2 text-body-sm text-danger-fg">
            部分管理数据加载失败。
            <Button size="sm" onClick={() => void client.refetchQueries({ predicate: (q) => q.state.status === "error" })}>
              重试
            </Button>
          </div>
        )}
        {error && (
          <div className="rounded-control bg-danger-bg px-3 py-2.5 text-body-sm text-danger-fg">{error}</div>
        )}

        <Section
          title="注册设置"
          meta={savingMode ? <Loader2 className="h-4 w-4 animate-spin text-fg-3 motion-reduce:animate-none" /> : null}
        >
          <div className="grid gap-2 p-4 sm:grid-cols-2 sm:p-5" role="radiogroup" aria-label="注册方式">
            {MODE_OPTIONS.map((option) => {
              const selected = registrationMode === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={savingMode || !registrationMode}
                  onClick={() => void handleModeChange(option.value)}
                  className={`flex items-start gap-3 rounded-control border p-3 text-left transition-colors duration-[120ms] ${
                    selected ? "border-ink bg-subtle" : "border-line hover:border-line-strong"
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                      selected ? "border-ink bg-ink text-white" : "border-line-strong"
                    }`}
                  >
                    {selected && <Check className="h-3 w-3" strokeWidth={3} />}
                  </span>
                  <span>
                    <span className="block text-body-sm font-semibold text-fg">
                      {option.title}
                      {option.value === "invite_only" && <span className="ml-1.5 font-normal text-fg-3">默认</span>}
                    </span>
                    <span className="mt-0.5 block text-caption text-fg-2">{option.description}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </Section>

        {runtimeConfig && (
          <AdminRuntimeConfigSection
            config={runtimeConfig}
            onUpdated={(next) => client.setQueryData(["runtime"], next)}
            onToast={showToast}
            onError={setError}
          />
        )}

        <Section
          title="Waitlist"
          meta={
            <span className="flex items-center gap-1.5 text-caption text-fg-3">
              <Users className="h-3.5 w-3.5" />
              {waitlistEntries.data && `${waitingCount} 人等待 · 共 ${waitlist.length}`}
            </span>
          }
        >
          {waitlistEntries.data && waitlist.length === 0 ? (
            <p className="px-4 py-6 text-center text-body-sm text-fg-3 sm:px-5">还没有人加入 waitlist。</p>
          ) : (
            <ul className="divide-y divide-line">
              {waitlist.map((entry) => {
                const status = WAITLIST_STATUS[entry.status];
                return (
                  <li key={entry.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-5">
                    <div className="min-w-0 flex-1 basis-56">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-body-sm font-medium text-fg">{entry.email}</span>
                        <Badge tone={status.tone}>{status.label}</Badge>
                      </div>
                      <p className="mt-0.5 text-caption text-fg-3">
                        {formatRelativeTime(entry.createdAt)}加入
                        {entry.note && <span className="text-fg-2"> · {entry.note}</span>}
                      </p>
                    </div>
                    {entry.status === "waiting" && (
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={busyId !== null}
                        onClick={() => handleInviteFromWaitlist(entry)}
                      >
                        {busyId === entry.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
                        ) : (
                          <Mail className="h-3.5 w-3.5" />
                        )}
                        邀请
                      </Button>
                    )}
                    {entry.status === "invited" && entry.inviteCode && (
                      <Button size="sm" onClick={() => void copyInviteLink(entry.inviteCode!)}>
                        <Copy className="h-3.5 w-3.5" />
                        复制链接
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Section>

        <Section title="邀请" meta={inviteList.data && <span className="text-caption text-fg-3">共 {invites.length}</span>}>
          <form
            onSubmit={handleCreateInvite}
            className="grid gap-2 border-b border-line p-4 sm:grid-cols-[1fr_1fr_auto] sm:p-5"
          >
            <input
              type="email"
              disabled={busyId === "create"}
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="绑定邮箱（可选，留空则任何邮箱可用）"
              aria-label="绑定邮箱"
              className={inputClass}
            />
            <input
              type="text"
              disabled={busyId === "create"}
              value={inviteNote}
              onChange={(e) => setInviteNote(e.target.value)}
              maxLength={200}
              placeholder="备注（可选）"
              aria-label="备注"
              className={inputClass}
            />
            <Button type="submit" variant="primary" disabled={busyId !== null} className="h-9">
              {busyId === "create" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              生成邀请链接
            </Button>
          </form>

          {inviteList.data && invites.length === 0 ? (
            <p className="px-4 py-6 text-center text-body-sm text-fg-3 sm:px-5">还没有生成过邀请。</p>
          ) : (
            <ul className="divide-y divide-line">
              {invites.map((invite) => {
                const status = inviteStatus(invite);
                const usable = !invite.usedAt && !invite.revokedAt;
                return (
                  <li key={invite.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-5">
                    <div className="min-w-0 flex-1 basis-56">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-body-sm font-medium text-fg">
                          {invite.email ?? "任意邮箱"}
                        </span>
                        <Badge tone={status.tone}>{status.label}</Badge>
                      </div>
                      <p className="mt-0.5 truncate text-caption text-fg-3">
                        <span className="font-mono">{invite.code}</span>
                        {" · "}
                        {invite.usedAt
                          ? `${invite.usedByEmail ?? "已删除用户"} ${formatRelativeTime(invite.usedAt)}注册`
                          : `${formatRelativeTime(invite.createdAt)}生成`}
                        {invite.note && ` · ${invite.note}`}
                      </p>
                    </div>
                    {usable && (
                      <div className="flex gap-1.5">
                        <Button size="sm" onClick={() => void copyInviteLink(invite.code)}>
                          <Copy className="h-3.5 w-3.5" />
                          复制链接
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={busyId !== null}
                          onClick={() => handleRevoke(invite)}
                        >
                          撤销
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Section>
      </main>

      {toast}
    </div>
  );
}
