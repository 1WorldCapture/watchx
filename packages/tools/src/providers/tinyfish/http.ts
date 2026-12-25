import { ToolProviderError, type ToolErrorCode } from "../../errors.js";
import type { ToolCapability } from "../../types.js";

interface TinyFishErrorEnvelope {
  error?:
    | string
    | {
        code?: string;
        message?: string;
        details?: {
          reason?: string;
          window_seconds?: number;
        };
      };
  message?: string;
  request_id?: string;
}

export async function buildTinyFishHttpError(
  response: Response,
  capability: ToolCapability,
): Promise<ToolProviderError> {
  const status = response.status;
  const retryAfterRaw = response.headers.get("retry-after");
  const retryAfterSeconds = retryAfterRaw ? Number.parseInt(retryAfterRaw, 10) : undefined;

  let body: TinyFishErrorEnvelope | null = null;
  let fallbackText = "";
  try {
    const text = await response.text();
    fallbackText = text.slice(0, 300);
    body = JSON.parse(text) as TinyFishErrorEnvelope;
  } catch {
    body = null;
  }

  const errorObj = typeof body?.error === "object" && body.error !== null ? body.error : undefined;
  const reason = errorObj?.details?.reason;
  const message =
    errorObj?.message ??
    (typeof body?.error === "string" ? body.error : undefined) ??
    body?.message ??
    (fallbackText || `TinyFish ${capability} request failed with HTTP ${status}`);

  let code: ToolErrorCode = "UPSTREAM_ERROR";
  let retryable = false;

  if (status === 400 || status === 422) {
    code = "INVALID_REQUEST";
  } else if (status === 401 || status === 403) {
    code = "UNAUTHORIZED";
  } else if (status === 402) {
    code = "INSUFFICIENT_CREDITS";
  } else if (status === 429) {
    if (reason === "free_allowance_exhausted") {
      code = "QUOTA_EXHAUSTED";
      retryable = false;
    } else {
      code = "RATE_LIMITED";
      retryable = true;
    }
  } else if (status >= 500) {
    code = "UPSTREAM_ERROR";
    retryable = true;
  }

  return new ToolProviderError(message, {
    provider: "tinyfish",
    capability,
    code,
    status,
    retryable,
    retryAfterSeconds: Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : undefined,
    requestId: body?.request_id,
  });
}
