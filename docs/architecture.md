# WatchX 架构设计文档（Phase 1 MVP — Cloudflare 全栈版）

## 1. 产品定位与阶段边界

**WatchX** 是一个多租户 SaaS AI 信息追踪平台：用户通过与专属 **主 Agent** 自然对话表达关注兴趣，系统在后台为每个主题维护独立的 **Topic Agent**，按设定周期自动检索、抓取、去重并汇总最新进展，将“人反复搜信息”转变为“Agent 持续盯盘并推送增量情报”。

### 1.1 Phase 1（MVP）范围 vs 后续演进

| 维度 | Phase 1（MVP 必须跑通） | Phase 2+（架构预留，暂不实现） |
| :--- | :--- | :--- |
| **部署底座** | **Cloudflare 全栈**（Next.js via OpenNext + Workers + Durable Objects `PiHarness` + D1） | 按需外挂重型抓取容器（如 Python/Playwright 微服务） |
| **客户端** | **Next.js Web**（响应式适配手机 / 平板 / 桌面三尺寸） | iOS / Android / Pad 原生客户端与系统级 Push |
| **多租户** | 注册/登录、HttpOnly Cookie Session、严格 `user_id` 数据隔离 + 每用户独立 Durable Object | 团队 Workspace、权限角色、共享订阅 |
| **Agent 核心** | **用户级主 Agent**（连续对话、调研查重、提案确认）+ **Topic 子 Agent**（DO Alarm 定时唤醒、空闲休眠零算力费、增量去重简报） | 跨主题综合周报、主动治理对话推送 |
| **模型对接** | 平台统一 OpenAI 兼容接口（`baseUrl` + `apiKey` + `model`），用户无感 | 后台智能路由（初筛轻量模型 / 深度分析模型） |
| **工具体系** | 抽象 `search` / `fetch` 双能力接口 + Provider 插件化配置；**一期内置 TinyFish** | 接入 Exa、Tavily、X(Twitter) 采集器及专业垂类工具 |
| **计量与计费** | 底层自动落 `usage_events` 并实时折算 `estimated_credits` | 充值支付、套餐订阅、余额不足自动拦截 |

---

## 2. 系统总体架构（Cloudflare 全栈 + 运行时解耦）

```text
┌──────────────────────────────────────────────────────────────────────────┐
│           Next.js Web Worker (apps/web via @opennextjs/cloudflare)       │
│      Mobile (<768px)  |  Tablet (768-1023px)  |  Desktop (>=1024px)      │
│      Same-origin /api/* proxy → Cloudflare Service Binding (WATCHX_API)  │
└───────────────────────────────────┬──────────────────────────────────────┘
                                    │ Service Binding / Internal Fetch
┌───────────────────────────────────▼──────────────────────────────────────┐
│              Core API & Agent Worker (apps/worker / Hono)                │
│  ┌─────────────┐  ┌──────────────────┐  ┌──────────────────────────────┐ │
│  │ Auth/Tenant │  │ Topic & Timeline │  │ Usage Collector & Rate Card  │ │
│  │  Middleware │  │   Control Plane  │  │ (Tokens+Tools+Runtime→Credit)│ │
│  └──────┬──────┘  └────────┬─────────┘  └──────────────▲───────────────┘ │
│         │                  │                           │                 │
│         │  ┌───────────────▼───────────────────────────┴──────────────┐  │
│         │  │   Per-User Durable Object: UserWorkspace (1 User = 1 DO) │  │
│         │  │   Cloudflare Agents SDK: Lifecycle + PiHarness           │  │
│         │  │   (@earendil-works/pi-durable + @earendil-works/pi-ai)   │  │
│         │  │                                                          │  │
│         │  │   • DO SQLite (pi_*): 对话 Transcript、Checkpoint、任务状态 │  │
│         │  │   • Root Session ("1"): 主 Agent (User Coordinator)       │  │
│         │  │   • Topic Sessions: 各 Topic Agent + Alarm 定时唤醒       │  │
│         │  │   • 空闲自动 Hibernate（休眠期间 0 计算时长费用）          │  │
│         │  └──────────┬──────────────────────────────┬────────────────┘  │
└───────────────────────┼──────────────────────────────┼───────────────────┘
                        │                              │
        ┌───────────────▼───────────────┐   ┌──────────▼───────────────────┐
        │   Tool Router (packages/tools)│   │ OpenAI-Compatible LLM Gateway│
        │  - Web Standard fetch()       │   │  LLM_BASE_URL / API_KEY /    │
        │  - Short TTL idempotent cache │   │  LLM_MODEL (+ optional FAST) │
        │  - Usage metering hooks       │   └──────────────────────────────┘
        │  ├── Capability: search       │
        │  │   └── Provider: tinyfish   │   ┌──────────────────────────────┐
        │  │       (future: exa, tavily)│   │     Cloudflare D1 (SQLite)   │
        │  └── Capability: fetch        │   │ users, auth_sessions, topics,│
        │      └── Provider: tinyfish   │   │ topic_spec_versions,         │
        │          (future: firecrawl..)│   │ topic_states, proposals,     │
        └───────────────────────────────┘   │ agent_runs, updates, signals,│
                                            │ usage_events                 │
                                            └──────────────────────────────┘
```

