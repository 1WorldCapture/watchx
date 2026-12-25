import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import type { Env } from "../env.js";
import { D1RuntimeConfigService } from "../services/runtime-config-service.js";
import { d1FromSqlite, migratedSqlite } from "../test/d1-sqlite.js";
import { adminRoutes } from "./admin.js";
import { authRoutes } from "./auth.js";

const app = new Hono<{ Bindings: Env }>()
  .route("/api/auth", authRoutes)
  .route("/api/admin", adminRoutes);

function setup(envOverrides: Partial<Env> = {}) {
  const env = {
    DB: d1FromSqlite(migratedSqlite()),
    ADMIN_EMAILS: "boss@example.com",
    COOKIE_SECURE: "false",
    LLM_BASE_URL: "https://old-llm.example.com/v1",
    LLM_API_KEY: "sk-old-secret-key-9999",
    LLM_MODEL: "old-model",
    TINYFISH_API_KEY: "tf-old-secret-8888",
    ...envOverrides,
  } as unknown as Env;

  async function call(method: string, path: string, body?: unknown, cookie?: string) {
    const res = await app.request(
      path,
      {
        method,
        headers: {
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...(cookie ? { Cookie: cookie } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      },
      env,
    );
    const cookieHeader = res.headers.get("set-cookie")?.split(";")[0];
    return { status: res.status, data: (await res.json()) as Record<string, any>, cookie: cookieHeader };
  }

  async function register(email: string, inviteCode?: string) {
    return call("POST", "/api/auth/register", { email, password: "password123", inviteCode });
  }

  async function adminSession() {
    const res = await register("boss@example.com");
    expect(res.status).toBe(201);
    return res.cookie!;
  }

  return { env, call, register, adminSession };
}

describe("admin runtime config", () => {
  it("masks secrets on read and allows runtime overrides to take precedence over env vars", async () => {
    const { env, call, adminSession } = setup();
    const cookie = await adminSession();

    const initial = await call("GET", "/api/admin/runtime-config", undefined, cookie);
    expect(initial.status).toBe(200);
    expect(initial.data.llmConfigured).toBe(true);
    expect(initial.data.fields.LLM_BASE_URL).toMatchObject({
      value: "https://old-llm.example.com/v1",
      source: "env",
      hasOverride: false,
      hasEnvFallback: true,
    });
    expect(initial.data.fields.LLM_API_KEY).toMatchObject({
      secret: true,
      value: null,
      maskedValue: "sk-o••••9999",
      configured: true,
      source: "env",
      hasOverride: false,
      hasEnvFallback: true,
      envValue: null,
    });
    expect(JSON.stringify(initial.data)).not.toContain("sk-old-secret-key-9999");
    expect(JSON.stringify(initial.data)).not.toContain("tf-old-secret-8888");

    const updated = await call(
      "PATCH",
      "/api/admin/runtime-config",
      {
        LLM_BASE_URL: "https://api.new-provider.example/v1/",
        LLM_API_KEY: "sk-brand-new-key-1234",
        LLM_MODEL: "gpt-5-mini",
        LLM_FAST_MODEL: "gpt-5-nano",
        TINYFISH_API_KEY: "tf-new-key-5678",
        FXTWITTER_BASE_URL: "https://fx.internal.example/",
        FXTWITTER_USER_AGENT: "WatchXCustom/1.0",
      },
      cookie,
    );

    expect(updated.status).toBe(200);
    expect(updated.data.fields.LLM_BASE_URL).toMatchObject({
      value: "https://api.new-provider.example/v1",
      source: "override",
      hasOverride: true,
      envValue: "https://old-llm.example.com/v1",
    });
    expect(updated.data.fields.LLM_API_KEY).toMatchObject({
      value: null,
      maskedValue: "sk-b••••1234",
      source: "override",
      hasOverride: true,
    });
    expect(JSON.stringify(updated.data)).not.toContain("sk-brand-new-key-1234");

    const effective = await new D1RuntimeConfigService(env).getEffectiveConfig();
    expect(effective).toMatchObject({
      LLM_BASE_URL: "https://api.new-provider.example/v1",
      LLM_API_KEY: "sk-brand-new-key-1234",
      LLM_MODEL: "gpt-5-mini",
      LLM_FAST_MODEL: "gpt-5-nano",
      TINYFISH_API_KEY: "tf-new-key-5678",
      FXTWITTER_BASE_URL: "https://fx.internal.example",
      FXTWITTER_USER_AGENT: "WatchXCustom/1.0",
    });

    // Clearing override reverts back to Worker env var
    const reverted = await call(
      "PATCH",
      "/api/admin/runtime-config",
      { LLM_API_KEY: null, LLM_BASE_URL: null },
      cookie,
    );
    expect(reverted.status).toBe(200);
    expect(reverted.data.fields.LLM_API_KEY).toMatchObject({
      maskedValue: "sk-o••••9999",
      source: "env",
      hasOverride: false,
    });
    expect(reverted.data.fields.LLM_BASE_URL).toMatchObject({
      value: "https://old-llm.example.com/v1",
      source: "env",
      hasOverride: false,
    });
  });

  it("blocks non-admins, validates URLs/providers, and prevents admin self-lockout", async () => {
    const { call, register, adminSession } = setup();
    const adminCookie = await adminSession();

    const invite = (await call("POST", "/api/admin/invites", {}, adminCookie)).data.invite;
    const memberCookie = (await register("member@example.com", invite.code)).cookie;

    expect((await call("GET", "/api/admin/runtime-config", undefined, memberCookie)).status).toBe(403);
    expect(
      (await call("PATCH", "/api/admin/runtime-config", { LLM_MODEL: "hack" }, memberCookie)).status,
    ).toBe(403);

    expect(
      (await call("PATCH", "/api/admin/runtime-config", { LLM_BASE_URL: "ftp://bad.example" }, adminCookie))
        .status,
    ).toBe(400);
    expect(
      (await call("PATCH", "/api/admin/runtime-config", { SEARCH_PROVIDER: "nonexistent" }, adminCookie))
        .status,
    ).toBe(400);

    // Self-lockout guard on ADMIN_EMAILS
    const lockout = await call(
      "PATCH",
      "/api/admin/runtime-config",
      { ADMIN_EMAILS: "other@example.com" },
      adminCookie,
    );
    expect(lockout.status).toBe(400);

    // Adding a second admin works immediately at runtime
    const promoted = await call(
      "PATCH",
      "/api/admin/runtime-config",
      { ADMIN_EMAILS: "boss@example.com, member@example.com" },
      adminCookie,
    );
    expect(promoted.status).toBe(200);
    expect((await call("GET", "/api/admin/runtime-config", undefined, memberCookie)).status).toBe(200);
  });

  it("tests LLM connectivity against candidate overrides or saved config", async () => {
    const { env } = setup();
    const service = new D1RuntimeConfigService(env);

    const okFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      expect(String(input)).toBe("https://custom.llm.test/v1/chat/completions");
      expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer sk-test-key");
      return new Response(JSON.stringify({ id: "cmpl-1", choices: [] }), { status: 200 });
    }) as unknown as typeof fetch;

    const okResult = await service.testLlmConnection(
      {
        baseUrl: "https://custom.llm.test/v1/",
        apiKey: "sk-test-key",
        model: "test-model",
      },
      okFetch,
    );
    expect(okResult).toMatchObject({
      ok: true,
      status: 200,
      baseUrl: "https://custom.llm.test/v1",
      model: "test-model",
    });

    const failFetch = vi.fn(async () => new Response("Invalid API key", { status: 401 })) as unknown as typeof fetch;
    const failResult = await service.testLlmConnection({}, failFetch);
    expect(failResult).toMatchObject({
      ok: false,
      status: 401,
      baseUrl: "https://old-llm.example.com/v1",
      model: "old-model",
    });
    expect(failResult.error).toContain("401");
  });
});
