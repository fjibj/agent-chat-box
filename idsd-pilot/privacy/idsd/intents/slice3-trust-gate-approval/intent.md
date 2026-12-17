# 意图：切片 3 —— 信任门槛与跨团队审批联动

## 目标

把隐私网关从「消息出口」接到「跨团队领任务的入口」：`PRIVACY_MODE=enforce` 时，团队来领群任务（`POST /api/tasks/:tid/group-claim`），如果任务要求的能力在群契约 `privacy.capability_levels` 里有条目，就按"任务数据级别 vs 该能力的 `max_level`"和"领取团队信誉 vs 该能力的 `min_trust`"做一次准入判定——级别超了直接拒；级别没超但信誉不够就强制走人工审批（哪怕契约是自动授权也不自动放行）；都满足就照旧。每条判定进 `privacy_audit`。

## 约束

- **只在 enforce 生效**：模式仍按每次请求读 `process.env.PRIVACY_MODE`。`observe`（默认/非法值）与 `off` 下领取行为与现状完全一致：不拦、不改响应、不写审计。
- **只在被门槛覆盖时介入**：仅当 `privacy.capability_levels` 非空 **且** 任务的 `required_capabilities` 至少命中其中一条 `name` 时才判定。没有 `capability_levels` 的老群、没有 `required_capabilities` 的任务、所需能力不在 `capability_levels` 里 → 一律走现状逻辑，不写审计。
- **任务级别**：取任务文本 `title + '\n' + description`（description 缺省为空串）做与消息同一套 `classifyText`，再与 `policy.default_level` 取高：`level = maxLevel(policy.default_level, classification.level)`。`entity_counts` 用该分类结果。
- **有效条目（就高不就低）**：把 `required_capabilities` 命中的 `capability_levels` 条目合并成一条门槛——`max_level` 取其中最低的，`min_trust` 取其中最高的。
- **判定顺序**：
  1. `LEVEL_ORDER[level] > LEVEL_ORDER[有效 max_level]` → **deny**。
  2. 否则，领取团队在本群的信誉够不上 `min_trust`（沿用现有尺子：`checkThreshold(teamId, groupId, min_trust)`，即整数累计信誉分 `>= min_trust`）→ **require_approval**。
  3. 否则 → **allow**。
- **deny**：HTTP 403，body `{ error: 'Task blocked by privacy policy', code: 'PRIVACY_DENIED', audit_id }`；任务保持 `pending`、`authorization_status='none'`，**不**创建 `authorization_requests` 记录，不广播授权事件；error 里不得出现任务原文。
- **require_approval**：照常创建 `authorization_requests`（HTTP 200，`{ success: true, authorization_request_id, status: 'pending_authorization', expires_at }`），但**即使群契约 `authorization='auto'` 且 `trust_threshold` 达标也不得自动批准**；响应多带一个 `privacy` 字段（见下）。之后走现有 `POST /api/authorizations/:id/approve` 人工批准，行为不变（批准后任务 `claimed`）。
- **allow**：走现状授权流程（契约 auto 且 `trust_threshold` 达标 → 自动批准并 `status: 'claimed'`、`auto_approved: true`；否则创建待审批请求），响应同样多带 `privacy` 字段（`reason` 为通过原因）。
- **响应里的 `privacy`**（仅当门槛命中时出现，allow 与 require_approval 都有）：`{ decision: 'allow' | 'require_approval', level, reason, audit_id }`；非门槛命中的领取响应维持现状（不出现 `privacy` 字段）。
- **reason 词表**：`allow` → `'trust_meets_min_trust'`；`require_approval` → `'trust_below_min_trust'`；`deny` → `'capability_level_exceeded'`。
- **审计记录**（三种判定各一条，沿用 `privacy_audit` 表）：`channel='task'`、`group_id`、`task_id`、`actor_id` = 领取请求里的 `agent_id`、`actor_team_id` = 领取的 `team_id`、`level`、`decision`、`reason`、`entity_counts` = 任务文本分类计数、`payload_hash` = `sha256(title + '\n' + description)`（小写 64 位 hex）、`policy_id` = groupId。不写任务原文、不写占位符映射。
- **保留既有前置校验顺序**：任务存在 / 是群任务且 `pending` / 领取团队是群成员 / 不是自己的任务 / agent 能力满足 `required_capabilities` —— 这些照旧先报错；隐私门槛在它们之后、在创建授权请求之前判定。
- **复用而不新造**：信任判定用 `modules/reputation.ts` 的 `checkThreshold`，级别比较用 shared 的 `LEVEL_ORDER`；不新增表、不新增 npm 依赖、不改 Agent 内核。
- **不做**：联邦/域级级别匹配、daemon vault、UI。

## 失败条件

- `observe` / `off` / 未设 `PRIVACY_MODE` 时，跨团队领取的任何行为或响应发生变化，或出现 `channel='task'` 的审计记录。
- enforce 下任务级别超出能力 `max_level` 却仍创建了授权请求或让任务进入 `pending_authorization` / `claimed`。
- enforce 下信誉低于 `min_trust` 却被自动批准（`auto_approved: true` / 任务 `claimed`）。
- 命中门槛的判定没有审计记录，或审计里出现任务原文。
- deny 的 403 响应或审计里泄露任务原文。
- 门槛命中的响应里没有 `privacy`（或字段名/取值与上面不一致）；门槛未命中的响应里多出了 `privacy` 字段。
- 既有的 44 个场景 + 现有 `npm test` / `typecheck` 出现回归。
