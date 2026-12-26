"use client";

import type { RegistrationMode, UserProfile } from "@watchx/shared";
import { AlertTriangle, CheckCircle2, Info, Loader2, Radar } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { fetchRegistrationMode, joinWaitlist } from "@/lib/api";
import { Button } from "./ui";

interface AuthGateProps {
  onAuthenticated: (user: UserProfile) => void;
}

type GateMode = "login" | "register" | "waitlist";

const INVITE_ERRORS: Record<string, string> = {
  invite_invalid: "邀请码无效或已被使用",
  invite_email_mismatch: "这个邀请码只能由受邀邮箱注册",
};

export function AuthGate({ onAuthenticated }: AuthGateProps) {
  const [mode, setMode] = useState<GateMode>("login");
  const [registrationMode, setRegistrationMode] = useState<RegistrationMode>("invite_only");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [waitlistNote, setWaitlistNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [joinedWaitlist, setJoinedWaitlist] = useState(false);

  useEffect(() => {
    const invite = new URLSearchParams(window.location.search).get("invite");
    if (invite) {
      setInviteCode(invite);
      setMode("register");
    }
    fetchRegistrationMode()
      .then(setRegistrationMode)
      .catch(() => undefined);
  }, []);

  const inviteOnly = registrationMode === "invite_only";
  const tabs: { key: GateMode; label: string }[] = inviteOnly
    ? [
        { key: "login", label: "登录" },
        { key: "register", label: "邀请注册" },
        { key: "waitlist", label: "加入 Waitlist" },
      ]
    : [
        { key: "login", label: "登录" },
        { key: "register", label: "注册账号" },
      ];

  function switchMode(next: GateMode) {
    setMode(next);
    setError(null);
    setNotice(null);
  }

  async function handleAuthSubmit() {
    const endpoint = mode === "login" ? "/api/auth/login" : "/api/auth/register";
    const payload =
      mode === "login"
        ? { email, password }
        : {
            email,
            password,
            displayName: displayName.trim() || undefined,
            inviteCode: inviteCode.trim() || undefined,
          };

    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as {
      user?: UserProfile;
      error?: string;
      code?: string;
    };
    if (data.code === "invite_required") {
      setRegistrationMode("invite_only");
      setMode("waitlist");
      setNotice("WatchX 目前仅限邀请注册。留下邮箱加入 waitlist，收到邀请链接后即可注册。");
      return;
    }
    if (!res.ok || !data.user) {
      setError((data.code && INVITE_ERRORS[data.code]) ?? data.error ?? "认证失败，请检查输入信息");
      return;
    }
    if (inviteCode) {
      const url = new URL(window.location.href);
      url.searchParams.delete("invite");
      window.history.replaceState(null, "", url);
    }
    onAuthenticated(data.user);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === "waitlist") {
        await joinWaitlist(email, waitlistNote.trim() || undefined);
        setJoinedWaitlist(true);
      } else {
        await handleAuthSubmit();
      }
    } catch {
      setError("无法连接到后端服务，请确认 Worker 已启动");
    } finally {
      setSubmitting(false);
    }
  }

  const inputClass =
    "h-10 w-full rounded-control border border-line-strong bg-surface px-3 text-body text-fg outline-none placeholder:text-fg-3 focus:border-fg-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-500";

  const submitLabel =
    mode === "login" ? "进入工作台" : mode === "register" ? "创建我的工作台" : "加入 Waitlist";

  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-md rounded-card border border-line bg-surface p-6 shadow-card sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-card bg-ink text-white">
            <Radar className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-title-lg font-semibold text-fg">WatchX</h1>
            <p className="text-caption text-fg-3">让 Agent 替你持续盯住关心的人和事</p>
          </div>
        </div>

        <div
          className={`mb-6 grid rounded-control bg-subtle p-1 text-body-sm ${tabs.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}
          role="tablist"
        >
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={mode === tab.key}
              onClick={() => switchMode(tab.key)}
              className={`h-8 rounded-tag font-medium transition-colors duration-[120ms] ${
                mode === tab.key ? "bg-surface text-fg shadow-card" : "text-fg-2 hover:text-fg"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {mode === "waitlist" && joinedWaitlist ? (
          <div className="space-y-4 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-success-dot" />
            <div>
              <h2 className="text-title font-semibold text-fg">已加入 Waitlist</h2>
              <p className="mt-1 text-body-sm text-fg-2">
                我们已记下 <span className="font-medium text-fg">{email}</span>。收到邀请链接后，打开它即可注册。
              </p>
            </div>
            <Button variant="secondary" className="w-full" onClick={() => switchMode("login")}>
              返回登录
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {notice && (
              <div className="flex items-start gap-2.5 rounded-control bg-signal-50 px-3 py-2.5 text-body-sm text-signal-700">
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{notice}</span>
              </div>
            )}

            {mode === "waitlist" && !notice && (
              <p className="text-body-sm text-fg-2">
                WatchX 目前仅限邀请注册。留下邮箱，名额开放时我们会给你发送邀请。
              </p>
            )}

            {mode === "register" && inviteOnly && (
              <label className="block">
                <span className="mb-1.5 block text-caption font-medium text-fg-2">邀请码</span>
                <input
                  type="text"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  placeholder="打开邀请链接会自动填入"
                  autoComplete="off"
                  className={`${inputClass} font-mono`}
                />
              </label>
            )}

            {mode === "register" && (
              <label className="block">
                <span className="mb-1.5 block text-caption font-medium text-fg-2">昵称（可选）</span>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="例如：Alex"
                  className={inputClass}
                />
              </label>
            )}

            <label className="block">
              <span className="mb-1.5 block text-caption font-medium text-fg-2">邮箱</span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className={inputClass}
              />
            </label>

            {mode === "waitlist" ? (
              <label className="block">
                <span className="mb-1.5 block text-caption font-medium text-fg-2">想用 WatchX 追踪什么（可选）</span>
                <textarea
                  value={waitlistNote}
                  onChange={(e) => setWaitlistNote(e.target.value)}
                  maxLength={500}
                  rows={3}
                  placeholder="例如：AI 芯片公司的融资和产品动态"
                  className={`${inputClass} h-auto py-2`}
                />
              </label>
            ) : (
              <label className="block">
                <span className="mb-1.5 block text-caption font-medium text-fg-2">密码</span>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="至少 8 位字符"
                  className={inputClass}
                />
              </label>
            )}

            {error && (
              <div className="flex items-start gap-2.5 rounded-control bg-danger-bg px-3 py-2.5 text-body-sm text-danger-fg">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <Button type="submit" variant="primary" size="lg" disabled={submitting} className="w-full">
              {submitting && <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />}
              {submitting ? "处理中…" : submitLabel}
            </Button>

            {mode === "register" && inviteOnly && (
              <p className="text-center text-caption text-fg-3">
                没有邀请码？
                <button
                  type="button"
                  onClick={() => switchMode("waitlist")}
                  className="font-medium text-signal-600 hover:text-signal-700"
                >
                  加入 Waitlist
                </button>
              </p>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
