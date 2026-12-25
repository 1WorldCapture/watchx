import { DEFAULT_LLM_BASE_URL } from "@watchx/agent-runtime";
import {
  RUNTIME_CONFIG_KEYS,
  type RuntimeConfigFieldView,
  type RuntimeConfigGroup,
  type RuntimeConfigKey,
  type RuntimeConfigResponse,
  type RuntimeConfigSource,
  type TestLlmConfigRequest,
  type TestLlmConfigResponse,
  type UpdateRuntimeConfigRequest,
} from "@watchx/shared";
import { createDefaultProviderRegistry, DEFAULT_FXTWITTER_BASE_URL } from "@watchx/tools";
import { eq, like } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import { appSettings } from "../db/schema.js";
import type { Env } from "../env.js";

export const RUNTIME_CONFIG_KEY_PREFIX = "runtime_config.";
const DEFAULT_TINYFISH_SEARCH_URL = "https://api.search.tinyfish.ai";
const DEFAULT_TINYFISH_FETCH_URL = "https://api.fetch.tinyfish.ai";

type FieldKind =
  | "string"
  | "secret"
  | "url"
  | "search_provider"
  | "fetch_provider"
  | "twitter_provider"
  | "emails";

interface FieldDefinition {
  group: RuntimeConfigGroup;
  secret: boolean;
  kind: FieldKind;
  defaultValue: string | null;
}

const FIELD_DEFINITIONS: Record<RuntimeConfigKey, FieldDefinition> = {
  LLM_BASE_URL: {
    group: "llm",
    secret: false,
    kind: "url",
    defaultValue: DEFAULT_LLM_BASE_URL,
  },
  LLM_API_KEY: {
    group: "llm",
    secret: true,
    kind: "secret",
    defaultValue: null,
  },
  LLM_MODEL: {
    group: "llm",
    secret: false,
    kind: "string",
    defaultValue: null,
  },
  LLM_FAST_MODEL: {
    group: "llm",
    secret: false,
    kind: "string",
    defaultValue: null,
  },
  SEARCH_PROVIDER: {
    group: "tools",
    secret: false,
    kind: "search_provider",
    defaultValue: "tinyfish",
  },
  FETCH_PROVIDER: {
    group: "tools",
    secret: false,
    kind: "fetch_provider",
    defaultValue: "tinyfish",
  },
  TWITTER_PROVIDER: {
    group: "tools",
    secret: false,
    kind: "twitter_provider",
    defaultValue: "fxtwitter",
  },
  TINYFISH_API_KEY: {
    group: "tools",
    secret: true,
    kind: "secret",
    defaultValue: null,
  },
  TINYFISH_SEARCH_BASE_URL: {
    group: "tools",
    secret: false,
    kind: "url",
    defaultValue: DEFAULT_TINYFISH_SEARCH_URL,
  },
  TINYFISH_FETCH_BASE_URL: {
    group: "tools",
    secret: false,
    kind: "url",
    defaultValue: DEFAULT_TINYFISH_FETCH_URL,
  },
  FXTWITTER_BASE_URL: {
    group: "tools",
    secret: false,
    kind: "url",
    defaultValue: DEFAULT_FXTWITTER_BASE_URL,
  },
  FXTWITTER_USER_AGENT: {
    group: "tools",
    secret: false,
    kind: "string",
    defaultValue: null,
  },
  ADMIN_EMAILS: {
    group: "access",
    secret: false,
    kind: "emails",
    defaultValue: null,
  },
};

export type ResolvedRuntimeConfig = Record<RuntimeConfigKey, string | undefined>;

export class RuntimeConfigValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RuntimeConfigValidationError";
  }
}

function dbKeyFor(key: RuntimeConfigKey): string {
  return `${RUNTIME_CONFIG_KEY_PREFIX}${key}`;
}

function trimToUndefined(raw: string | undefined | null): string | undefined {
  const trimmed = raw?.trim();
  return trimmed ? trimmed : undefined;
}

export function maskSecretValue(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length <= 8) return "••••••••";
  if (trimmed.length < 14) return `••••${trimmed.slice(-4)}`;
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export function parseAdminEmailList(raw: string | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const entry of raw.split(",")) {
    const normalized = entry.trim().toLowerCase();
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
    }
  }
  return result;
}

