# 期望：切片 6 —— 运行时隐私模式开关 + 隐私审批

> 观察面：模式与审批走 HTTP 接口 + 真消息/任务链路（评估器 inject）；前端走 web 包 vitest 组件渲染；WS 事件只查共享常量。

## 成功场景

| 场景 | 期望行为 |
|---|---|
| 读当前模式 | 不设 `PRIVACY_MODE`：`GET /api/privacy/mode` → `{ mode: 'observe', source: 'env', env_mode: 'observe' }`；`PRIVACY_MODE=enforce` → `{ mode: 'enforce', source: 'env', env_mode: 'enforce' }` |
| 运行时切换立刻生效 | 不设 `PRIVACY_MODE`：`PUT /api/privacy/mode {mode:'enforce'}` → `{ mode:'enforce', source:'runtime', env_mode:'observe' }`，GET 同；随后往默认频道发含手机号的消息 → 403 `PRIVACY_DENIED`、响应不含原文、审计一条 deny；`DELETE /api/privacy/mode` → `{ mode:'observe', source:'env', env_mode:'observe' }`，同一条消息 → 201 且 `privacy.redacted=false` |
| 隐私审批列表 | 建 A（owner）/B 两队、群、隐私门槛 `code L3 / min_trust 0.5`、契约 auto+阈值 0、任务要 `code`，B 队 claim → `pending_authorization`（`privacy.decision=require_approval`）。`GET /api/privacy/approvals?team_id=A队` → 一条：`authorization_request_id` / `task_id` / `group_id` / `task_title` / `level:'L1'` / `reason:'trust_below_min_trust'` / `audit_id` / `requesting_team_id=B` / `requires_team_id=A` / `status:'pending'`；`team_id=B` → 空 |
| 隐私审批批准后消失 | 上一条批准（`POST /api/authorizations/:id/approve`）→ 任务 `claimed`；`GET /api/privacy/approvals?team_id=A` → 空；`?team_id=A&status=all` → 一条 `status:'approved'` |
| WS 事件常量 | `MSG.PRIVACY_APPROVAL === 'privacy.approval'` |
| SettingsPage 隐私模式区块 | 渲染 SettingsPage（mock `/api/privacy/mode` → `{mode:'observe',source:'env',env_mode:'observe'}`）→ `privacy-mode-select` 值 `observe`、`privacy-mode-source` 文本 `env`；改成 `enforce` 点 `Save Privacy Mode` → `PUT /api/privacy/mode` body `{mode:'enforce'}`、成功后 source 变 `runtime`、状态含 `Privacy mode saved`；点 `Reset to Env` → `DELETE /api/privacy/mode`、状态含 `Privacy mode reset to env`、select 回到 `observe` |
| AuthorizationsPage 隐私审批 tab | 默认在 Authorizations（只拉 pending）；点 `Privacy Approvals` tab → `GET /api/privacy/approvals?team_id=…` → 卡片显示任务标题、`privacy-approval-level` L3、`privacy-approval-reason` trust_below_min_trust；点 `Approve` → `POST /api/authorizations/ar-1/approve` 并重拉 approvals；点 `Reject` 同 |

## 失败场景

| 场景 | 期望行为 |
|---|---|
| 非法模式值被拒 | `PUT /api/privacy/mode {mode:'bogus'}` → 400 `{error:'Invalid privacy mode'}`，GET 后模式不变；`PUT {}` 同样 400 |
| 非隐私审批不列出 | 普通人工审批（契约 manual、没有能力门槛，或门槛未命中）产生的 pending 授权请求，`GET /api/privacy/approvals` 里查不到（空） |
| Settings 保存失败有提示 | `PUT /api/privacy/mode` 返回 400 → `privacy-mode-status` 含 `Failed to save privacy mode`，select 保留用户选的值 |

## 边界场景

| 场景 | 期望行为 |
|---|---|
| 非法 env 值算 observe | `PRIVACY_MODE=bogus`：`GET /api/privacy/mode` → `{ mode:'observe', source:'env', env_mode:'observe' }` |
| 审批列表的 status 参数校验 | `GET /api/privacy/approvals?status=bogus` → 400；无记录时 `?status=all` → `{approvals: []}` |
| observe 下没有隐私审批 | observe 模式下跑一遍带门槛的 claim：照旧自动批准（无 pending 授权请求），`GET /api/privacy/approvals` → 空 |
| Authorizations 隐私 tab 空态与 WS 刷新 | approvals 为空 → `privacy-approvals-empty`（`No pending privacy approvals`）；在 Privacy tab 时收到 `privacy.approval` WS 消息会重拉 `/api/privacy/approvals` |
