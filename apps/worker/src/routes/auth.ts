import { LoginRequestSchema, RegisterRequestSchema } from "@watchx/shared";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { Hono } from "hono";
import { deleteCookie, setCookie } from "hono/cookie";
import { authSessions, users } from "../db/schema.js";
import type { AppVariables, Env } from "../env.js";
import { generateOpaqueToken, hashPassword, sha256Hex, verifyPassword } from "../auth/crypto.js";
import { requireAuth, SESSION_COOKIE_NAME } from "../auth/middleware.js";

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

function isSecureCookie(env: Env, url: string): boolean {
  if (env.COOKIE_SECURE === "false") return false;
  if (env.COOKIE_SECURE === "true") return true;
  return url.startsWith("https://");
}

async function createSessionCookie(
  db: ReturnType<typeof drizzle>,
  userId: string,
): Promise<{ rawToken: string; expiresAt: Date }> {
  const rawToken = generateOpaqueToken(32);
  const tokenHash = await sha256Hex(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);

  await db.insert(authSessions).values({
    id: crypto.randomUUID(),
    userId,
    tokenHash,
    expiresAt: expiresAt.toISOString(),
    createdAt: now.toISOString(),
  });

  return { rawToken, expiresAt };
}

export const authRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

authRoutes.post("/register", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = RegisterRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "Invalid input", details: parsed.error.flatten() }, 400);
  }

  const db = drizzle(c.env.DB);
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, parsed.data.email))
    .limit(1);

  if (existing[0]) {
    return c.json({ error: "An account with this email already exists" }, 409);
  }

  const nowIso = new Date().toISOString();
  const userId = crypto.randomUUID();
  const displayName =
    parsed.data.displayName ?? parsed.data.email.split("@")[0] ?? "WatchX User";
  const passwordHash = await hashPassword(parsed.data.password);

  await db.insert(users).values({
    id: userId,
    email: parsed.data.email,
    passwordHash,
    displayName,
    createdAt: nowIso,
  });

  const { rawToken, expiresAt } = await createSessionCookie(db, userId);
  setCookie(c, SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "Lax",
    secure: isSecureCookie(c.env, c.req.url),
    path: "/",
    expires: expiresAt,
  });

  return c.json(
    {
      user: {
        id: userId,
        email: parsed.data.email,
        displayName,
        createdAt: nowIso,
      },
    },
    201,
  );
});

authRoutes.post("/login", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = LoginRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "Invalid credentials payload" }, 400);
  }

  const db = drizzle(c.env.DB);
  const rows = await db
    .select()
    .from(users)
    .where(eq(users.email, parsed.data.email))
    .limit(1);

  const user = rows[0];
  if (!user || !(await verifyPassword(parsed.data.password, user.passwordHash))) {
    return c.json({ error: "Invalid email or password" }, 401);
  }

  const { rawToken, expiresAt } = await createSessionCookie(db, user.id);
  setCookie(c, SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "Lax",
    secure: isSecureCookie(c.env, c.req.url),
    path: "/",
    expires: expiresAt,
  });

  return c.json({
    user: {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      createdAt: user.createdAt,
    },
  });
});

authRoutes.post("/logout", requireAuth, async (c) => {
  const db = drizzle(c.env.DB);
  await db.delete(authSessions).where(eq(authSessions.id, c.get("sessionId")));
  deleteCookie(c, SESSION_COOKIE_NAME, { path: "/" });
  return c.json({ ok: true });
});

authRoutes.get("/me", requireAuth, async (c) => {
  return c.json({ user: c.get("user") });
});