function validateHttpUrl(key: string, raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new RuntimeConfigValidationError(`${key} 必须是有效的 HTTP/HTTPS URL`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new RuntimeConfigValidationError(`${key} 仅支持 http:// 或 https:// 协议`);
  }
  return raw.replace(/\/+$/, "");
}

function validateEmails(raw: string): string {
  const entries = parseAdminEmailList(raw);
  if (entries.length === 0) {
    throw new RuntimeConfigValidationError("ADMIN_EMAILS 至少需要包含一个有效邮箱");
  }
  const emailSchema = z.email();
  for (const email of entries) {
    if (!emailSchema.safeParse(email).success) {
      throw new RuntimeConfigValidationError(`无效的管理员邮箱: ${email}`);
    }
  }
  return entries.join(", ");
}

function listAvailableProviders() {
  const registry = createDefaultProviderRegistry();
  return {
    search: registry.listSearchProviders(),
    fetch: registry.listFetchProviders(),
    twitter: registry.listTwitterProviders(),
  };
}

/**
 * Extracts a baseline ResolvedRuntimeConfig purely from static Worker env bindings.
 * Used synchronously during Durable Object initialization before async D1 hydration.
 */
export function resolveRuntimeConfigFromEnv(env: Env): ResolvedRuntimeConfig {
  return {
    LLM_BASE_URL: trimToUndefined(env.LLM_BASE_URL) ?? FIELD_DEFINITIONS.LLM_BASE_URL.defaultValue ?? undefined,
    LLM_API_KEY: trimToUndefined(env.LLM_API_KEY),
    LLM_MODEL: trimToUndefined(env.LLM_MODEL),
    LLM_FAST_MODEL: trimToUndefined(env.LLM_FAST_MODEL),
    SEARCH_PROVIDER:
      trimToUndefined(env.SEARCH_PROVIDER) ?? FIELD_DEFINITIONS.SEARCH_PROVIDER.defaultValue ?? undefined,
    FETCH_PROVIDER:
      trimToUndefined(env.FETCH_PROVIDER) ?? FIELD_DEFINITIONS.FETCH_PROVIDER.defaultValue ?? undefined,
    TWITTER_PROVIDER:
      trimToUndefined(env.TWITTER_PROVIDER) ?? FIELD_DEFINITIONS.TWITTER_PROVIDER.defaultValue ?? undefined,
    TINYFISH_API_KEY: trimToUndefined(env.TINYFISH_API_KEY),
    TINYFISH_SEARCH_BASE_URL:
      trimToUndefined(env.TINYFISH_SEARCH_BASE_URL) ??
      FIELD_DEFINITIONS.TINYFISH_SEARCH_BASE_URL.defaultValue ??
      undefined,
    TINYFISH_FETCH_BASE_URL:
      trimToUndefined(env.TINYFISH_FETCH_BASE_URL) ??
      FIELD_DEFINITIONS.TINYFISH_FETCH_BASE_URL.defaultValue ??
      undefined,
    FXTWITTER_BASE_URL:
      trimToUndefined(env.FXTWITTER_BASE_URL) ??
      FIELD_DEFINITIONS.FXTWITTER_BASE_URL.defaultValue ??
      undefined,
    FXTWITTER_USER_AGENT: trimToUndefined(env.FXTWITTER_USER_AGENT),
    ADMIN_EMAILS: trimToUndefined(env.ADMIN_EMAILS),
  };
}

/**
 * Runtime configuration store backed by D1 `app_settings` with automatic fallback to
 * Cloudflare Worker environment variables and built-in defaults.
 *
 * Precedence: D1 runtime override > Worker env variable/secret > built-in default.
 */
export class D1RuntimeConfigService {
  private readonly db;
  private readonly env: Env;

  constructor(env: Env) {
    this.db = drizzle(env.DB);
    this.env = env;
  }

