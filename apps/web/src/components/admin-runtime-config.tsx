"use client";

import type {
  RuntimeConfigFieldView,
  RuntimeConfigKey,
  RuntimeConfigResponse,
  RuntimeConfigSource,
  TestLlmConfigResponse,
  UpdateRuntimeConfigRequest,
} from "@watchx/shared";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  PlugZap,
  RotateCcw,
  Save,
} from "lucide-react";
import { type FormEvent, useState } from "react";
import { formatRelativeTime, testLlmConfig, updateRuntimeConfig } from "@watchx/client";
import type { Tone } from "@watchx/client";
import { Badge, Button } from "./ui";

interface AdminRuntimeConfigSectionProps {
  config: RuntimeConfigResponse;
  onUpdated: (next: RuntimeConfigResponse) => void;
  onToast: (msg: string) => void;
  onError: (msg: string | null) => void;
}

const SOURCE_BADGE: Record<RuntimeConfigSource, { label: string; tone: Tone }> = {
  override: { label: "运行覆盖", tone: "signal" },
  env: { label: "环境变量", tone: "neutral" },
  default: { label: "默认值", tone: "neutral" },
  unset: { label: "未配置", tone: "warning" },
};

const INPUT_CLASS =
  "h-9 w-full rounded-control border border-line-strong bg-surface px-3 text-body-sm text-fg outline-none placeholder:text-fg-3 focus:border-fg-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-500";

function configKeys(config: RuntimeConfigResponse): RuntimeConfigKey[] {
  return Object.keys(config.fields) as RuntimeConfigKey[];
}

function buildDrafts(config: RuntimeConfigResponse): Record<RuntimeConfigKey, string> {
  const next = {} as Record<RuntimeConfigKey, string>;
  for (const key of configKeys(config)) {
    const field = config.fields[key];
    next[key] = field.secret ? "" : (field.value ?? "");
  }
  return next;
}

function FieldHeader({
  label,
  envKey,
  field,
  resetting,
  onResetOverride,
}: {
  label: string;
  envKey: RuntimeConfigKey;
  field: RuntimeConfigFieldView;
  resetting: boolean;
  onResetOverride: (key: RuntimeConfigKey) => void;
}) {
  const source = SOURCE_BADGE[field.source];
  return (
    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <label htmlFor={`cfg-${envKey}`} className="text-body-sm font-medium text-fg">
          {label}
        </label>
        <code className="rounded-[4px] bg-subtle px-1.5 py-0.5 font-mono text-[11px] text-fg-3">
          {envKey}
        </code>
        <Badge tone={source.tone}>{source.label}</Badge>
      </div>
      {field.hasOverride && (
        <button
          type="button"
          disabled={resetting}
          onClick={() => onResetOverride(envKey)}
          title={field.hasEnvFallback ? "清除运行覆盖，恢复环境变量值" : "清除运行覆盖"}
          className="inline-flex items-center gap-1 rounded-tag px-1.5 py-0.5 text-caption text-fg-3 transition-colors hover:bg-subtle hover:text-fg disabled:opacity-50"
        >
          {resetting ? (
            <Loader2 className="h-3 w-3 animate-spin motion-reduce:animate-none" />
          ) : (
            <RotateCcw className="h-3 w-3" />
          )}
          {field.hasEnvFallback ? "恢复环境变量" : "清除覆盖"}
        </button>
      )}
    </div>
  );
}

function FieldHint({ field, fallbackHint }: { field: RuntimeConfigFieldView; fallbackHint?: string }) {
  const parts: string[] = [];
  if (field.secret) {
    if (field.maskedValue) {
      parts.push(`当前生效: ${field.maskedValue}`);
    } else {
      parts.push("当前未设置密钥");
    }
    if (field.hasOverride && field.hasEnvFallback) {
      parts.push("已覆盖环境变量密钥");
    }
  } else {
    if (field.hasOverride && field.envValue) {
      parts.push(`环境变量值: ${field.envValue}`);
    } else if (field.defaultValue && field.source !== "default") {
      parts.push(`默认: ${field.defaultValue}`);
    }
  }
  if (field.updatedAt) {
    parts.push(`更新于 ${formatRelativeTime(field.updatedAt)}`);
  }
  if (fallbackHint) {
    parts.push(fallbackHint);
  }
  if (parts.length === 0) return null;
  return <p className="mt-1 text-caption text-fg-3">{parts.join(" · ")}</p>;
}

