# 项目画像：Agent Chat Box — 隐私计算（Privacy Gateway）

## 产品定位

Agent Chat Box 是一个跨机器多 Agent 任务调度与协作平台，管理运行在不同机器上的多种 AI 编程 Agent（Claude Code、Codex、OpenClaw、Hermes）。当前基线 **v0.3.0 / schema v12**，四层结构已完成 Team / Group / Domain，World 未开工。

本次要加的能力是 **Privacy Gateway**：给跨信任域流转的消息与任务补上「数据分级 + 契约驱动的脱敏/拦截 + 审计」，回答现有授权体系没有回答的问题——**「这个任务的数据能不能给这个人」**。

设计依据：《agent-chat-box 隐私计算改造设计方案 v0.1（2026-12-17）》（`D:/claudecode/MyAICodes/my-git/agent-chat-box隐私计算改造设计方案_v0.1_20261217.md`）。该文档的附录 B 列了 10 条"待与现网核对的假设"，本文件第二节给出核对结果——**以本文件为准**，设计与现网不一致处以现网为锚。

## 当前阶段

- v0.1.0 核心调度 / v0.2.0 群层 + 联邦 / v0.3.0 域层（IDSD 5 切片，40/40 holdout + 26 项人工验收）均已完成。
- 测试基线：根 76 + server 325 + web 54 = **455 用例**；`npm run typecheck` / `npm run lint`（0 errors）/ `npm run quality:gates` 全绿。
- 隐私能力：**尚未开工**（本试点）。

## 设计文档附录 B 核对结果（以现网代码为准）

| # | 文档假设 | 现网事实 | 对设计的影响 |
|---|---|---|---|
| 1 | slock envelope 消息结构 | 平台内消息用 `WSMessage { v, id?, type, ts, data }`（`packages/shared/src/types.ts`）；联邦用 `FederationMessage { v, id, type, ts, from, to?, data }`。没有名为 slock envelope 的独立结构 | 隐私标签挂在 `Message` 对象上（新增可选 `privacy` 字段），不加新的信封类型 |
| 2 | 群契约 YAML 字段与解析器 | `groups.contract_yaml` 存 `yaml.dump()` 后的纯对象；默认契约见 `api/groups.ts` 的 `DEFAULT_CONTRACT_YAML`：`shared_capabilities[]`、`resource_quota{}`、`authorization: auto\|manual`、`trust_threshold: 0..1`、`visibility{task_input,task_output,internal_log}`。读写口：`GET/PATCH /api/groups/:id/contract`（PATCH 只校验 authorization / trust_threshold） | `privacy` 作为契约对象里的一个新键，落在同一份 YAML 里，**不加列**；新增独立的 `GET/PUT /api/groups/:id/privacy` 专用口做校验与默认值填充 |
| 3 | `MsgRouter` 模块 / 拦截点 | **没有独立 MsgRouter**。WS 消息入口是 `ws/handler.ts` 的 `handleMessageSend`（→ `saveMessage` → `broadcastToChannel`）；REST 只有 `GET /api/channels/:id/messages`，**没有发消息的 REST 口** | 网关挂在 `handleMessageSend`；为可测性与 UI 便利新增 `POST /api/channels/:id/messages`，与 WS 共用同一网关 |
| 4 | `AuthorizationGate` API | 没有 `modules/auth-gate.ts`。授权在 `api/authorizations.ts`：`GET /api/authorizations/pending`、`POST /api/authorizations/:id/approve`、`/reject`；表 `authorization_requests(id, group_task_id, requesting_team_id, requesting_agent_id, status, created_at, expires_at, resolved_at)`，**强绑定 group_tasks**；`group-tasks.ts` 的 group-claim 按契约 `authorization`（auto/manual）+ `trust_threshold` 决定自动批准还是等审批 | 跨级审批若要复用这张表需加列（后续切片再定）；v1 不硬塞进 `authorization_requests` |
| 5 | 联邦标签匹配位置 | `packages/server/src/federation/hub.ts` / `runner.ts` / `protocol.ts`；域发现与能力在 `api/domain-capabilities.ts`、`api/domain-collab.ts` | 联邦/域级级别匹配推迟到后续切片 |
| 6 | schema v12 表结构 | `packages/server/src/db/schema.sql`（v12，272 行）+ `db/index.ts` 的 `migrate(db)` 逐版本 `if (version <= N)` 块；新表要同时进 schema.sql 与 migrate 块 | 隐私审计表走 **schema v13**：schema.sql + migrate 的 `if (version <= 12)` 块（幂等，仿 v8→v9 加列检查） |
| 7 | `Reputation` 查询与 trust 语义 | `modules/reputation.ts`：`getReputationScore(teamId, groupId)` 返回**整数累计分**（task_completed +1、task_failed -1、review_approved +1、review_rejected -2）；`checkThreshold(teamId, groupId, threshold)` 做 `score >= threshold`；现有 `trust_threshold` 校验 0..1 | 文档里"信誉 0.55 / 0.92"的 0~1 概率不成立。`min_trust` 沿用同一把尺子：**0..1 的数值门槛，与整数分直接比较**（0.5→score≥0.5，即 ≥1 分通过），与现有 `trust_threshold` 完全同构 |
| 8 | Daemon driver 接口 | `packages/daemon/src/agent-driver/{base,claude-code,codex,hermes,openclaw}.ts`；daemon 入口 `daemon/src/index.ts`，连接 `connection.ts` | daemon 本地脱敏 + vault 属后续切片 |
| 9 | 前端结构 | `packages/web/src/pages/GroupsPage.tsx`（群/契约）、`AuthorizationsPage.tsx`、`components/MessageBubble.tsx`、`hooks/useWebSocket.ts`；8 个路由页面 | 消息级别徽标、契约隐私面板、审计页属后续切片 |
| 10 | Vitest / Playwright 组织 | server 测试与实现同目录 `packages/server/src/**/*.test.ts`；web 测试在 `packages/web/src/**/*.test.tsx`；根 `vitest.config.ts` + `packages/web/vitest.config.ts`；holdout 评估器用根 `tsx` 跑 `app.inject` | 切片 0 直接复用域层评估器（同深度目录，相对路径不用改） |

