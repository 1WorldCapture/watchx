/**
 * Pluggable cache store for ToolRouter.
 * Default implementation is an in-memory bounded TTL map; can later be swapped for Cloudflare KV
 * or cross-tenant shared hot-cache without changing ToolRouter or providers.
 */
export interface ToolCacheStore {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T, ttlMs: number): Promise<void>;
}

interface MemoryCacheEntry {
  value: unknown;
  expiresAt: number;
}

export class MemoryToolCache implements ToolCacheStore {
  private readonly entries = new Map<string, MemoryCacheEntry>();
  private readonly maxEntries: number;
  private readonly now: () => number;

  constructor(options: { maxEntries?: number; now?: () => number } = {}) {
    this.maxEntries = options.maxEntries ?? 500;
    this.now = options.now ?? (() => Date.now());
  }

  async get<T>(key: string): Promise<T | null> {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= this.now()) {
      this.entries.delete(key);
      return null;
    }
    return entry.value as T;
  }

  async set<T>(key: string, value: T, ttlMs: number): Promise<void> {
    if (ttlMs <= 0) return;
    if (this.entries.size >= this.maxEntries && !this.entries.has(key)) {
      this.evictExpiredOrOldest();
    }
    this.entries.set(key, {
      value,
      expiresAt: this.now() + ttlMs,
    });
  }

  private evictExpiredOrOldest(): void {
    const current = this.now();
    for (const [k, v] of this.entries) {
      if (v.expiresAt <= current) {
        this.entries.delete(k);
      }
    }
    if (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey);
      }
    }
  }
}

/**
 * Deterministic canonical JSON serializer so equivalent parameter objects produce identical cache keys.
 */
export function canonicalizeForCache(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeForCache(item)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries
    .map(([k, v]) => `${JSON.stringify(k)}:${canonicalizeForCache(v)}`)
    .join(",")}}`;
}
