"use client";

import { useQuery } from "@tanstack/react-query";
import type { UserProfile } from "@watchx/shared";
import { AlertTriangle, Check, Radar } from "lucide-react";
import { useState } from "react";
import { SessionGate } from "@/components/session-gate";
import { Button } from "@/components/ui";
import { apiJson } from "@watchx/client";

interface Consent {
  handle: string;
  details: {
    clientName: string;
    clientDomain?: string;
    redirectHost: string;
    redirectIsLoopback: boolean;
    scope: string[];
  };
}

export default function AuthorizePage() {
  return <SessionGate>{(user) => <ConsentForm user={user} />}</SessionGate>;
}

function ConsentForm({ user }: { user: UserProfile }) {
  const [write, setWrite] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const { data, error } = useQuery({
    queryKey: ["consent", window.location.search],
    queryFn: async () => {
      const response = await apiJson<Consent | { redirectTo: string }>(`/api/oauth/consent${window.location.search}`, { method: "POST" });
      if ("redirectTo" in response) {
        window.location.replace(response.redirectTo);
        return null;
      }
      return response;
    },
    staleTime: Infinity,
  });

  async function decide(access: "deny" | "read" | "write") {
    if (!data || busy) return;
    setBusy(true);
    try {
      const { redirectTo } = await apiJson<{ redirectTo: string }>("/api/oauth/decision", {
        method: "POST", body: JSON.stringify({ handle: data.handle, userId: user.id, access }),
      });
      window.location.replace(redirectTo);
    } catch {
      setFailed(true);
    }
  }

  const client = data?.details;
  return (
    <main className="flex min-h-dvh items-center justify-center bg-canvas px-4 py-8">
      <section className="w-full max-w-md rounded-card border border-line bg-surface p-6 text-body-sm text-fg-2 shadow-card sm:p-8">
        <div className="mb-5 flex items-center gap-2 text-title font-semibold text-fg">
          <span className="rounded-control bg-ink p-2 text-white"><Radar className="size-5" /></span>WatchX
        </div>
        {error || failed ? (
          <p role="alert">无法完成授权。请检查登录状态，并从客户端重新连接。</p>
        ) : !client ? <p role="status">正在验证客户端…</p> : (
          <>
            <h1 className="wrap-anywhere text-title-lg font-semibold text-fg">允许 <bdi>{client.clientName}</bdi> 访问你的账号？</h1>
            <p className="mt-1 wrap-anywhere">{user.email}</p>
            <div className="my-5 space-y-1 rounded-control bg-subtle p-3 wrap-anywhere">
              <p>{client.clientDomain ? <>客户端域名：<strong>{client.clientDomain}</strong></> : "客户端自行注册，名称未经验证。"}</p>
              <p>回调地址：<strong><bdi>{client.redirectHost}</bdi></strong></p>
              {client.redirectIsLoopback && (
                <p className="flex gap-2 pt-1 text-warning-fg"><AlertTriangle className="mt-0.5 size-4 shrink-0" />授权将发回本机。请确认是你在本机发起的连接。</p>
              )}
            </div>
            <div className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-success-fg" />读取所有主题、追踪规则和动态，搜索历史更新</div>
            {(!client.scope.length || client.scope.includes("topics:write")) && (
              <label className="mt-3 flex cursor-pointer items-start gap-2">
                <input className="mt-0.5 size-4 shrink-0 accent-signal-600" type="checkbox" checked={write} onChange={(e) => setWrite(e.target.checked)} />
                <span>允许直接创建、修改、暂停和恢复主题<span className="mt-0.5 block text-caption text-fg-3">更改无需逐次确认。定时巡检会消耗额度。</span></span>
              </label>
            )}
            <p className="mt-5 border-t border-line pt-4 text-caption text-fg-3">退出登录后，客户端仍可续期访问。可随时在工作台的「Agent 连接」中撤销授权。</p>
            <div className="mt-5 flex gap-3">
              <Button size="lg" className="flex-1" disabled={busy} onClick={() => decide("deny")}>拒绝</Button>
              <Button size="lg" variant="primary" className="flex-1" disabled={busy} onClick={() => decide(write ? "write" : "read")}>
                {write ? "允许读写" : "允许只读"}
              </Button>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