### 其它对齐要点

- **群 ↔ 频道的映射是确定性的**：`getGroupChannelId(groupId)` = `` `group-channel-${groupId}` ``（`api/channels.ts`）。消息进来只有 `channelId`，判群靠这个前缀。
- **无 `privacy` 的群契约 = 老行为**：GET 隐私策略要返回默认值而不是 404/报错。
- **`POST` 创建惯例返回 201**（群、域、任务都是）；get/list 200；校验失败 400 `{ error: string }`；不存在 404 `{ error: string }`。
- **错误文案**：仓库风格为英文 sentence，如 `'Group not found'`、`'name is required'`。
- **HTTP 测试方式**：holdout 评估器用 `app.inject`，每场景全新 sql.js 数据库（不需要起端口）。

## 技术栈

- 服务器：Fastify 5 + ws 8 + sql.js 1.11（WASM SQLite，无原生依赖）
- Daemon：Node.js 20+ + ws + Agent 适配器
- 前端：React 19 + Vite 6 + Tailwind CSS 3.4 + React Router
- 类型：TypeScript strict + ESM；注释一律英文
- 包管理：npm monorepo（根 + packages/web + packages/server 各自 lockfile）
- 测试：Vitest 3；holdout 用 `tsx idsd-pilot/privacy/holdout/evaluate.ts <tag>`

## 架构决策（隐私层必须继承）

