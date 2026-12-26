import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { authenticate, configureClient, fetchCurrentUser, logoutUser } from "@watchx/client";
import type { UserProfile } from "@watchx/shared";
import * as SecureStore from "expo-secure-store";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Platform } from "react-native";

/** Origin of the WatchX web app. The app calls its /api proxy, the same one the browser uses. */
export const WATCHX_URL = process.env.EXPO_PUBLIC_WATCHX_URL ?? "https://watchx-web.lyon-liang12.workers.dev";

const TOKEN_KEY = "watchx.session";

// SecureStore has no web implementation; the web build is only a development preview.
const storage = Platform.OS === "web"
  ? {
      get: async () => localStorage.getItem(TOKEN_KEY),
      set: async (value: string) => localStorage.setItem(TOKEN_KEY, value),
      remove: async () => localStorage.removeItem(TOKEN_KEY),
    }
  : {
      get: () => SecureStore.getItemAsync(TOKEN_KEY),
      set: (value: string) => SecureStore.setItemAsync(TOKEN_KEY, value),
      remove: () => SecureStore.deleteItemAsync(TOKEN_KEY),
    };

let token: string | null = null;
configureClient({ baseUrl: WATCHX_URL, getToken: () => token });

export function authHeaders(): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

interface Session {
  /** undefined while the saved session loads, null when signed out. */
  user: UserProfile | null | undefined;
  failed: boolean;
  retry: () => void;
  signIn: (email: string, password: string) => Promise<string | null>;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession must be used inside SessionProvider");
  return session;
}

export function useUser(): UserProfile {
  const { user } = useSession();
  if (!user) throw new Error("useUser needs a signed-in user");
  return user;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (failed) return;
    const controller = new AbortController();
    void (async () => {
      token = await storage.get();
      if (!token) return setUser(null);
      const current = await fetchCurrentUser(controller.signal);
      if (controller.signal.aborted) return;
      if (!current) {
        token = null;
        await storage.remove();
      }
      setUser(current);
    })().catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [failed]);

  const signIn = useCallback(async (email: string, password: string) => {
    const result = await authenticate("login", { email, password }, { withToken: true });
    if (!result.ok || !result.user || !result.token) {
      return result.error === "Invalid email or password" ? "邮箱或密码不正确" : result.error ?? "登录失败，请稍后重试";
    }
    token = result.token;
    await storage.set(result.token);
    setUser(result.user);
    return null;
  }, []);

  const signOut = useCallback(async () => {
    await logoutUser().catch(() => undefined);
    token = null;
    await storage.remove();
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, failed, retry: () => setFailed(false), signIn, signOut }), [user, failed, signIn, signOut]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

/** A fresh cache for every signed-in user, so nothing from a previous account survives logout. */
export function SessionQueries({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient({
    defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
  }));
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