### 2.1 存储与算力分工策略
- **Cloudflare D1（全局多租户业务真相源）**：
  - 存放所有跨用户与业务展示数据（`users`、`auth_sessions`、`topics`、`topic_spec_versions`、`topic_states`、`topic_proposals`、`agent_runs`、`updates`、`topic_signals`、`usage_events`）。
  - **好处**：前端读取 Topic 列表、时间线或鉴权时直接读 D1，**无需唤醒休眠中的 Durable Object**，极致省算力；同时未来做全站 Credits 汇总与账单对账极其方便。
- **Durable Object `UserWorkspace` + `PiHarness`（每用户独立 Agent 运行时）**：
  - 按 `env.USER_WORKSPACE.getByName(userId)` 路由，天然用户级隔离；
  - `PiHarness` 将 `pi-durable` 的对话 Transcript、工具调用 Checkpoint 和定时唤醒任务存在该 DO 的 SQLite（`pi_*` 表）里；
  - 等待下一次 Topic 定时巡检或等待用户回复期间，DO 自动休眠（Hibernate），零活跃时长计费；到点由 DO Alarm 自动唤醒执行。
- **运行时解耦原则**：
  - `packages/shared`、`packages/tools`、`packages/agent-runtime` 全部坚持 **Web Standard TypeScript**（只用标准 `fetch`、`crypto` 等 API，不绑死 Node 私有模块），既能在 Cloudflare `workerd` 运行，也可随时在 Node.js 本地或容器复跑。

---

## 3. 双层 Agent 架构（核心设计）

### 3.1 职责边界

| 维度 | 主 Agent（User Coordinator） | 子 Agent（Topic Agent） |
| :--- | :--- | :--- |
| **实例位置** | `UserWorkspace` DO 的 Root Session | `UserWorkspace` DO 内的独立 Topic Session + Durable Schedule |
| **触发方式** | 用户主动发消息（连续多轮对话） | DO Alarm 周期触发 / 用户或主 Agent 手动触发 |
| **上下文视野** | 轻量 **Topic Portfolio 索引**（按需查详情） | 当前单一 Topic 的最新 **`TopicSpec`** + **`TopicState`** |
| **外部工具权限** | 轻量 `search` / `fetch`（用于立项前调研）+ 主题治理工具 | 完整采集工具集（`search` / `fetch` / 未来 X 等）+ 记忆与简报写入工具 |
| **核心产出** | 澄清需求、查重建议、结构化变更提案（Proposal） | 增量事实对比、结构化时间线简报（Update）、状态信号（Signal） |

---

### 3.2 主 Agent 对话与治理策略

主 Agent 不是僵硬的表单机器人，而是一个**懂克制、会提前做功课的对话助手**：

1. **先调研再提问（Silent Reconnaissance）**：
   - 用户提出想关注的人/事/领域时，主 Agent 先静默执行：
     - 调用 `find_similar_topics` 检查用户现有 Topic 是否存在重叠；
     - 必要时调用 `web_search` / `web_fetch` 做 1~2 次快速调研，搞清事件背景、活跃度、关键实体或官方信源。
