# 期望：切片 3 —— 信任门槛与跨团队审批联动

## 成功场景

| 场景 | 期望行为 |
|---|---|
| 信誉够的团队领取被门槛覆盖的任务 | 群契约 `authorization=auto`、`trust_threshold=0`；`capability_levels` 有 `{name:'code', max_level:'L3', min_trust:0.5}`；B 队先完成一个热身任务拿到信誉分 1，再领一个只含普通文本、要求 `code` 的任务 → 200 自动批准（`status='claimed'`、`auto_approved=true`），响应带 `privacy={decision:'allow', level:'L1', reason:'trust_meets_min_trust', audit_id}`，审计一条 allow |
| 信誉不够但级别没超 → 强制人工审批 | 同上契约与门槛，B 队信誉 0 → 200 `status='pending_authorization'`、`privacy.decision='require_approval'`、`reason='trust_below_min_trust'`（契约是 auto 也不自动批准）；审计一条 require_approval，按 `decision=require_approval` 查得到、按 `decision=allow` 查不到；再调 `POST /api/authorizations/:id/approve` 批准 → 任务变成 `claimed` |
| 级别正好在能力上限内 | 契约保持默认（人工授权），`capability_levels=[{name:'code', max_level:'L3', min_trust:0}]`，任务描述带身份证号（L3） → 200 `status='pending_authorization'`，`privacy.decision='allow'`、`level='L3'`、`reason='trust_meets_min_trust'`；响应里找不到身份证号原文；审计 `level='L3'`、`entity_counts={"ID_CARD":1}` |

## 失败场景

| 场景 | 期望行为 |
|---|---|
| 任务级别超过能力的 `max_level` | `capability_levels=[{name:'code', max_level:'L1', min_trust:0}]`（契约 auto、`trust_threshold=0`），任务描述带手机号（L2） → 403 `{error:'Task blocked by privacy policy', code:'PRIVACY_DENIED', audit_id}`，响应不带手机号原文；任务仍是 `pending`；`GET /api/authorizations/pending` 为空（没建审批请求）；审计一条 `decision='deny'`、`reason='capability_level_exceeded'`、`level='L2'`、`entity_counts={"PHONE":1}`、`actor_team_id` 是领取团队、`task_id` 是该任务 |
| 多个能力取最严的 `max_level` | `capability_levels` 同时有 `code{L3,0}` 与 `review{L1,0}`，任务要求二者且描述带手机号 → 合并后上限 L1 → 403 deny（reason=capability_level_exceeded，level=L2） |
| `default_level` 把任务级别抬高 | `default_level='L2'`、`capability_levels=[{name:'code', max_level:'L1', min_trust:0}]`，任务只含普通文本 → 任务级别按 max(default_level, L1)=L2 → 403 deny，审计 `level='L2'`、`entity_counts={}` |

## 边界场景

| 场景 | 期望行为 |
|---|---|
| observe 下门槛不生效 | 不设 `PRIVACY_MODE`（默认 observe）：契约 auto、`trust_threshold=0`，门槛 `code{L1, min_trust:1}`、B 队信誉 0、任务要求 `code` → 照旧自动批准（`claimed`、`auto_approved=true`），响应里没有 `privacy`，没有 `channel='task'` 的审计 |
| `PRIVACY_MODE=off` 完全旁路 | 同上配置，`PRIVACY_MODE=off` → 照旧自动批准、响应没有 `privacy`、没有审计 |
| 老群没有 `capability_levels` | enforce 下群隐私只设了别的字段（`capability_levels` 为空），任务要求 `code` → 照旧自动批准，响应没有 `privacy`，没有 task 审计 |
| 任务没写 `required_capabilities` | enforce 下门槛 `code{L1, min_trust:1}`，任务没有任何 required_capabilities → 不被门槛覆盖，照旧自动批准、没有审计 |
| 任务要的能力不在 `capability_levels` 里 | enforce 下门槛只列了 `review{L1, min_trust:1}`，任务要求 `code` → 不被覆盖，照旧自动批准、没有审计 |
| 多个能力取最严的 `min_trust` | `capability_levels` 同时有 `code{L3, min_trust:0}` 与 `review{L3, min_trust:1}`，任务要求二者、B 队信誉 0 → 合并后 min_trust=1 → 0 不达标 → `require_approval`（reason=trust_below_min_trust） |
