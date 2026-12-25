import { and, eq, gt } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { getCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { authSessions, users } from "../db/schema.js";
import type { AppVariables, Env } from "../env.js";
import { sha256Hex } from "./crypto.js";

export const SESSION_COOKIE_NAME = "watchx_session";

export function isAdminEmail(env: Env, email: string): boolean {
  const target = email.trim().toLowerCase();
  return (env.ADMIN_EMAILS ?? "")
    .split(",")
    .some((entry) => entry.trim().toLowerCase() === target);
}

/**
 * Multi-tenant authentication middleware.
 * Resolves the signed-in user from the HttpOnly session cookie and enforces strict user scoping.
 */
export const requireAuth = createMiddleware<{
  Bindings: Env;
  Variables: AppVariables;
}>(async (c, next) => {
  const rawToken = getCookie(c, SESSION_COOKIE_NAME);
  if (!rawToken) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const tokenHash = await sha256Hex(rawToken);
  const nowIso = new Date().toISOString();
  const db = drizzle(c.env.DB);

  const rows = await db
    .select({
      sessionId: authSessions.id,
      userId: users.id,
      email: users.email,
      displayName: users.displayName,
      createdAt: users.createdAt,
    })
    .from(authSessions)
    .innerJoin(users, eq(authSessions.userId, users.id))
    .where(and(eq(authSessions.tokenHash, tokenHash), gt(authSessions.expiresAt, nowIso)))
    .limit(1);

  const match = rows[0];
  if (!match) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  c.set("sessionId", match.sessionId);
  c.set("user", {
    id: match.userId,
    email: match.email,
    displayName: match.displayName,
    createdAt: match.createdAt,
    isAdmin: isAdminEmail(c.env, match.email),
  });

  await next();
});

/** Use after requireAuth. */
export const requireAdmin = createMiddleware<{
  Bindings: Env;
  Variables: AppVariables;
}>(async (c, next) => {
  if (!c.get("user").isAdmin) {
    return c.json({ error: "Forbidden" }, 403);
  }
  await next();
});
