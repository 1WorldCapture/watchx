import { SESSION_TOKEN_HEADER } from "@watchx/shared";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { Env } from "../env.js";
import { d1FromSqlite, migratedSqlite } from "../test/d1-sqlite.js";
import { adminRoutes } from "./admin.js";
import { authRoutes } from "./auth.js";

const app = new Hono<{ Bindings: Env }>()
  .route("/api/auth", authRoutes)
  .route("/api/admin", adminRoutes);

function setup() {
  const env = {
    DB: d1FromSqlite(migratedSqlite()),
    ADMIN_EMAILS: "ops@example.com, Boss@Example.com",
    COOKIE_SECURE: "false",
  } as unknown as Env;

  async function call(method: string, path: string, body?: unknown, cookie?: string, headers?: Record<string, string>) {
    const res = await app.request(
      path,
      {
        method,
        headers: {
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...(cookie ? { Cookie: cookie } : {}),
          ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
      },
      env,
    );
    const cookieHeader = res.headers.get("set-cookie")?.split(";")[0];
    return { status: res.status, data: (await res.json()) as Record<string, any>, cookie: cookieHeader };
  }

  const register = (email: string, inviteCode?: string) =>
    call("POST", "/api/auth/register", { email, password: "password123", inviteCode });

  async function adminSession() {
    const res = await register("boss@example.com");
    expect(res.status).toBe(201);
    return res.cookie!;
  }

  return { call, register, adminSession };
}

describe("registration gate", () => {
  it("is invite-only by default, but lets configured admins in case-insensitively", async () => {
    const { call, register } = setup();
    expect((await call("GET", "/api/auth/registration")).data.mode).toBe("invite_only");

    const blocked = await register("someone@example.com");
    expect(blocked.status).toBe(403);
    expect(blocked.data.code).toBe("invite_required");

    const admin = await register("boss@example.com");
    expect(admin.status).toBe(201);
    expect(admin.data.user.isAdmin).toBe(true);
  });

  it("accepts each invite once, only for its bound email, and not after revocation", async () => {
    const { call, register, adminSession } = setup();
    const cookie = await adminSession();

    const bound = (await call("POST", "/api/admin/invites", { email: "Ann@Example.com" }, cookie)).data.invite;
    const wrongEmail = await register("bob@example.com", bound.code);
    expect(wrongEmail.data.code).toBe("invite_email_mismatch");
    const ann = await register("ann@example.com", bound.code);
    expect(ann.status).toBe(201);
    expect(ann.data.user.isAdmin).toBe(false);

    const open = (await call("POST", "/api/admin/invites", {}, cookie)).data.invite;
    expect((await register("cat@example.com", open.code)).status).toBe(201);
    const reused = await register("dan@example.com", open.code);
    expect(reused.status).toBe(403);
    expect(reused.data.code).toBe("invite_invalid");

    const revokedInvite = (await call("POST", "/api/admin/invites", {}, cookie)).data.invite;
    expect((await call("DELETE", `/api/admin/invites/${revokedInvite.id}`, undefined, cookie)).status).toBe(200);
    expect((await register("eve@example.com", revokedInvite.code)).data.code).toBe("invite_invalid");

    const listed = (await call("GET", "/api/admin/invites", undefined, cookie)).data.invites;
    expect(listed.find((i: { id: string }) => i.id === bound.id).usedByEmail).toBe("ann@example.com");
  });

  it("lets only admins open registration, after which anyone can register", async () => {
    const { call, register, adminSession } = setup();
    const cookie = await adminSession();

    const member = (await call("POST", "/api/admin/invites", {}, cookie)).data.invite;
    const memberCookie = (await register("member@example.com", member.code)).cookie;
    const forbidden = await call("PATCH", "/api/admin/settings", { registrationMode: "open" }, memberCookie);
    expect(forbidden.status).toBe(403);

    await call("PATCH", "/api/admin/settings", { registrationMode: "open" }, cookie);
    expect((await call("GET", "/api/auth/registration")).data.mode).toBe("open");
    expect((await register("walk-in@example.com")).status).toBe(201);
  });

  it("tracks a waitlist entry from waiting to invited to registered", async () => {
    const { call, register, adminSession } = setup();
    expect((await call("POST", "/api/auth/waitlist", { email: "Wai@Example.com", note: "hi" })).status).toBe(200);
    expect((await call("POST", "/api/auth/waitlist", { email: "wai@example.com" })).status).toBe(200);

    const cookie = await adminSession();
    const waitlist = async () => (await call("GET", "/api/admin/waitlist", undefined, cookie)).data.entries;
    expect(await waitlist()).toMatchObject([{ email: "wai@example.com", note: "hi", status: "waiting" }]);

    const invite = (await call("POST", "/api/admin/invites", { email: "wai@example.com" }, cookie)).data.invite;
    expect(await waitlist()).toMatchObject([{ status: "invited", inviteCode: invite.code }]);

    await register("wai@example.com", invite.code);
    expect(await waitlist()).toMatchObject([{ status: "registered", inviteCode: null }]);
  });
});

describe("app sessions", () => {
  it("returns a Bearer token instead of a cookie when asked, and revokes it on logout", async () => {
    const { call, register } = setup();
    await register("boss@example.com");

    const login = await call("POST", "/api/auth/login", { email: "boss@example.com", password: "password123" }, undefined, {
      [SESSION_TOKEN_HEADER]: "1",
    });
    expect(login.status).toBe(200);
    expect(login.cookie).toBeUndefined();
    const bearer = { Authorization: `Bearer ${login.data.token}` };

    expect((await call("GET", "/api/auth/me", undefined, undefined, bearer)).data.user.email).toBe("boss@example.com");
    expect((await call("POST", "/api/auth/logout", undefined, undefined, bearer)).status).toBe(200);
    expect((await call("GET", "/api/auth/me", undefined, undefined, bearer)).status).toBe(401);

    // Browsers keep getting only the cookie.
    const browser = await call("POST", "/api/auth/login", { email: "boss@example.com", password: "password123" });
    expect(browser.data.token).toBeUndefined();
    expect(browser.cookie).toMatch(/^watchx_session=/);
  });
});