2. **控制追问力度（不啰嗦）**：
   - **需求明确 + 无重叠**：调研核实后直接给出推荐配置与默认值，**0~1 轮确认即可创建**。
   - **范围过宽 或 与已有 Topic 重叠**：结合调研结果，一次最多提出 **1~2 个高价值分叉问题**，并附带推荐选项（如“是否合并进现有 Topic A，还是拆成独立 Topic 每 6 小时跟踪？”）。
3. **提案确认与确定性落地（Proposal & Apply）**：
   - 涉及新建、扩展、合并、重构/拆分 Topic 时，主 Agent 调用 `propose_topic_action` 生成结构化 **`TopicProposal`**（含操作类型、受影响的 Topic、变更前后 Spec Diff、理由说明）。
   - 前端在对话流中渲染可交互的 **Proposal Card**（支持用户点击“确认执行 / 取消”，或直接回复文字继续修改）。
   - 用户确认后，由确定性后端服务执行事务化的 D1 更新与 DO 定时调度变更，避免大模型幻觉直接改坏配置。

#### 主 Agent 工具集
- **全局读取**：`list_topics`、`find_similar_topics`、`get_topic_detail`、`get_recent_updates`
- **调研辅助**：`web_search`、`web_fetch`
- **主题治理**：`propose_topic_action`（`create` | `expand` | `merge` | `split` | `update_schedule` | `archive`）、`apply_confirmed_proposal`、`pause_resume_topic`、`trigger_topic_run`

---

### 3.3 主/子 Agent 契约：`TopicSpec` 与 `TopicState`

主 Agent 与 Topic Agent 之间**不靠模糊自然语言传话**，而是通过强类型、版本化的 `TopicSpec` 协同：

```ts
export interface TopicSpec {
  title: string;                 // 简短主题名
  goal: string;                  // 核心监控目标与用户真正关心的问题
  entities: string[];            // 关键人物、公司、项目、账号
  keywords: string[];            // 核心检索词
  preferredDomains?: string[];   // 优先关注站点（如 arxiv.org, github.com）
  exclusions?: string[];         // 明确排除的噪音方向
  cadenceMinutes: number;        // 周期：30 | 60 | 360 | 720 | 1440 等
  updateCriteria: string;        // 什么程度的进展才值得生成简报
  enabledCapabilities: string[]; // 如 ["search", "fetch"]，未来可扩展 ["x_collector"]
}
```

每个 Topic 同时维护一份持久化增量记忆 `TopicState`：

```ts
export interface TopicState {
  knownSummary: string;          // 当前“已知全部事实”的滚动压缩摘要
  seenUrls: string[];            // 已处理 URL 集合（滚动保留最近 N 条用于硬去重）
  seenFingerprints: string[];    // 内容指纹/外部条目 ID（兼容未来推文 ID 等）
  pageEtags: Record<string, {    // 配合 TinyFetch 条件请求，页面无变化直接跳过
    etag?: string;
    lastModified?: string;
  }>;
  consecutiveEmptyRuns: number;  // 连续空扫次数（用于触发 STALE 信号）
  lastCheckedAt: string | null;
}
```

---

### 3.4 Topic Agent 单次执行流程（DO Alarm 驱动）

```text
DO Alarm 到点唤醒 UserWorkspace（或用户/主 Agent 手动 Trigger）
  1. 读取最新 TopicSpec + TopicState（D1）
  2. 规划本轮查询（结合 cadenceMinutes 计算 recency_minutes 窗口）
  3. 调用 web_search 获取候选链接 → 过滤掉 seenUrls 中已读条目
  4. 对高价值新链接批量调用 web_fetch（最多 10 URL/批，重点监测页携带 ETag）
  5. 对比 TopicState.knownSummary，判断是否产生“实质增量进展”
  6. 分支处理：
     ├─ 无实质增量：仅更新 lastCheckedAt & consecutiveEmptyRuns++，不写 Update
     └─ 有实质增量：
          - 写入结构化 Update（标题、Delta 摘要、关键事实、来源引用列表、重要度）
          - 滚动更新 TopicState（刷新 knownSummary、追加 seenUrls / pageEtags、重置空扫计数）
          - 通过 WebSocket / SSE 通知在线客户端刷新
  7. 异常/状态检查：如连续空扫超阈值或工具持续报错，写入 topic_signals 供主 Agent 后续提醒
  8. 记录本轮 agent_runs 与 usage_events，重新排定下一次 Alarm，DO 进入休眠
```

