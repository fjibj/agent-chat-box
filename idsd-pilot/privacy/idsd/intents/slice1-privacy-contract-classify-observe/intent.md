# 意图：切片 1 —— 隐私契约、数据分级与观测审计

## 目标

搭起隐私网关的最小可运行闭环：每个群可以有自己的一份 `privacy` 策略（分级默认值、出站规则、审计与模型档位）；任何文本都能被判出 L1/L2/L3 与命中的实体类型；消息发出时自动分级，把级别随消息带走，并写一条不含原文的审计记录。本切片只做 **observe（观测）**：分级、记录、不拦截。

## 约束

- **群契约里的 `privacy` 段**（落在 `groups.contract_yaml` 的同一个对象里，不加表不加列）：
  - `version: 1`（必填且必须为 1）
  - `default_level: 'L1'|'L2'|'L3'`（默认 `L1`）——消息未标注时按它
  - `max_inbound_level: 'L1'|'L2'|'L3'`（默认 `L1`）——本群能接收的外部数据最高级别（本切片只记录，不拦）
  - `outbound: { auto_redact: boolean (默认 false), entities: EntityType[] (默认 []), mode: 'placeholder'|'hash'|'drop' (默认 'placeholder') }`
  - `logging: { store_content: boolean (默认 true), store_metadata: boolean (默认 true), retention_days: number (默认 30) }`
  - `model_tier: 'normal'|'confidential'|'local'`（默认 `normal`）
  - `require_attestation: boolean`（默认 false）
  - `capability_levels: Array<{ name: string; max_level: DataLevel; min_trust: number }>`（默认 `[]`）
  - 读：`GET /api/groups/:id/privacy` → 200 `{ privacy: <填满默认值的策略> }`；群不存在 404 `{ error: 'Group not found' }`。
  - 写：`PUT /api/groups/:id/privacy`，body `{ privacy: {...} }` → 200 `{ success: true, privacy: <合并默认值后的策略> }`；与已存策略/默认值合并（允许只传部分字段）；原契约其它字段（`shared_capabilities` / `authorization` / `trust_threshold` / …）必须原样保留；群不存在 404；缺 `privacy` 对象 400 `{ error: 'privacy object is required' }`。
  - 校验（违反 → 400 `{ error: <英文说明> }`，策略不变）：`version` 必须为 1；级别字段必须是 `L1|L2|L3`；`outbound.mode` 必须是 `placeholder|hash|drop`；`outbound.entities` 每项必须是合法实体类型；`capability_levels[].name` 必须存在于该群契约的 `shared_capabilities`；`capability_levels[].min_trust` 与 `logging.retention_days` 必须是数值，`min_trust` 在 0–1 之间。
  - 兼容：契约里没有 `privacy` 段的旧群，读出来是默认值，原 `GET /api/groups/:id/contract` 不受影响（加了 privacy 后 contract 里能看到它）。

- **数据分级（`packages/shared/src/privacy.ts`，经 `index.ts` 导出）**：
  - `DataLevel = 'L1'|'L2'|'L3'`，`LEVEL_ORDER`，`maxLevel(a,b)` 取高；`EntityType = 'PERSON'|'PHONE'|'ID_CARD'|'BANK_CARD'|'EMAIL'|'ADDRESS'|'API_KEY'|'INTERNAL_URL'`。
  - 检测出的级别：命中 `ID_CARD` / `BANK_CARD` / `API_KEY` → L3；命中 `PHONE` / `EMAIL` / `PERSON` / `ADDRESS` / `INTERNAL_URL` → L2；无命中 L1。
  - v1 用正则可稳定识别的 5 类：`PHONE`（中国大陆手机号 `1[3-9]` 开头 11 位）、`EMAIL`、`ID_CARD`（18 位居民身份证：17 位数字 + 数字或 X）、`BANK_CARD`（16–19 位数字）、`API_KEY`（`sk_` 前缀 + ≥16 位字母数字）。
  - **一次扫描每个字符只属于一个命中**：同一段文本里已被前一个实体覆盖的区间不再被其它类型命中（否则 18 位身份证里的片段会被当成手机号）。长实体优先（`ID_CARD` 先于 `BANK_CARD`）。
  - `PERSON` / `ADDRESS` / `INTERNAL_URL` 只作为类型存在，v1 不自动检测（留给发送方申报 / 后续 NER）。
  - `POST /api/privacy/classify`，body `{ text: string, entities?: EntityType[] }`（`entities` 省略 = 全部正则类型）→ 200 `{ level: DataLevel, taint: EntityType[]（去重）, entity_counts: Record<EntityType, number> }`。缺 `text` 或非字符串 → 400。响应**不得回显命中的原文片段**。
  - 文本里若有其它敏感内容不受影响：分级只看上面列的实体。

