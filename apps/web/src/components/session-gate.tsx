"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { UserProfile } from "@watchx/shared";
import { ArrowLeft, Loader2, ShieldCheck } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { fetchCurrentUser } from "@watchx/client";
import { AuthGate } from "./auth-gate";
import { Button } from "./ui";

// Mount a fresh cache on every login, even if an old request finishes after logout.
function SessionQueries({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  }));
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

export function SessionGate({ admin, children }: {
  admin?: boolean;
  children: (user: UserProfile, onLoggedOut: () => void) => ReactNode;
}) {
  const [user, setUser] = useState<UserProfile | null>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (failed) return;
    const controller = new AbortController();
    fetchCurrentUser(controller.signal).then(
      (current) => { if (!controller.signal.aborted) setUser(current); },
      () => { if (!controller.signal.aborted) setFailed(true); },
    );
    return () => controller.abort();
  }, [failed]);

  if (user === undefined) {
    return (
      <div className="flex min-h-dvh items-center justify-center gap-2 bg-canvas text-body-sm text-fg-3">
        {failed ? (
          <>
            <span role="alert">无法读取登录状态，请重试。</span>
            <Button size="sm" onClick={() => setFailed(false)}>重试</Button>
          </>
        ) : (
          <>
            <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
            {admin ? "正在打开管理后台…" : "正在打开 WatchX 工作台…"}
          </>
        )}
      </div>
    );
  }
  if (admin && !user?.isAdmin) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas px-4">
        <div className="w-full max-w-sm rounded-card border border-line bg-surface p-6 text-center shadow-card">
          <ShieldCheck className="mx-auto h-8 w-8 text-fg-3" />
          <h1 className="mt-3 text-title font-semibold text-fg">没有管理权限</h1>
          <p className="mt-1 text-body-sm text-fg-2">
            {user ? "当前账号不是管理员。" : "请先用管理员账号登录。"}
          </p>
          <a
            href="/"
            className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-control border border-line-strong px-3 text-body-sm font-medium text-fg hover:bg-subtle"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回工作台
          </a>
        </div>
      </div>
    );
  }
  if (!user) return <AuthGate onAuthenticated={setUser} />;
  return <SessionQueries key={user.id}>{children(user, () => setUser(null))}</SessionQueries>;
}
