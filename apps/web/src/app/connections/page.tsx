"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { ArrowLeft, Copy, Plug } from "lucide-react";
import { useState } from "react";
import { SessionGate } from "@/components/session-gate";
import { Button } from "@/components/ui";
import { apiJson } from "@watchx/client";

interface GrantPage {
  endpoint: string;
  cursor?: string;
  grants: {
    id: string; clientName: string; redirectHost: string; clientDomain?: string;
    scope: string[]; createdAt: number;
  }[];
}

export default function ConnectionsPage() {
  return <SessionGate>{(user) => <Connections email={user.email} />}</SessionGate>;
}

function Connections({ email }: { email: string }) {
  const [copyLabel, setCopyLabel] = useState("复制");
  const [pending, setPending] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [revoked, setRevoked] = useState<string[]>([]);
  const { data, error, hasNextPage, fetchNextPage, isFetching } = useInfiniteQuery({
    queryKey: ["grants"], initialPageParam: "",
    queryFn: ({ pageParam }) => apiJson<GrantPage>(`/api/oauth/grants?cursor=${encodeURIComponent(pageParam)}`),
    getNextPageParam: (page) => page.cursor,
  });
  const endpoint = data?.pages[0]?.endpoint;
  const grants = data?.pages.flatMap((page) => page.grants).filter((item) => !revoked.includes(item.id));

  async function revoke(id: string) {
    if (!window.confirm("撤销后，这个客户端需要重新授权才能访问你的账号。已设置的巡检会继续运行。确认撤销？")) return;
    setPending(id);
    setFailed(false);
    try {
      await apiJson(`/api/oauth/grants/${encodeURIComponent(id)}`, { method: "DELETE" });
      setRevoked((ids) => [...ids, id]);
    } catch {
      setFailed(true);
    } finally {
      setPending(undefined);
    }
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-8 text-body-sm text-fg-2 sm:py-14">
      <a href="/" className="inline-flex items-center gap-1 hover:text-fg"><ArrowLeft className="size-4" />返回工作台</a>
      <h1 className="mt-6 flex items-center gap-2 text-title-lg font-semibold text-fg"><Plug className="size-5" />Agent 连接</h1>
      <p className="mt-1 wrap-anywhere">{email}</p>
      {endpoint && (
        <section className="mt-6 rounded-card border border-line bg-surface p-5 shadow-card">
          <h2 className="text-body font-semibold text-fg">远程 MCP 地址</h2>
          <p className="mt-1">在客户端添加 Streamable HTTP 服务，粘贴地址，然后在浏览器中授权。</p>
          <div className="mt-3 flex items-center gap-2 rounded-control bg-subtle p-2 pl-3">
            <code className="min-w-0 flex-1 break-all text-fg">{endpoint}</code>
            <Button size="sm" onClick={async () => {
              try { await navigator.clipboard.writeText(endpoint); setCopyLabel("已复制"); }
              catch { setCopyLabel("请手动复制"); }
            }}><Copy className="size-3.5" />{copyLabel}</Button>
          </div>
        </section>
      )}
      <h2 className="mt-8 mb-3 text-body font-semibold text-fg">已授权的客户端</h2>
      {grants?.map((grant) => (
        <div key={grant.id} className="mb-2 flex items-center justify-between gap-3 rounded-card border border-line bg-surface p-4 shadow-card">
          <div className="min-w-0 wrap-anywhere">
            <h3 className="text-body font-medium text-fg"><bdi>{grant.clientName}</bdi></h3>
            <p className="mt-1">{grant.clientDomain ?? "名称未经验证"} · 回调至 <bdi>{grant.redirectHost}</bdi></p>
            <p className="mt-1 text-caption text-fg-3">{grant.scope.includes("topics:write") ? "读取动态、管理主题" : "只读"} · {new Date(grant.createdAt * 1000).toLocaleString("zh-CN")} 授权</p>
          </div>
          <Button variant="danger" size="sm" disabled={!!pending} onClick={() => revoke(grant.id)}>撤销授权</Button>
        </div>
      ))}
      {grants?.length === 0 && !hasNextPage && <p role="status">{revoked.length ? "已撤销授权。" : ""}暂无已授权的客户端。</p>}
      {error || failed ? <p role="alert">请求失败，请刷新后重试。</p> : isFetching && <p role="status">正在读取授权…</p>}
      {hasNextPage && <Button disabled={isFetching} onClick={() => fetchNextPage()}>加载更多</Button>}
    </main>
  );
}
