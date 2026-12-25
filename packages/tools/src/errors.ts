import type { ToolCapability } from "./types.js";

export type ToolErrorCode =
  | "INVALID_REQUEST"
  | "UNAUTHORIZED"
  | "INSUFFICIENT_CREDITS"
  | "RATE_LIMITED"
  | "QUOTA_EXHAUSTED"
  | "SERVICE_UNAVAILABLE"
  | "UPSTREAM_ERROR"
  | "NETWORK_ERROR"
  | "PROVIDER_NOT_CONFIGURED";

export interface ToolProviderErrorOptions {
  provider: string;
  capability: ToolCapability;
  code: ToolErrorCode;
  status?: number;
  retryable?: boolean;
  retryAfterSeconds?: number;
  requestId?: string;
  cause?: unknown;
}

export class ToolProviderError extends Error {
  readonly provider: string;
  readonly capability: ToolCapability;
  readonly code: ToolErrorCode;
  readonly status?: number;
  readonly retryable: boolean;
  readonly retryAfterSeconds?: number;
  readonly requestId?: string;

  constructor(message: string, options: ToolProviderErrorOptions) {
    super(message, { cause: options.cause });
    this.name = "ToolProviderError";
    this.provider = options.provider;
    this.capability = options.capability;
    this.code = options.code;
    this.status = options.status;
    this.retryable = options.retryable ?? false;
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.requestId = options.requestId;
  }
}