### 3.5 合并与重构时的状态迁移规则
- **扩展（Expand）**：基于当前 Spec 签发 `version + 1`，保留全部 `TopicState` 和历史 `updates`。
- **合并（Merge A + B → Target）**：
  - 保留目标 Topic，源 Topic 标记 `status = 'merged'`（记录 `merged_into_topic_id`，历史时间线可追溯）；
  - `seenUrls` / `seenFingerprints` / `pageEtags` 取并集，避免合并后把旧新闻重新播报一遍；
  - 执行一次轻量合并总结，将两份 `knownSummary` 融合为新摘要。
- **拆分（Split A → A1 + A2）**：原 Topic 归档或调整范围，新 Topic 继承 `seenUrls` 以防刚拆分就重复推送已有新闻。

---

## 4. 可扩展工具层：`search` 与 `fetch` 抽象及 TinyFish 一期实现

工具层位于 `packages/tools`，采用 **“能力接口（Capability）→ 供应商实现（Provider）→ 统一路由器（ToolRouter）”** 三层解耦设计，全程基于 Web Standard `fetch()`，天然兼容 Cloudflare Workers 与 Node.js。

### 4.1 抽象接口设计

#### Capability 1: `SearchProvider`
```ts
export interface SearchRequest {
  query: string;
  purpose?: string;                         // 检索意图（供 TinyFish / 语义搜索引擎优化排序）
  domainType?: "web" | "news" | "research_paper";
  recencyMinutes?: number;                  // 相对新鲜度窗口（适合周期性盯盘）
  afterDate?: string;                       // YYYY-MM-DD
  beforeDate?: string;                      // YYYY-MM-DD
  includeDomains?: string[];
  excludeDomains?: string[];
  language?: string;
  location?: string;
  maxResults?: number;
  page?: number;
}

export interface SearchResultItem {
  position: number;
  title: string;
  url: string;
  snippet: string;
  siteName?: string;
  publishedDate?: string;
  publisher?: string;
  metadata?: Record<string, unknown>;
}

export interface SearchResponse {
  provider: string;
  query: string;
  results: SearchResultItem[];
  totalResults?: number;
  usageUnits: number;                       // 标准化工具计量单位
  durationMs: number;
}

export interface SearchProvider {
  readonly name: string;                    // "tinyfish" | "exa" | "tavily" | ...
  search(req: SearchRequest, signal?: AbortSignal): Promise<SearchResponse>;
}
```

#### Capability 2: `FetchProvider`
```ts
export interface FetchRequest {
  urls: string[];                           // 支持批量抓取（单次最多 10 URL）
  format?: "markdown" | "html" | "json";    // 默认 markdown
  purpose?: string;
  ttlSeconds?: number;                      // 0 表示强制实时抓取；>0 允许命中缓存
  includeSelectors?: string[];
  excludeSelectors?: string[];
  conditional?: {                           // 单 URL 条件请求（检测页面是否更新）
    ifNoneMatch?: string;
    ifModifiedSince?: string;
  };
}

export interface FetchedPage {
  url: string;
  finalUrl: string;
  title?: string;
  text: string | null;                      // notModified=true 时为 null
  format: "markdown" | "html" | "json";
  language?: string;
  author?: string;
  publishedDate?: string;
  notModified?: boolean;
  etag?: string;
  lastModified?: string;
}

export interface FetchErrorItem {
  url: string;
  code: string;
  message: string;
  status?: number;
}

export interface FetchResponse {
  provider: string;
  results: FetchedPage[];
  errors: FetchErrorItem[];
  usageUnits: number;                       // 按成功抓取的 URL 数计量
  durationMs: number;
}

export interface FetchProvider {
  readonly name: string;                    // "tinyfish" | "firecrawl" | "jina" | ...
  fetch(req: FetchRequest, signal?: AbortSignal): Promise<FetchResponse>;
}
```

### 4.2 Provider 配置与一期 TinyFish 适配

通过环境变量（Wrangler Secrets / Vars）即可无代码改动切换 Provider：
```env
SEARCH_PROVIDER=tinyfish        # 未来可切 exa / tavily
FETCH_PROVIDER=tinyfish         # 未来可切 firecrawl / jina
TINYFISH_API_KEY=...
```