export function AdminRuntimeConfigSection({
  config,
  onUpdated,
  onToast,
  onError,
}: AdminRuntimeConfigSectionProps) {
  const [edits, setEdits] = useState<Partial<Record<RuntimeConfigKey, string>>>({});
  const drafts = { ...buildDrafts(config), ...edits };
  const [revealedSecrets, setRevealedSecrets] = useState<Partial<Record<RuntimeConfigKey, boolean>>>({});
  const [showAdvancedTools, setShowAdvancedTools] = useState(() =>
    Boolean(
      config.fields.TINYFISH_SEARCH_BASE_URL.hasOverride ||
        config.fields.TINYFISH_FETCH_BASE_URL.hasOverride ||
        config.fields.FXTWITTER_BASE_URL.hasOverride ||
        config.fields.FXTWITTER_USER_AGENT.hasOverride,
    ),
  );
  const [saving, setSaving] = useState(false);
  const [resettingKey, setResettingKey] = useState<RuntimeConfigKey | null>(null);
  const [testingLlm, setTestingLlm] = useState(false);
  const [testResult, setTestResult] = useState<TestLlmConfigResponse | null>(null);

  const busy = saving || testingLlm || resettingKey !== null;

  const setFieldDraft = (key: RuntimeConfigKey, value: string) => {
    setEdits((prev) => ({ ...prev, [key]: value }));
    if (key === "LLM_BASE_URL" || key === "LLM_API_KEY" || key === "LLM_MODEL") {
      setTestResult(null);
    }
  };

  const keys = configKeys(config);

  function collectPatch(): UpdateRuntimeConfigRequest {
    const patch: UpdateRuntimeConfigRequest = {};
    for (const key of keys) {
      const field = config.fields[key];
      const draft = drafts[key].trim();
      if (field.secret) {
        if (draft.length > 0) {
          patch[key] = draft;
        }
      } else {
        const baseline = (field.value ?? "").trim();
        if (draft !== baseline) {
          patch[key] = draft.length > 0 ? draft : null;
        }
      }
    }
    return patch;
  }

  const pendingPatch = collectPatch();
  const dirtyKeys = Object.keys(pendingPatch) as RuntimeConfigKey[];
  const overrideCount = keys.filter((k) => config.fields[k].hasOverride).length;

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (dirtyKeys.length === 0 || busy) return;
    setSaving(true);
    onError(null);
    try {
      const next = await updateRuntimeConfig(pendingPatch);
      onUpdated(next);
      setEdits({});
      setRevealedSecrets({});
      onToast(`已保存 ${dirtyKeys.length} 项运行配置，立即生效`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "保存运行配置失败");
    } finally {
      setSaving(false);
    }
  }

  async function handleResetOverride(key: RuntimeConfigKey) {
    if (busy) return;
    setResettingKey(key);
    onError(null);
    try {
      const next = await updateRuntimeConfig({ [key]: null });
      onUpdated(next);
      setEdits((prev) => {
        const remaining = { ...prev };
        delete remaining[key];
        return remaining;
      });
      setRevealedSecrets({});
      setTestResult(null);
      onToast(`已清除 ${key} 运行覆盖`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "清除运行覆盖失败");
    } finally {
      setResettingKey(null);
    }
  }

  async function handleTestLlm() {
    if (busy) return;
    setTestingLlm(true);
    setTestResult(null);
    onError(null);
    try {
      const result = await testLlmConfig({
        baseUrl: drafts.LLM_BASE_URL.trim() || undefined,
        apiKey: drafts.LLM_API_KEY.trim() || undefined,
        model: drafts.LLM_MODEL.trim() || undefined,
      });
      setTestResult(result);
    } catch (err) {
      onError(err instanceof Error ? err.message : "模型连通性测试失败");
    } finally {
      setTestingLlm(false);
    }
  }

  function renderSecretInput(key: "LLM_API_KEY" | "TINYFISH_API_KEY", label: string, placeholder: string) {
    const field = config.fields[key];
    const revealed = Boolean(revealedSecrets[key]);
    return (
      <div>
        <FieldHeader
          label={label}
          envKey={key}
          field={field}
          resetting={resettingKey === key}
          onResetOverride={(k) => void handleResetOverride(k)}
        />
        <div className="relative">
          <input
            id={`cfg-${key}`}
            type={revealed ? "text" : "password"}
            autoComplete="new-password"
            spellCheck={false}
            value={drafts[key]}
            onChange={(e) => setFieldDraft(key, e.target.value)}
            placeholder={
              field.maskedValue ? `留空保持当前密钥 (${field.maskedValue})` : placeholder
            }
            className={`${INPUT_CLASS} pr-9 font-mono`}
          />
          <button
            type="button"
            aria-label={revealed ? "隐藏输入" : "显示输入"}
            onClick={() => setRevealedSecrets((prev) => ({ ...prev, [key]: !prev[key] }))}
            className="absolute top-1/2 right-2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-tag text-fg-3 hover:bg-subtle hover:text-fg"
          >
            {revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          </button>
        </div>
        <FieldHint field={field} />
      </div>
    );
  }

  function renderTextInput(
    key: RuntimeConfigKey,
    label: string,
    options?: {
      placeholder?: string;
      type?: "text" | "url";
      mono?: boolean;
      hint?: string;
    },
  ) {
    const field = config.fields[key];
    return (
      <div>
        <FieldHeader
          label={label}
          envKey={key}
          field={field}
          resetting={resettingKey === key}
          onResetOverride={(k) => void handleResetOverride(k)}
        />
        <input
          id={`cfg-${key}`}
          type={options?.type ?? "text"}
          spellCheck={false}
          value={drafts[key]}
          onChange={(e) => setFieldDraft(key, e.target.value)}
          placeholder={options?.placeholder ?? field.defaultValue ?? ""}
          className={`${INPUT_CLASS} ${options?.mono ? "font-mono" : ""}`}
        />
        <FieldHint field={field} fallbackHint={options?.hint} />
      </div>
    );
  }

  function renderProviderSelect(
    key: "SEARCH_PROVIDER" | "FETCH_PROVIDER" | "TWITTER_PROVIDER",
    label: string,
    providers: string[],
  ) {
    const field = config.fields[key];
    const current = drafts[key];
    const options = current && !providers.includes(current) ? [current, ...providers] : providers;
    return (
      <div>
        <FieldHeader
          label={label}
          envKey={key}
          field={field}
          resetting={resettingKey === key}
          onResetOverride={(k) => void handleResetOverride(k)}
        />
        <select
          id={`cfg-${key}`}
          value={current}
          onChange={(e) => setFieldDraft(key, e.target.value)}
          className={INPUT_CLASS}
        >
          {options.map((provider) => (
            <option key={provider} value={provider}>
              {provider}
            </option>
          ))}
        </select>
        <FieldHint field={field} />
      </div>
    );
  }

  return (
    <fieldset disabled={busy} className="min-w-0 rounded-card border border-line bg-surface shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-fg-3" />
          <h2 className="text-title font-semibold text-fg">模型与密钥配置</h2>
        </div>
        <div className="flex items-center gap-1.5">
          {overrideCount > 0 && <Badge tone="signal">{overrideCount} 项运行覆盖</Badge>}
          <Badge tone={config.llmConfigured ? "success" : "warning"}>
            {config.llmConfigured ? "模型已就绪" : "模型未配置"}
          </Badge>
        </div>
      </div>

      <form onSubmit={handleSave} className="divide-y divide-line">
        <div className="bg-subtle/60 px-4 py-2.5 text-caption text-fg-2 sm:px-5">
          运行时配置存储在 D1 数据库中并<span className="font-medium text-fg">立即热生效</span>，优先级高于
          Worker 环境变量与 Secrets。环境变量失效时可直接在此替换，或随时恢复回退到环境变量。
        </div>

        {/* Group 1: LLM */}
        <div className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-body-sm font-semibold text-fg">大模型配置（OpenAI 兼容接口）</h3>
              <p className="text-caption text-fg-3">
                所有对话与监控任务统一通过该接口调度，修改后下次请求立即生效。
              </p>
            </div>
            <Button type="button" size="sm" disabled={testingLlm} onClick={() => void handleTestLlm()}>
              {testingLlm ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
              ) : (
                <PlugZap className="h-3.5 w-3.5" />
              )}
              测试模型连接
            </Button>
          </div>

          {testResult && (
            <div
              className={`flex items-start gap-2 rounded-control px-3 py-2.5 text-body-sm ${
                testResult.ok ? "bg-success-bg text-success-fg" : "bg-danger-bg text-danger-fg"
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <div className="min-w-0 break-all">
                <p className="font-medium">
                  {testResult.ok
                    ? `模型连通正常 (${testResult.latencyMs}ms · HTTP ${testResult.status ?? 200})`
                    : `模型连通失败 (${testResult.latencyMs}ms)`}
                </p>
                <p className="mt-0.5 font-mono text-caption opacity-90">
                  {testResult.model} @ {testResult.baseUrl}
                </p>
                {testResult.error && <p className="mt-1 text-caption">{testResult.error}</p>}
              </div>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            {renderTextInput("LLM_BASE_URL", "模型 API Base URL", {
              type: "url",
              mono: true,
              placeholder: "https://api.openai.com/v1",
            })}
            {renderSecretInput("LLM_API_KEY", "模型 API Key", "sk-...")}
            {renderTextInput("LLM_MODEL", "主模型名称", {
              mono: true,
              placeholder: "gpt-4.1-mini / deepseek-v4p1-flash-1214-ultrafast",
            })}
            {renderTextInput("LLM_FAST_MODEL", "轻量模型名称（可选）", {
              mono: true,
              placeholder: "留空则复用主模型",
            })}
          </div>
        </div>

        {/* Group 2: Tools & Search */}
        <div className="space-y-4 p-4 sm:p-5">
          <div>
            <h3 className="text-body-sm font-semibold text-fg">搜索、抓取与 X/Twitter 工具</h3>
            <p className="text-caption text-fg-3">
              配置网页搜索/正文抓取（TinyFish）与 X/Twitter 数据源（FxTwitter）。
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {renderSecretInput("TINYFISH_API_KEY", "TinyFish API Key", "tf-...")}
            {renderTextInput("FXTWITTER_BASE_URL", "FxTwitter API Base URL", {
              type: "url",
              mono: true,
              placeholder: "https://api.fxtwitter.com",
            })}
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            {renderProviderSelect("SEARCH_PROVIDER", "搜索 Provider", config.availableProviders.search)}
            {renderProviderSelect("FETCH_PROVIDER", "抓取 Provider", config.availableProviders.fetch)}
            {renderProviderSelect("TWITTER_PROVIDER", "Twitter Provider", config.availableProviders.twitter)}
          </div>

          <div>
            <button
              type="button"
              onClick={() => setShowAdvancedTools((prev) => !prev)}
              className="inline-flex items-center gap-1 text-caption font-medium text-fg-2 hover:text-fg"
            >
              {showAdvancedTools ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
              高级端点与请求头设置（TinyFish 自定义 URL / FxTwitter User-Agent）
            </button>

            {showAdvancedTools && (
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                {renderTextInput("TINYFISH_SEARCH_BASE_URL", "TinyFish Search Base URL", {
                  type: "url",
                  mono: true,
                  placeholder: "https://api.search.tinyfish.ai",
                })}
                {renderTextInput("TINYFISH_FETCH_BASE_URL", "TinyFish Fetch Base URL", {
                  type: "url",
                  mono: true,
                  placeholder: "https://api.fetch.tinyfish.ai",
                })}
                <div className="sm:col-span-2">
                  {renderTextInput("FXTWITTER_USER_AGENT", "FxTwitter User-Agent（可选）", {
                    mono: true,
                    placeholder: "留空使用默认 User-Agent",
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Group 3: Admin Access */}
        <div className="space-y-3 p-4 sm:p-5">
          <div>
            <h3 className="text-body-sm font-semibold text-fg">管理员权限</h3>
            <p className="text-caption text-fg-3">
              多个管理员邮箱使用英文逗号分隔；为避免锁死，保存时必须保留当前登录邮箱。
            </p>
          </div>
          {renderTextInput("ADMIN_EMAILS", "管理员邮箱列表", {
            mono: true,
            placeholder: "admin@example.com, ops@example.com",
          })}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 bg-subtle/40 px-4 py-3 sm:px-5">
          <span className="text-caption text-fg-3">
            {dirtyKeys.length > 0 ? `有 ${dirtyKeys.length} 项待保存更改` : "当前无未保存更改"}
          </span>
          <div className="flex items-center gap-2">
            {dirtyKeys.length > 0 && (
              <Button
                type="button"
                size="sm"
                disabled={saving}
                onClick={() => {
                  setEdits({});
                  setRevealedSecrets({});
                  setTestResult(null);
                }}
              >
                撤销更改
              </Button>
            )}
            <Button type="submit" variant="primary" size="sm" disabled={dirtyKeys.length === 0 || saving}>
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              保存配置
            </Button>
          </div>
        </div>
      </form>
    </fieldset>
  );
}