  private async loadOverrides(): Promise<Map<RuntimeConfigKey, { value: string; updatedAt: string }>> {
    const rows = await this.db
      .select({
        key: appSettings.key,
        value: appSettings.value,
        updatedAt: appSettings.updatedAt,
      })
      .from(appSettings)
      .where(like(appSettings.key, `${RUNTIME_CONFIG_KEY_PREFIX}%`));

    const map = new Map<RuntimeConfigKey, { value: string; updatedAt: string }>();
    const validKeys = new Set<string>(RUNTIME_CONFIG_KEYS);
    for (const row of rows) {
      const shortKey = row.key.slice(RUNTIME_CONFIG_KEY_PREFIX.length);
      if (validKeys.has(shortKey)) {
        const trimmed = row.value.trim();
        if (trimmed) {
          map.set(shortKey as RuntimeConfigKey, { value: trimmed, updatedAt: row.updatedAt });
        }
      }
    }
    return map;
  }

  async getEffectiveConfig(): Promise<ResolvedRuntimeConfig> {
    const overrides = await this.loadOverrides();
    const resolved = {} as ResolvedRuntimeConfig;
    for (const key of RUNTIME_CONFIG_KEYS) {
      const def = FIELD_DEFINITIONS[key];
      const overrideVal = overrides.get(key)?.value;
      const envVal = trimToUndefined(this.env[key]);
      resolved[key] = overrideVal ?? envVal ?? def.defaultValue ?? undefined;
    }
    return resolved;
  }

  async getEffectiveAdminEmails(): Promise<string[]> {
    const rows = await this.db
      .select({ value: appSettings.value })
      .from(appSettings)
      .where(eq(appSettings.key, dbKeyFor("ADMIN_EMAILS")))
      .limit(1);
    const overrideVal = trimToUndefined(rows[0]?.value);
    const raw = overrideVal ?? trimToUndefined(this.env.ADMIN_EMAILS);
    return parseAdminEmailList(raw);
  }

  async getAdminView(): Promise<RuntimeConfigResponse> {
    const overrides = await this.loadOverrides();
    const fields = {} as Record<RuntimeConfigKey, RuntimeConfigFieldView>;

    for (const key of RUNTIME_CONFIG_KEYS) {
      const def = FIELD_DEFINITIONS[key];
      const override = overrides.get(key);
      const envVal = trimToUndefined(this.env[key]);

      let source: RuntimeConfigSource = "unset";
      let effective: string | null = null;
      if (override) {
        source = "override";
        effective = override.value;
      } else if (envVal) {
        source = "env";
        effective = envVal;
      } else if (def.defaultValue) {
        source = "default";
        effective = def.defaultValue;
      }

      fields[key] = {
        key,
        group: def.group,
        secret: def.secret,
        value: def.secret ? null : effective,
        maskedValue: def.secret && effective ? maskSecretValue(effective) : null,
        configured: effective !== null,
        source,
        hasOverride: Boolean(override),
        hasEnvFallback: Boolean(envVal),
        envValue: def.secret ? null : (envVal ?? null),
        defaultValue: def.defaultValue,
        updatedAt: override?.updatedAt ?? null,
      };
    }

    const llmConfigured = Boolean(fields.LLM_API_KEY.configured && fields.LLM_MODEL.configured);

    return {
      fields,
      llmConfigured,
      availableProviders: listAvailableProviders(),
    };
  }