**Phase 1 TinyFish 实现映射：**
- **`TinyFishSearchProvider`**：`GET https://api.search.tinyfish.ai`（`X-API-Key` Header），映射 `query`、`purpose`、`domain_type`、`recency_minutes`、`after_date`/`before_date`、`include_domains`/`exclude_domains`、`location`、`language`、`page`。
- **`TinyFishFetchProvider`**：`POST https://api.fetch.tinyfish.ai`（`X-API-Key` Header），自动分片支持每批最多 10 个 `urls`，默认 `format: "markdown"`，支持 `purpose`、`ttl` 与单 URL 条件请求（`include_etag_and_last_modified` + `if_none_match`），优雅处理部分 URL 失败与 `429` 限流。

### 4.3 `ToolRouter` 中间件职责
1. **短 TTL 幂等缓存**：对相同参数结果短缓存（支持内存 / Cloudflare KV 扩展），既防 `pi-durable` 崩溃重放导致外部 API 重复计费，也为未来“多用户热点共享抓取缓存”铺路。
2. **统一计量埋点**：每次调用结束自动上报 `{ capability, provider, units, durationMs, success }` 到 Usage Collector。
3. **热插拔扩展**：未来接入 X 采集器、垂类搜索，仅需新增 Capability/Provider 并注册进 `ToolRouter` 与 `pi-durable` Extension。

---

## 5. 模型接入与 Credits 计量底层

### 5.1 统一 OpenAI 兼容模型配置
通过 `@earendil-works/pi-ai` 注册自定义 `openai-completions` Provider，由服务端统一管理，前端不暴露模型选择器：

```env
LLM_BASE_URL=https://your-openai-compatible-endpoint/v1
LLM_API_KEY=...
LLM_MODEL=your-best-value-model
# 可选：后续内部按任务复杂度区分主模型与轻量模型
LLM_FAST_MODEL=
```

### 5.2 用量记录与 Credits 转换（MVP 只记账、不阻断）
在 `pi-durable` Hook 与 `ToolRouter` 外层统一写入 D1 的 `usage_events`：
- **模型消耗**：`input_tokens`、`cached_tokens`、`output_tokens`
- **工具消耗**：`tool_name`、`provider`、`tool_units`
- **运行资源**：`duration_ms`（单次 Agent Run 耗时）

通过 `packages/shared` 中的纯函数 `calculateCredits(event, rateCard)` 实时计算 `estimated_credits` 并入库，便于 MVP 运行期观测真实单用户/单 Topic 成本。

---

## 6. Cloudflare D1 核心数据模型（Drizzle ORM）

| 表名 | 核心字段 | 用途 |
| :--- | :--- | :--- |
| `users` | `id`, `email`, `password_hash`, `display_name`, `created_at` | 多租户用户账号 |
| `auth_sessions` | `id`, `user_id`, `token_hash`, `expires_at`, `created_at` | Web 会话认证（HttpOnly Cookie） |
| `topics` | `id`, `user_id`, `title`, `summary`, `status` (`active`/`paused`/`archived`/`merged`), `merged_into_topic_id`, `current_spec_version`, `cadence_minutes`, `next_run_at`, `last_run_at`, `pi_session_id`, `created_at`, `updated_at` | 主题主表与轻量 Portfolio 索引 |
| `topic_spec_versions` | `id`, `topic_id`, `version`, `spec_json`, `change_reason`, `created_at` | 版本化监控规格书（主/子契约） |
| `topic_states` | `topic_id` (PK), `known_summary`, `seen_urls_json`, `seen_fingerprints_json`, `page_etags_json`, `consecutive_empty_runs`, `last_checked_at`, `updated_at` | Topic Agent 增量记忆与去重状态 |
| `topic_proposals` | `id`, `user_id`, `action_type`, `payload_json`, `diff_summary`, `status` (`pending`/`confirmed`/`rejected`/`expired`), `created_at`, `resolved_at` | 主 Agent 生成的待确认治理提案 |
| `agent_runs` | `id`, `user_id`, `topic_id`, `agent_type` (`master`/`topic`), `status`, `started_at`, `finished_at`, `duration_ms`, `has_new_update`, `error_message` | 执行历史与运行时长记录 |
| `updates` | `id`, `user_id`, `topic_id`, `run_id`, `title`, `summary_md`, `importance` (`low`/`medium`/`high`), `sources_json`, `is_read`, `created_at` | 面向用户的时间线简报 |
| `topic_signals` | `id`, `user_id`, `topic_id`, `signal_type`, `payload_json`, `status` (`open`/`acknowledged`), `created_at` | 子 Agent 向主 Agent 上报的异步状态信号 |
| `usage_events` | `id`, `user_id`, `topic_id`, `run_id`, `category` (`llm`/`tool`/`runtime`), `provider`, `model_or_tool`, `input_tokens`, `cached_tokens`, `output_tokens`, `tool_units`, `duration_ms`, `estimated_credits`, `created_at` | 不可变计量账本（未来 Billing 直接复用） |

