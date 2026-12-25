import type { UserWorkspace } from "./workspace/user-workspace.js";

export interface Env {
  DB: D1Database;
  USER_WORKSPACE: DurableObjectNamespace<UserWorkspace>;
  ENVIRONMENT?: string;
  LLM_BASE_URL?: string;
  LLM_API_KEY?: string;
  LLM_MODEL?: string;
  LLM_FAST_MODEL?: string;
  SEARCH_PROVIDER?: string;
  FETCH_PROVIDER?: string;
  TWITTER_PROVIDER?: string;
  TINYFISH_API_KEY?: string;
  TINYFISH_SEARCH_BASE_URL?: string;
  TINYFISH_FETCH_BASE_URL?: string;
  FXTWITTER_BASE_URL?: string;
  FXTWITTER_USER_AGENT?: string;
  SESSION_SECRET?: string;
  COOKIE_SECURE?: string;
  /** Comma-separated emails that get the admin console and can always register. */
  ADMIN_EMAILS?: string;
}

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
  isAdmin: boolean;
}

export interface AppVariables {
  user: AuthUser;
  sessionId: string;
}