- **消息发出走网关（observe）**：
  - 新增 `POST /api/channels/:id/messages`，body `{ content: string, sender_id?: string, sender_kind?: 'human'|'agent'|'system', sender_name?: string, mentions?: string[] }` → 201 `{ message }`；缺 `content` → 400；频道不存在 → 404 `{ error: 'Channel not found' }`。与 WS `message.send` 共用同一套网关逻辑。
  - 消息发送时：用内容自动分类得 `level` 与 `taint`；`level = maxLevel(契约 default_level, 检测级别)`；消息对象带 `privacy: { level, taint, redacted: false, policyId }`，并随消息持久化（`GET /api/channels/:id/messages` 读回时也带 `privacy` 标签；迁移前的老消息没有标签、读回不带 `privacy` 字段）。
  - `policyId` = 该群群 id（群频道）或 `'default'`（非群频道）。群频道由 `getGroupChannelId(groupId)` 的前缀规则识别（`group-channel-<groupId>`）。
  - 写一条 `privacy_audit`：`channel='chat'`、`level`、`decision='allow'`、`reason='observe'`、`entity_counts`（JSON）、`payload_hash = sha256(原文) 的十六进制小写`、`policy_id`、`group_id`（群频道才有）、`actor_id`（sender_id，缺省 `'anonymous'`）。
  - **observe 模式下永不拦截、永不脱敏、不改写内容**；`PRIVACY_MODE=off` 时网关完全旁路（不写标签、不写审计）。

- **审计查询**：`GET /api/privacy/audit`，可选查询参数 `group_id`、`channel`、`decision`、`from`、`to`（秒级时间戳）、`limit`（默认 50）；返回 200 `{ records: [...] }`，按 `ts` 倒序；每条记录 `{ id, ts, group_id, domain_id, task_id, channel, actor_id, actor_team_id, receiver_team_id, level, decision, reason, entity_counts（对象）, payload_hash, policy_id, attestation_id }`。审计里**绝不出现原文**。

- **schema v13**：`privacy_audit` 表 + `messages.privacy_json` 列；`schema.sql` 同步升到 13，`db/index.ts` 加 `if (version <= 12)` 幂等迁移块（仿 v8→v9 的「先查列是否存在再加」写法）。
- 路由注册进 `packages/server/src/index.ts` 与 `test-helpers.ts` 的 `buildApp`；新增服务端单元测试自证。

- **不做**：不做拦截/脱敏（enforce 属切片 2）、不做审批、不做联邦/域级匹配、不改 daemon、不改 web UI、不新增 npm 依赖。

## 失败条件

- 存了 `privacy` 后把群契约里的其它字段（`shared_capabilities`、`authorization`、`trust_threshold`、`visibility`…）弄丢或改写。
- 非法 `privacy` 字段被接受并落库；或返回 500 而不是 400。
- 分类把一段文本里的同一批字符判给两个类型（身份证里再冒出 PHONE）。
- `/api/privacy/classify` 或审计记录中出现命中的原文片段。
- 发一条带身份证号的消息后被拦截、被改写，或消息上没有 `privacy` 标签。
- 现有 455 条测试、typecheck、lint 有任何一条回退。
- 新增 npm 依赖。
