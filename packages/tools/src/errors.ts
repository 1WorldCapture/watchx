export type ToolErrorCode =
  | "INVALID_REQUEST"
  | "UNAUTHORIZED"
  | "INSUFFICIENT_CREDITS"
  | "RATE_LIMITED"
  | "QUOTA_EXHAUSTED"
  | "UPSTREAM_ERROR"
  | "NETWORK_ERROR"
  | "PROVIDER_NOT_CONFIGURED";

export interface ToolProviderErrorOptions {
  provider: string;
  capability: "search" | "fetch";
  code: ToolErrorCode;
  status?: number;
  retryable?: boolean;
  retryAfterSeconds?: number;
  requestId?: string;
  cause?: unknown;
}

export class ToolProviderError extends Error {
  readonly provider: string;
  readonly capability: "search" | "fetch";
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