---

## 7. Next.js 前端与三尺寸响应式布局

使用 **Next.js (App Router) + TypeScript + Tailwind CSS + `@opennextjs/cloudflare`**：

- **桌面端（Desktop `>= 1024px` — 三栏工作台）**：
  - **左栏**：全部 Topics 列表（含未读数、周期、状态标签）+ “主助手对话”入口 + 全部更新聚合流；
  - **中栏**：主 Agent 连续对话区（流式输出 + 内嵌可点击的 **Proposal 确认卡片**）或选中 Topic 的增量进展时间线；
  - **右栏**：选中 Topic 的当前 `TopicSpec` 规格、立即运行按钮、最近执行记录与来源引用溯源。
- **平板端（Tablet `768px – 1023px` — 双栏 Master-Detail）**：
  - 左侧列表 + 右侧主视图（对话/时间线），Topic Spec 与执行详情通过抽屉展开。
- **手机端（Mobile `< 768px` — 单栏 + 底部导航）**：
  - 底部三 Tab：`对话（主 Agent）` / `关注主题（Topics）` / `最新动态（Feed）`，点进具体 Topic 查看时间线与详情。

---

## 8. Monorepo 目录规划与 MVP 实施里程碑

```text
watchx/
├── docs/
│   └── architecture.md          # 本文档
├── packages/
│   ├── shared/                  # Zod Schemas (TopicSpec, Proposal, API DTOs, RateCard)
│   ├── tools/                   # SearchProvider / FetchProvider 抽象 + TinyFish + ToolRouter
│   └── agent-runtime/           # pi-durable / pi-ai 封装、OpenAI-compat Provider、Extensions
├── apps/
│   ├── worker/                  # Cloudflare Worker (Hono API + Auth + D1 Drizzle + UserWorkspace DO)
│   └── web/                     # Next.js App Router (@opennextjs/cloudflare) 三尺寸响应式 Web
├── package.json
└── pnpm-workspace.yaml
```

### 实施里程碑
1. **M1 — 工程骨架与多租户 D1 底座**：初始化 pnpm Monorepo、`packages/shared`（核心 Schema 与 Credits RateCard）、`apps/worker`（Hono + Drizzle D1 Schema & Migrations + PBKDF2 密码哈希与 Cookie Session 多租户鉴权 + `UserWorkspace` DO 骨架）、`apps/web`（Next.js + OpenNext 配置 + 同源 `/api/*` 代理 + 登录与三尺寸工作台壳）。
2. **M2 — `search` / `fetch` 抽象层与 TinyFish Provider**：实现双能力接口、Provider Factory、`TinyFishSearchProvider`、`TinyFishFetchProvider`、`ToolRouter`（TTL 缓存 + 计量）及单元测试。
3. **M3 — `PiHarness` 双层 Agent 运行时**：接入自定义 OpenAI 兼容模型、实现主 Agent（连续对话 + 静默调研 + 查重 + 提案确认）与 Topic Agent（DO Alarm 定时追踪 + 去重 + 简报生成）全链路及 `usage_events` 自动落库。
4. **M4 — Next.js 三尺寸响应式 Web 完整交互**：接入流式对话 UI、内嵌 Proposal 确认卡片、Topic 时间线与 Spec 详情、手动触发与实时更新。
5. **M5 — 端到端联调与 Cloudflare 部署验证**：验证多用户隔离、连续对话创建/合并 Topic、Topic Agent 定时追踪与休眠唤醒恢复、用量账本准确性，以及 `wrangler dev` / 部署脚本就绪。