  async updateOverrides(
    patch: UpdateRuntimeConfigRequest,
    options?: { currentAdminEmail?: string },
  ): Promise<RuntimeConfigResponse> {
    const providers = listAvailableProviders();
    const toSet: Array<{ key: RuntimeConfigKey; value: string }> = [];
    const toDelete: RuntimeConfigKey[] = [];

    for (const key of RUNTIME_CONFIG_KEYS) {
      const raw = patch[key];
      if (raw === undefined) continue;

      const def = FIELD_DEFINITIONS[key];
      const trimmed = raw === null ? "" : raw.trim();

      if (!trimmed) {
        // Explicit null (or empty string on non-secret) deletes the D1 override to revert to env/default.
        if (key === "ADMIN_EMAILS" && options?.currentAdminEmail) {
          const fallbackAdmins = parseAdminEmailList(this.env.ADMIN_EMAILS);
          const self = options.currentAdminEmail.trim().toLowerCase();
          if (!fallbackAdmins.includes(self)) {
            throw new RuntimeConfigValidationError(
              "无法恢复环境变量默认 ADMIN_EMAILS：环境变量中不包含当前管理员邮箱，继续操作将锁定自己",
            );
          }
        }
        toDelete.push(key);
        continue;
      }

      let normalized = trimmed;
      if (def.kind === "url") {
        normalized = validateHttpUrl(key, trimmed);
      } else if (def.kind === "search_provider") {
        normalized = trimmed.toLowerCase();
        if (!providers.search.includes(normalized)) {
          throw new RuntimeConfigValidationError(
            `不支持的 SEARCH_PROVIDER "${trimmed}"，可选值: ${providers.search.join(", ")}`,
          );
        }
      } else if (def.kind === "fetch_provider") {
        normalized = trimmed.toLowerCase();
        if (!providers.fetch.includes(normalized)) {
          throw new RuntimeConfigValidationError(
            `不支持的 FETCH_PROVIDER "${trimmed}"，可选值: ${providers.fetch.join(", ")}`,
          );
        }
      } else if (def.kind === "twitter_provider") {
        normalized = trimmed.toLowerCase();
        if (!providers.twitter.includes(normalized)) {
          throw new RuntimeConfigValidationError(
            `不支持的 TWITTER_PROVIDER "${trimmed}"，可选值: ${providers.twitter.join(", ")}`,
          );
        }
      } else if (def.kind === "emails") {
        normalized = validateEmails(trimmed);
        if (options?.currentAdminEmail) {
          const self = options.currentAdminEmail.trim().toLowerCase();
          if (!parseAdminEmailList(normalized).includes(self)) {
            throw new RuntimeConfigValidationError(
              `ADMIN_EMAILS 必须包含当前登录管理员邮箱 (${self})，防止将自己锁定出后台`,
            );
          }
        }
      }

      toSet.push({ key, value: normalized });
    }

    const updatedAt = new Date().toISOString();
    for (const item of toSet) {
      await this.db
        .insert(appSettings)
        .values({ key: dbKeyFor(item.key), value: item.value, updatedAt })
        .onConflictDoUpdate({
          target: appSettings.key,
          set: { value: item.value, updatedAt },
        });
    }

    for (const key of toDelete) {
      await this.db.delete(appSettings).where(eq(appSettings.key, dbKeyFor(key)));
    }

    return this.getAdminView();
  }

  /**
   * Probes the configured (or unsaved candidate) OpenAI-compatible Chat Completions endpoint
   * with a minimal 1-token request so admins can verify new URL/key/model settings before or after saving.
   */
  async testLlmConnection(
    overrides?: TestLlmConfigRequest,
    fetchFn: typeof fetch = fetch,
  ): Promise<TestLlmConfigResponse> {
    const effective = await this.getEffectiveConfig();
    const rawBaseUrl = trimToUndefined(overrides?.baseUrl) ?? effective.LLM_BASE_URL ?? DEFAULT_LLM_BASE_URL;
    const apiKey = trimToUndefined(overrides?.apiKey) ?? effective.LLM_API_KEY;
    const model = trimToUndefined(overrides?.model) ?? effective.LLM_MODEL;

    const baseUrl = validateHttpUrl("LLM_BASE_URL", rawBaseUrl);
    if (!apiKey) {
      throw new RuntimeConfigValidationError("未配置 LLM_API_KEY，无法测试模型连接");
    }
    if (!model) {
      throw new RuntimeConfigValidationError("未配置 LLM_MODEL，无法测试模型连接");
    }

    const startedAt = Date.now();
    try {
      const res = await fetchFn(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content: "ping" }],
          max_tokens: 1,
          temperature: 0,
        }),
        signal: AbortSignal.timeout(15_000),
      });

      const latencyMs = Math.max(0, Date.now() - startedAt);
      if (res.ok) {
        return {
          ok: true,
          status: res.status,
          latencyMs,
          baseUrl,
          model,
        };
      }

      const bodyText = await res.text().catch(() => "");
      const snippet = bodyText.trim().slice(0, 300);
      return {
        ok: false,
        status: res.status,
        latencyMs,
        baseUrl,
        model,
        error: snippet ? `HTTP ${res.status}: ${snippet}` : `HTTP ${res.status} ${res.statusText}`,
      };
    } catch (err) {
      const latencyMs = Math.max(0, Date.now() - startedAt);
      return {
        ok: false,
        latencyMs,
        baseUrl,
        model,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
