# WatchX

AI-powered multi-tenant SaaS intelligence & continuous topic monitoring platform built on **Cloudflare Workers + Durable Objects (`PiHarness`) + D1 + Next.js (`@opennextjs/cloudflare`)**.

See [`docs/architecture.md`](./docs/architecture.md) for the complete architecture design.

## Architecture Overview

- **`apps/web`** — Next.js 15 App Router responsive Web UI (Mobile single-column bottom nav / Tablet 2-column / Desktop 3-column workspace) with same-origin `/api/*` proxy via Cloudflare Service Binding (`WATCHX_API`).
- **`apps/worker`** — Hono API Worker, Web Crypto PBKDF2 + HttpOnly Cookie multi-tenant auth, Cloudflare D1 (Drizzle ORM), and per-user `UserWorkspace` Durable Object running `@earendil-works/pi-durable` via Cloudflare Agents SDK `PiHarness`.
- **`packages/agent-runtime`** — Platform-managed OpenAI-compatible LLM provider (`@earendil-works/pi-ai`), Master Coordinator Agent extension (continuous chat, silent reconnaissance, overlap detection, confirmation proposals), Topic Agent extension (delta monitoring, dedup, upward signals), and hibernating durable scheduler (`sleepUntil` + DO Alarms).
- **`packages/tools`** — Pluggable `SearchProvider` and `FetchProvider` capability abstractions with Phase 1 **TinyFish** (`TinySearch` + `TinyFetch`) implementations, short-TTL idempotent `ToolRouter` caching, and automatic Credits metering.
- **`packages/shared`** — Shared Zod domain schemas (`TopicSpec`, `TopicState`, `TopicProposal`, `TopicUpdate`) and deterministic `calculateCredits` RateCard converter.

## Local Development

```bash
pnpm install
pnpm db:migrate:local
```

Create `apps/worker/.dev.vars` (based on `.env.example`):

```env
LLM_BASE_URL=https://api.openai.com/v1
LLM_API_KEY=sk-...
LLM_MODEL=gpt-4.1-mini
SEARCH_PROVIDER=tinyfish
FETCH_PROVIDER=tinyfish
TINYFISH_API_KEY=tf-...
COOKIE_SECURE=false
```

Run Worker & Web in two terminals:

```bash
pnpm dev:worker   # http://127.0.0.1:8787
pnpm dev:web      # http://127.0.0.1:3000
```

## Deploying to Cloudflare

1. Create the D1 database and update `database_id` in `apps/worker/wrangler.jsonc`:
   ```bash
   pnpm --filter @watchx/worker exec wrangler d1 create watchx-db
   pnpm --filter @watchx/worker db:migrate:remote
   ```
2. Configure Secrets on `watchx-worker`:
   ```bash
   pnpm --filter @watchx/worker exec wrangler secret put LLM_BASE_URL
   pnpm --filter @watchx/worker exec wrangler secret put LLM_API_KEY
   pnpm --filter @watchx/worker exec wrangler secret put LLM_MODEL
   pnpm --filter @watchx/worker exec wrangler secret put TINYFISH_API_KEY
   ```
3. Deploy the Worker backend first (so the `WATCHX_API` Service Binding exists), then build & deploy Next.js Web:
   ```bash
   pnpm --filter @watchx/worker run deploy
   pnpm --filter @watchx/web build:cf
   pnpm --filter @watchx/web run deploy
   ```

## Scripts

- `pnpm typecheck` — TypeScript check across all workspace packages
- `pnpm test` — Vitest unit tests (`shared`, `tools`, `agent-runtime`, `worker`)
- `pnpm build` — Production build across all packages
