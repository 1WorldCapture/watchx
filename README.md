# WatchX

AI-powered multi-tenant SaaS intelligence & continuous topic monitoring platform built on **Cloudflare Workers + Durable Objects (`PiHarness`) + D1 + Next.js (`@opennextjs/cloudflare`)**.

See [`docs/architecture.md`](./docs/architecture.md) for the complete architecture design.

## Architecture Overview

- **`apps/web`** — Next.js 15 App Router responsive Web UI (Mobile single-column bottom nav / Tablet 2-column / Desktop 3-column workspace) with same-origin `/api/*` proxy via Cloudflare Service Binding (`WATCHX_API`).
- **`apps/worker`** — Hono API Worker, Web Crypto PBKDF2 + HttpOnly Cookie multi-tenant auth, Cloudflare D1 (Drizzle ORM), and per-user `UserWorkspace` Durable Object running `@earendil-works/pi-durable` via Cloudflare Agents SDK `PiHarness`.
- **`packages/agent-runtime`** — Platform-managed OpenAI-compatible LLM provider (`@earendil-works/pi-ai`), Master Coordinator Agent extension (continuous chat, silent reconnaissance, overlap detection, confirmation proposals), Topic Agent extension (delta monitoring, dedup, upward signals), and hibernating durable scheduler (`sleepUntil` + DO Alarms).
- **`packages/tools`** — Pluggable `SearchProvider`, `FetchProvider`, and `TwitterProvider` capability abstractions with **TinyFish** (`TinySearch` + `TinyFetch`) and **FxEmbed / FxTwitter API v2** (`FxTwitterProvider`, with resilient fallback + tweet hydration), short-TTL idempotent `ToolRouter` caching, and automatic Credits metering.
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
TWITTER_PROVIDER=fxtwitter
TINYFISH_API_KEY=tf-...
FXTWITTER_BASE_URL=https://api.fxtwitter.com
COOKIE_SECURE=false
ADMIN_EMAILS=you@example.com
```

Run Worker & Web in two terminals:

```bash
pnpm dev:worker   # http://127.0.0.1:8787
pnpm dev:web      # http://127.0.0.1:3000
```

## Registration & Admin Console

Registration is **invite-only by default**. Visitors without an invite can join the waitlist from the login page.

- `ADMIN_EMAILS` (comma-separated) names the admins. Admins can always register, and they see a shield icon in the workspace that opens `/admin`.
- In `/admin`, admins switch between invite-only and open registration, create single-use invite links (optionally bound to one email), revoke unused invites, invite people from the waitlist with one click, and override runtime model/provider URLs and API keys (`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`, `LLM_FAST_MODEL`, `TINYFISH_API_KEY`, tool provider endpoints, and `ADMIN_EMAILS`) in D1 with live hot-reload and LLM connectivity testing. Invite links are copied to the clipboard; WatchX does not email them.

## Deploying to Cloudflare (`dev` & `production`)

WatchX defines two isolated Cloudflare environments in `apps/worker/wrangler.jsonc` and `apps/web/wrangler.jsonc`:

| Environment | Worker | Web (OpenNext) | D1 Database |
| :--- | :--- | :--- | :--- |
| **`dev`** | `watchx-worker-dev` | `watchx-web-dev` | `watchx-db-dev` |
| **`production`** | `watchx-worker` | `watchx-web` | `watchx-db` |

1. Apply D1 migrations for the target environment:
   ```bash
   pnpm db:migrate:dev    # dev
   pnpm db:migrate:prod   # production
   ```
2. Configure Secrets on the target Worker (`--env dev` or `--env production`):
   ```bash
   pnpm --filter @watchx/worker exec wrangler secret put LLM_API_KEY --env dev
   pnpm --filter @watchx/worker exec wrangler secret put TINYFISH_API_KEY --env dev
   pnpm --filter @watchx/worker exec wrangler secret put ADMIN_EMAILS --env dev
   ```
3. Deploy Worker backend + OpenNext Web frontend:
   ```bash
   pnpm deploy:dev    # deploys watchx-worker-dev + watchx-web-dev
   pnpm deploy:prod   # deploys watchx-worker + watchx-web
   ```

## Scripts

- `pnpm typecheck` — TypeScript check across all workspace packages
- `pnpm test` — Vitest unit and component tests (`shared`, `tools`, `agent-runtime`, `worker`, `web`)
- `pnpm build` — Production build across all packages
