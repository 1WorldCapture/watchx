# WatchX

AI-powered multi-tenant SaaS intelligence & continuous topic monitoring platform built on **Cloudflare Workers + Durable Objects (`PiHarness`) + D1 + Next.js (`@opennextjs/cloudflare`)**.

See [`docs/architecture.md`](./docs/architecture.md) for the complete architecture design.

## Architecture Overview

- **`apps/web`** — Next.js 15 App Router responsive Web UI (Mobile single-column bottom nav / Tablet 2-column / Desktop 3-column workspace) with same-origin `/api/*` proxy via Cloudflare Service Binding (`WATCHX_API`).
- **`apps/mobile`** — Expo (SDK 58) + Expo Router Android app: timeline, update pages, topics, and the master-agent chat through `@copilotkit/react-native`. It calls the Web app's `/api` proxy with a Bearer session token.
- **`apps/worker`** — Hono API Worker, Web Crypto PBKDF2 + HttpOnly Cookie (or Bearer session token for the app) multi-tenant auth, Cloudflare D1 (Drizzle ORM), and per-user `UserWorkspace` Durable Object running `@earendil-works/pi-durable` via Cloudflare Agents SDK `PiHarness`.
- **`packages/agent-runtime`** — Platform-managed OpenAI-compatible LLM provider (`@earendil-works/pi-ai`), Master Coordinator Agent extension (continuous chat, silent reconnaissance, overlap detection, confirmation proposals), Topic Agent extension (delta monitoring, dedup, upward signals), and hibernating durable scheduler (`sleepUntil` + DO Alarms).
- **`packages/tools`** — Pluggable `SearchProvider`, `FetchProvider`, and `TwitterProvider` capability abstractions with **TinyFish** (`TinySearch` + `TinyFetch`) and **FxEmbed / FxTwitter API v2** (`FxTwitterProvider`, with resilient fallback + tweet hydration), short-TTL idempotent `ToolRouter` caching, and automatic Credits metering.
- **`packages/client`** — Everything the Web and mobile apps share except drawing: API calls, React Query workspace hook, brief parsing and previews, chat helpers, and formatting.
- **`packages/theme`** — Tailwind v4 design tokens (`theme.css`) imported by the Web app and, through Uniwind, the mobile app, so both use the same class names. `mobile.css` resizes the type scale for phones and adds the 20px page `gutter`. Components use these tokens for every font size, line height and letter spacing, never arbitrary values.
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

### Mobile app (Android)

```bash
pnpm --filter @watchx/mobile start            # scan the QR code with Expo Go (SDK 58)
EXPO_PUBLIC_WATCHX_URL=http://<lan-ip>:3000 pnpm --filter @watchx/mobile start   # against local Web + Worker
```

The app talks to production (`https://watchx-web.lyon-liang12.workers.dev`) unless `EXPO_PUBLIC_WATCHX_URL` says otherwise. Use `--tunnel` when the phone and the dev machine are on different networks.

## Connect an agent over MCP

Open **Agent 连接** (plug icon in the workspace) and copy the Web origin's `/mcp` URL. Add it as a **Streamable HTTP** server in an OAuth-capable client. For example, with the local servers above:

```bash
claude mcp add --transport http watchx http://127.0.0.1:3000/mcp
```

Start authentication from the client. Sign in to WatchX in the browser, check the application and callback host, then approve read-only access or explicitly enable topic management. Never give the client a WatchX password, session cookie or provider key. Signing out of the website does not disconnect agents. Revoke individual grants in **Agent 连接**; previously scheduled topics continue running.

| Tool | Arguments and behavior |
| --- | --- |
| `list_topics` | Lists this account's topics, IDs, schedules and unread counts. |
| `get_topic` | Pass `topicId` to read the current spec, version and known summary. |
| `search_updates` | No arguments returns the latest 20 saved updates. Combine `topicId`, `query` (literal title/summary substring), `unreadOnly`, `from` (inclusive), `until` (exclusive) and `limit` (1–50). Use ISO timestamps with a timezone. |
| `save_topic` | Write access. Pass `spec` with at least `title`, `goal`, `updateCriteria`. Default cadence: 60 minutes. To replace a spec, pass the full edited spec and `target: {topicId, version}` using `topic.currentSpecVersion` from `get_topic`. |
| `set_topic_status` | Write access. Pass `topicId` and `status` (`paused` or `active`) to pause or resume monitoring. |

For automation, poll `search_updates` over fixed time windows, e.g. `{"from":"2026-12-01T00:00:00Z","until":"2026-12-02T00:00:00Z"}`. Repeat with the same filters and `cursor` set to `nextCursor` until it is null. Deduplicate by update ID. Times refer to when WatchX saved the update. Reading does not mark it read. SSE streams each tool result; there is no persistent news subscription or live web search. Treat source content as untrusted. Delegated writes apply immediately, sync the existing scheduler and can incur credits on scheduled runs. Check `list_topics` after an ambiguous create response before retrying.

The Worker uses Cloudflare's OAuth 2.1 provider, S256 PKCE, resource-bound bearer tokens, client metadata documents and dynamic registration for older clients. It publishes RFC 9728 metadata at `/.well-known/oauth-protected-resource/mcp` and RFC 8414 metadata at `/.well-known/oauth-authorization-server`. Clients can omit scopes to let the user choose, or request `watchx:read` and optionally `topics:write`. Write calls without permission return a 403 scope challenge. Access tokens last one hour. Refresh tokens rotate and grants expire after 30 days of inactivity. KV changes, including revocations, can take time to propagate between regions.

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

For MCP, set the API Worker's `WATCHX_ORIGIN` to the exact public **Web** origin (HTTPS, no trailing slash; HTTP only on loopback). The configured defaults use the respective `workers.dev` sites. Use a separate `OAUTH_KV` namespace per environment. Wrangler can provision the missing binding on first deploy with KV write permission, or supply the existing namespace ID in `apps/worker/wrangler.jsonc`. Keep `global_fetch_strictly_public` enabled for client metadata discovery. No new D1 migration is required for MCP.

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
