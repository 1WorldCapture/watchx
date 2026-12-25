"use client";

import type { UserProfile } from "@watchx/shared";
import { AlertTriangle, Loader2, Radar } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Button } from "./ui";

interface AuthGateProps {
  onAuthenticated: (user: UserProfile) => void;
}

export function AuthGate({ onAuthenticated }: AuthGateProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const endpoint = mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const payload =
        mode === "login"
          ? { email, password }
          : { email, password, displayName: displayName.trim() || undefined };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        user?: UserProfile;
        error?: string;
      };
      if (!res.ok || !data.user) {
        setError(data.error ?? "认证失败，请检查输入信息");
        return;
      }
      onAuthenticated(data.user);
    } catch {
      setError("无法连接到后端服务，请确认 Worker 已启动");
    } finally {
      setSubmitting(false);
    }
  }

  const inputClass =
    "h-10 w-full rounded-control border border-line-strong bg-surface px-3 text-body text-fg outline-none placeholder:text-fg-3 focus:border-fg-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-500";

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

        <div className="mb-6 grid grid-cols-2 rounded-control bg-subtle p-1 text-body-sm" role="tablist">
          {(["login", "register"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => {
                setMode(m);
                setError(null);
              }}
              className={`h-8 rounded-tag font-medium transition-colors duration-[120ms] ${
                mode === m ? "bg-surface text-fg shadow-card" : "text-fg-2 hover:text-fg"
              }`}
            >
              {m === "login" ? "登录" : "注册账号"}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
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

          {error && (
            <div className="flex items-start gap-2.5 rounded-control bg-danger-bg px-3 py-2.5 text-body-sm text-danger-fg">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <Button type="submit" variant="primary" size="lg" disabled={submitting} className="w-full">
            {submitting && <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />}
            {submitting ? "处理中…" : mode === "login" ? "进入工作台" : "创建我的工作台"}
          </Button>
        </form>
      </div>
    </div>
  );
}
