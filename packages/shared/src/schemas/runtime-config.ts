import { z } from "zod";

export const RUNTIME_CONFIG_KEYS = [
  "LLM_BASE_URL",
  "LLM_API_KEY",
  "LLM_MODEL",
  "LLM_FAST_MODEL",
  "SEARCH_PROVIDER",
  "FETCH_PROVIDER",
  "TWITTER_PROVIDER",
  "TINYFISH_API_KEY",
  "TINYFISH_SEARCH_BASE_URL",
  "TINYFISH_FETCH_BASE_URL",
  "FXTWITTER_BASE_URL",
  "FXTWITTER_USER_AGENT",
  "ADMIN_EMAILS",
] as const;

export type RuntimeConfigKey = (typeof RUNTIME_CONFIG_KEYS)[number];

export const RuntimeConfigKeySchema = z.enum(RUNTIME_CONFIG_KEYS);

export const RuntimeConfigSourceSchema = z.enum(["override", "env", "default", "unset"]);
export type RuntimeConfigSource = z.infer<typeof RuntimeConfigSourceSchema>;

export const RuntimeConfigGroupSchema = z.enum(["llm", "tools", "access"]);
export type RuntimeConfigGroup = z.infer<typeof RuntimeConfigGroupSchema>;

export const RuntimeConfigFieldViewSchema = z.object({
  key: RuntimeConfigKeySchema,
  group: RuntimeConfigGroupSchema,
  secret: z.boolean(),
  /** Effective plaintext value for non-secret fields; always null for secrets. */
  value: z.string().nullable(),
  /** Masked preview for secret fields (e.g. "sk-a••••1234"); null when unset or non-secret. */
  maskedValue: z.string().nullable(),
  /** Whether an effective value is currently active (override, env, or default). */
  configured: z.boolean(),
  source: RuntimeConfigSourceSchema,
  hasOverride: z.boolean(),
  hasEnvFallback: z.boolean(),
  /** Non-secret environment variable value for reference; always null for secrets. */
  envValue: z.string().nullable(),
  defaultValue: z.string().nullable(),
  updatedAt: z.string().nullable(),
});

export type RuntimeConfigFieldView = z.infer<typeof RuntimeConfigFieldViewSchema>;

export const RuntimeConfigResponseSchema = z.object({
  fields: z.record(RuntimeConfigKeySchema, RuntimeConfigFieldViewSchema),
  llmConfigured: z.boolean(),
  availableProviders: z.object({
    search: z.array(z.string()),
    fetch: z.array(z.string()),
    twitter: z.array(z.string()),
  }),
});

export type RuntimeConfigResponse = z.infer<typeof RuntimeConfigResponseSchema>;

const optionalPlainOverride = z.string().trim().max(2000).nullable().optional();
const optionalSecretOverride = z.string().trim().min(1).max(2000).nullable().optional();

/**
 * Partial update payload for admin runtime config overrides.
 * - Omitted key (`undefined`): leave unchanged.
 * - Non-empty string: persist as D1 runtime override (takes precedence over Worker env vars).
 * - `null` (or `""` for non-secret fields): clear D1 override and revert to Worker env var / default.
 */
export const UpdateRuntimeConfigRequestSchema = z
  .object({
    LLM_BASE_URL: optionalPlainOverride,
    LLM_API_KEY: optionalSecretOverride,
    LLM_MODEL: optionalPlainOverride,
    LLM_FAST_MODEL: optionalPlainOverride,
    SEARCH_PROVIDER: optionalPlainOverride,
    FETCH_PROVIDER: optionalPlainOverride,
    TWITTER_PROVIDER: optionalPlainOverride,
    TINYFISH_API_KEY: optionalSecretOverride,
    TINYFISH_SEARCH_BASE_URL: optionalPlainOverride,
    TINYFISH_FETCH_BASE_URL: optionalPlainOverride,
    FXTWITTER_BASE_URL: optionalPlainOverride,
    FXTWITTER_USER_AGENT: optionalPlainOverride,
    ADMIN_EMAILS: optionalPlainOverride,
  })
  .strict();

export type UpdateRuntimeConfigRequest = z.infer<typeof UpdateRuntimeConfigRequestSchema>;

export const TestLlmConfigRequestSchema = z
  .object({
    baseUrl: z.string().trim().max(2000).optional(),
    apiKey: z.string().trim().max(2000).optional(),
    model: z.string().trim().max(500).optional(),
  })
  .strict();

export type TestLlmConfigRequest = z.infer<typeof TestLlmConfigRequestSchema>;

export const TestLlmConfigResponseSchema = z.object({
  ok: z.boolean(),
  status: z.number().int().optional(),
  latencyMs: z.number().int(),
  baseUrl: z.string(),
  model: z.string(),
  error: z.string().optional(),
});

export type TestLlmConfigResponse = z.infer<typeof TestLlmConfigResponseSchema>;