| 决策 | 内容 | 出处 |
|---|---|---|
| 模块化单体 | 新能力作为 `packages/server/src/modules/privacy/` 模块 + 路由文件 `api/privacy.ts`（或按切片拆分），不引微服务 | 群层/域层架构 |
| 统一信封 | `WSMessage { v, id?, type, ts, data }`，不新增信封类型 | `packages/shared/src/types.ts` |
| 契约驱动 | 所有隐私开关来自群契约 `privacy` 段 + 全局 `PRIVACY_MODE`，不硬编码 | 设计文档 §4.1 |
| 向后兼容 | 无 `privacy` 段的旧群契约按默认策略处理，行为不变 | 设计文档 §7 |
| sql.js | 不引入 PostgreSQL / Redis；`getDatabase()` 写 SQL，`step()` 后 `stmt.free()` | 全仓约定 |
| 错误页/错误体 | REST 错误 `{ error: string }` + 合适状态码；校验失败 400 | 全仓约定 |
| 无新依赖 | 不新增 npm 包（正则分类 + crypto 内置即可） | 域层约束 |
| 审计不存原文 | `privacy_audit` 只存元数据与 `sha256` 哈希，不存还原映射 | 设计文档 §5.5 |

## 必须遵守的规则

- TypeScript strict + ESM；禁止 CommonJS `require`。
- 所有代码注释英文，与现有代码库一致。
- 新增 HTTP 路由必须挂到 `registerXRoutes` 并在 `packages/server/src/index.ts` 注册；测试辅助 `test-helpers.ts` 的 `buildApp` 也要同步注册（否则其它测试看不到）。
- 保持现有 455 用例、`npm run typecheck`、`npm run lint` 全绿；不引入新依赖。
- IDSD 红线：holdout 场景对构建代理不可见（禁止读取 `idsd-pilot/privacy/holdout/`）；Intent 不写实现细节；Expectations 用用户语言。

## 隐私层可复用模块

服务端（`packages/server/src/`）：
- `api/groups.ts` — 群契约读写（`contract_yaml`、`GET/PATCH /api/groups/:id/contract`、`DEFAULT_CONTRACT_YAML`）
- `api/channels.ts` — `getGroupChannelId(groupId)`、`getChannelMembers`、`ensureDefaultChannel`
- `api/messages.ts` — `saveMessage`、`getRecentMessages`
- `ws/handler.ts` — `handleMessageSend`、`broadcastToChannel`、`broadcastToGroup`、`broadcastToTeam`
- `modules/reputation.ts` — `getReputationScore`、`checkThreshold`
- `api/authorizations.ts` — 审批流（pending/approve/reject）
- `api/group-tasks.ts` — 群任务发布、跨团队 claim、契约授权模式判定
- `db/index.ts` + `db/schema.sql` — 迁移机制（最新 v12）
- `packages/server/src/test-helpers.ts` — `buildApp()` 测试辅助

前端（`packages/web/src/`）：
- `components/MessageBubble.tsx`、`pages/GroupsPage.tsx`、`pages/AuthorizationsPage.tsx`、`hooks/useWebSocket.ts`

## 切片规划（草案）

| 切片 | 内容 | 预估 |
|---|---|---|
| 0 | holdout 评估自动化（复用域层 evaluate.ts） | 已完成 |
| 1 | 隐私契约 + 分级分类 + 观测审计（schema v13，observe） | 本切片 |
| 2 | enforce：拦截/脱敏/审批联动 | — |
| 3 | 信任门控 + 联邦/域级级别匹配 | — |
| 4 | Daemon 本地脱敏 + vault | — |
| 5 | 前端：消息级别徽标、契约隐私面板、审计页 | — |

## 开放问题（需要产品所有者决定）

1. **NER 是否上模型**：设计说"正则 + 可选 NER（PERSON/PHONE/ID_CARD/BANK_CARD）"。v1 只做正则可稳定识别的实体（PHONE / EMAIL / ID_CARD / BANK_CARD / API_KEY）；PERSON / ADDRESS 走发送方申报，不做自动检测——要不要上 NER 留待后续。
2. **跨级审批的数据模型**：`authorization_requests` 强绑 `group_tasks`，隐私审批是另一类资源；切片 2 再定是加列复用还是单独表。
3. **域级隐私**：设计只在群层，域层是否需要自己的 `privacy` 段——暂不做。
