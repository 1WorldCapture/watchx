import {
  LoginRequestSchema,
  RegisterRequestSchema,
  SESSION_TOKEN_HEADER,
  WaitlistJoinRequestSchema,
} from "@watchx/shared";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { type Context, Hono } from "hono";
import { deleteCookie, setCookie } from "hono/cookie";
import { authSessions, users } from "../db/schema.js";
import type { AppVariables, Env } from "../env.js";
import { generateOpaqueToken, hashPassword, sha256Hex, verifyPassword } from "../auth/crypto.js";
import { isAdminEmailAsync, requireAuth, SESSION_COOKIE_NAME } from "../auth/middleware.js";
import { D1RegistrationService } from "../services/registration-service.js";

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

function isSecureCookie(env: Env, url: string): boolean {
  if (env.COOKIE_SECURE === "false") return false;
  if (env.COOKIE_SECURE === "true") return true;
  return url.startsWith("https://");
}

/**
 * Creates a 30-day session. Browsers get it as an HttpOnly cookie; clients that send
 * SESSION_TOKEN_HEADER get the raw token back to send as `Authorization: Bearer <token>`.
 */
async function startSession(c: Context<{ Bindings: Env; Variables: AppVariables }>, userId: string): Promise<{ token?: string }> {
  const rawToken = generateOpaqueToken(32);
  const tokenHash = await sha256Hex(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);

  await drizzle(c.env.DB).insert(authSessions).values({
    id: crypto.randomUUID(),
    userId,
    tokenHash,
    expiresAt: expiresAt.toISOString(),
    createdAt: now.toISOString(),
  });

  if (c.req.header(SESSION_TOKEN_HEADER)) return { token: rawToken };
  setCookie(c, SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "Lax",
    secure: isSecureCookie(c.env, c.req.url),
    path: "/",
    expires: expiresAt,
  });
  return {};
}

export const authRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

authRoutes.get("/registration", async (c) => {
  const mode = await new D1RegistrationService(c.env.DB).getMode();
  return c.json({ mode });
});

/** Always answers ok, so the form does not reveal which emails are already listed or registered. */
authRoutes.post("/waitlist", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = WaitlistJoinRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "Invalid input", details: parsed.error.flatten() }, 400);
  }
  await new D1RegistrationService(c.env.DB).joinWaitlist(parsed.data.email, parsed.data.note);
  return c.json({ ok: true });
});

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

  // Admins can always register; everyone else needs an invite unless registration is open.
  const registration = new D1RegistrationService(c.env.DB);
  const adminAccount = await isAdminEmailAsync(c.env, parsed.data.email);
  let inviteId: string | null = null;
  if (!adminAccount && (await registration.getMode()) !== "open") {
    if (!parsed.data.inviteCode) {
      return c.json({ error: "Registration requires an invite", code: "invite_required" }, 403);
    }
    const invite = await registration.checkInvite(parsed.data.inviteCode, parsed.data.email);
    if (!invite.ok) {
      const error =
        invite.reason === "invite_email_mismatch"
          ? "This invite was issued for a different email"
          : "This invite is invalid or has already been used";
      return c.json({ error, code: invite.reason }, 403);
    }
    inviteId = invite.inviteId;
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

  if (inviteId && !(await registration.claimInvite(inviteId, userId))) {
    await db.delete(users).where(eq(users.id, userId));
    return c.json(
      { error: "This invite is invalid or has already been used", code: "invite_invalid" },
      403,
    );
  }

  const session = await startSession(c, userId);

  return c.json(
    {
      user: {
        id: userId,
        email: parsed.data.email,
        displayName,
        createdAt: nowIso,
        isAdmin: adminAccount,
      },
      ...session,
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

  const session = await startSession(c, user.id);

  return c.json({
    user: {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      createdAt: user.createdAt,
      isAdmin: await isAdminEmailAsync(c.env, user.email),
    },
    ...session,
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
