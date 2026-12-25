import type { Api, Model } from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { createModels, createProvider, type MutableModels } from "@earendil-works/pi-ai/models";
import type { ModelRef } from "@earendil-works/pi-durable";

export const WATCHX_LLM_PROVIDER_ID = "watchx-llm";

export interface OpenAICompatibleConfig {
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  fastModel?: string;
  contextWindow?: number;
  maxTokens?: number;
}

export interface WatchXModelsBundle {
  models: MutableModels;
  configured: boolean;
  defaultModel?: Model<"openai-completions">;
  defaultModelRef?: ModelRef;
  fastModelRef?: ModelRef;
}

export const DEFAULT_LLM_BASE_URL = "https://api.openai.com/v1";

function normalizeBaseUrl(raw?: string): string {
  const trimmed = raw?.trim();
  if (!trimmed) return DEFAULT_LLM_BASE_URL;
  return trimmed.replace(/\/+$/, "");
}

function buildChatModel(
  id: string,
  baseUrl: string,
  contextWindow: number,
  maxTokens: number,
): Model<"openai-completions"> {
  return {
    id,
    name: id,
    api: "openai-completions",
    provider: WATCHX_LLM_PROVIDER_ID,
    baseUrl,
    reasoning: false,
    input: ["text"],
    cost: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
    },
    contextWindow,
    maxTokens,
  };
}

/**
 * Updates an existing WatchXModelsBundle in-place so active PiHarness instances
 * immediately pick up runtime LLM baseUrl / apiKey / model changes without restarting.
 */
export function applyOpenAICompatibleConfig(
  bundle: WatchXModelsBundle,
  config: OpenAICompatibleConfig,
): WatchXModelsBundle {
  const apiKey = config.apiKey?.trim();
  const modelId = config.model?.trim();
  const fastModelId = config.fastModel?.trim();

  if (!apiKey || !modelId) {
    bundle.models.deleteProvider(WATCHX_LLM_PROVIDER_ID);
    bundle.configured = false;
    bundle.defaultModel = undefined;
    bundle.defaultModelRef = undefined;
    bundle.fastModelRef = undefined;
    return bundle;
  }

  const baseUrl = normalizeBaseUrl(config.baseUrl);
  const contextWindow = config.contextWindow ?? 128_000;
  const maxTokens = config.maxTokens ?? 8_192;

  const primaryModel = buildChatModel(modelId, baseUrl, contextWindow, maxTokens);
  const catalog: Model<"openai-completions">[] = [primaryModel];
  if (fastModelId && fastModelId !== modelId) {
    catalog.push(buildChatModel(fastModelId, baseUrl, contextWindow, maxTokens));
  }

  const provider = createProvider<"openai-completions">({
    id: WATCHX_LLM_PROVIDER_ID,
    name: "WatchX OpenAI-Compatible LLM",
    baseUrl,
    auth: {
      apiKey: {
        name: "WatchX LLM API Key",
        login: async () => ({ type: "api_key", key: apiKey }),
        resolve: async ({ signal }) => {
          signal.throwIfAborted();
          return {
            auth: { apiKey, baseUrl },
            source: "LLM_API_KEY",
          };
        },
      },
    },
    models: catalog,
    getDefaultModelId: () => modelId,
    api: openAICompletionsApi(),
  });

  bundle.models.setProvider(provider);
  bundle.configured = true;
  bundle.defaultModel = primaryModel;
  bundle.defaultModelRef = {
    provider: WATCHX_LLM_PROVIDER_ID,
    modelId,
  };
  bundle.fastModelRef = fastModelId
    ? { provider: WATCHX_LLM_PROVIDER_ID, modelId: fastModelId }
    : undefined;

  return bundle;
}

/**
 * Configures a platform-managed OpenAI-compatible Chat Completions provider in pi-ai.
 * Users never choose models directly; WatchX routes all runs through this unified config.
 */
export function createOpenAICompatibleModels(config: OpenAICompatibleConfig): WatchXModelsBundle {
  const bundle: WatchXModelsBundle = {
    models: createModels(),
    configured: false,
  };
  return applyOpenAICompatibleConfig(bundle, config);
}

export function isPiModelConfigured(bundle: WatchXModelsBundle): bundle is WatchXModelsBundle & {
  configured: true;
  defaultModel: Model<Api>;
  defaultModelRef: ModelRef;
} {
  return bundle.configured && Boolean(bundle.defaultModel && bundle.defaultModelRef);
}
