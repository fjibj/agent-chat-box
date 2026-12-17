# 意图：切片 6 —— 运行时隐私模式开关 + 隐私审批（审批 API / WS 事件 / Authorizations tab）

## 目标

补上切片 5 明确留下的两处：

1. **运行时隐私模式开关**：server 加「生效模式」的运行时覆盖层与配置 API（`GET/PUT/DELETE /api/privacy/mode`），落库持久化；`SettingsPage` 加 Privacy 区块，可切换 off / observe / enforce 并看到当前模式来源（env / runtime）。
2. **隐私审批**：`GET /api/privacy/approvals` 列出由隐私门槛 `require_approval` 驱动的待审批授权请求；命中 require_approval 时广播 `privacy.approval` WS 事件；`AuthorizationsPage` 加 `Privacy Approvals` tab（复用现有 Approve/Reject）。

## 契约

### A. 生效模式（server：新模块 `packages/server/src/modules/privacy/mode.ts`）

```ts
export type PrivacyMode = 'off' | 'observe' | 'enforce';
export function isPrivacyMode(value: unknown): value is PrivacyMode;
export function getEnvPrivacyMode(): PrivacyMode;        // 读 process.env.PRIVACY_MODE：off / enforce，其余（含未设、非法值）→ observe
export function getRuntimePrivacyMode(): PrivacyMode | null; // 从 privacy_settings 表 key='mode' 读；没有行 / 读出错 → null
export function getEffectivePrivacyMode(): PrivacyMode;  // runtime ?? env
export function getPrivacyModeState(): { mode: PrivacyMode; source: 'runtime' | 'env'; env_mode: PrivacyMode };
export function setRuntimePrivacyMode(mode: PrivacyMode): void;  // upsert privacy_settings(key='mode', value=mode, updated_at=now 秒)
export function clearRuntimePrivacyMode(): void;         // 删除 key='mode' 行
```

- `gateway.ts` 的 `getPrivacyMode()` 改为委托 `getEffectivePrivacyMode()`（导出名、`PrivacyMode` 类型继续从 `gateway.ts` 可用）。所有既有读 `getPrivacyMode()` 的地方（消息网关、任务门槛）自动跟随运行时覆盖。
- **schema v14**：新表 `privacy_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)`；写进 `schema.sql`；`db/index.ts` 新建库设 `user_version = 14`，迁移加 `if (version <= 13)` 幂等建表并 `PRAGMA user_version = 14`；`api/domains.test.ts` 里两处 schema 版本断言 13 → 14（**只许改这两处数字**）。

### B. 模式 API（加在 `packages/server/src/api/privacy.ts`）

| 方法 | 路径 | 行为 |
|---|---|---|
| GET | `/api/privacy/mode` | 200 `{ mode, source: 'runtime'\|'env', env_mode }` |
| PUT | `/api/privacy/mode` | body `{ mode }`；mode ∈ off/observe/enforce → `setRuntimePrivacyMode` 后 200 `{ mode, source: 'runtime', env_mode }`；缺 mode 或非法 → 400 `{ error: 'Invalid privacy mode' }`（不改状态） |
| DELETE | `/api/privacy/mode` | `clearRuntimePrivacyMode()` 后 200 `{ mode: env_mode, source: 'env', env_mode }` |

- 运行时覆盖立刻生效：PUT `enforce` 后，不带 `PRIVACY_MODE` 的进程里发含手机号的消息到默认频道应按 enforce 拒绝（403 `PRIVACY_DENIED`）；DELETE 后再发同一条恢复正常（201、observe 标签）。

### C. 隐私审批 API（新模块 `packages/server/src/modules/privacy/approvals.ts` + 路由）

```ts
export interface PrivacyApprovalItem {
  authorization_request_id: string;
  task_id: string;
  group_id: string;
  task_title: string;
  level: string;
  reason: string | null;
  audit_id: string;
  requesting_team_id: string;
  requesting_agent_id: string;
  requires_team_id: string;   // = group_tasks.source_team_id（要审批的一方）
  status: string;             // authorization_requests.status
  created_at: number;
  expires_at: number;
}
export function listPrivacyApprovals(query?: { teamId?: string; status?: 'pending' | 'all' }): PrivacyApprovalItem[];
```

- 一条授权请求算「隐私审批」当且仅当：该任务（`authorization_requests.group_task_id`）在 `privacy_audit` 里有一条 `channel='task'` 且 `decision='require_approval'` 的记录（同任务多条时取 `ts DESC, rowid DESC` 的最新一条，`level` / `reason` / `audit_id` 取它）。
- `status` 缺省 `'pending'` → 只返回 `authorization_requests.status='pending'` 的；`'all'` → 全部状态。`teamId` 给了就按 `requires_team_id = teamId` 过滤。排序 `created_at ASC`（并列按 `authorization_request_id ASC`）。
- 路由：`GET /api/privacy/approvals`，查询参数 `team_id?`、`status?`（只接受 `pending` / `all`，其它 → 400 `{ error: 'status must be pending or all' }`）；响应 `{ approvals: PrivacyApprovalItem[] }`。
- 审批动作复用现有 `POST /api/authorizations/:id/approve` / `/reject`（不改它们的语义）。批准后该请求状态变 `approved` → 默认（pending）列表里消失，`status=all` 里可见 `status: 'approved'`。

### D. WS 事件 `privacy.approval`

- `packages/shared/src/constants.ts` 的 `MSG` 加 `PRIVACY_APPROVAL: 'privacy.approval'`。
- `api/group-tasks.ts`：隐私门槛判出 `require_approval` 时，在授权请求插入之后（`privacyGate?.decision === 'require_approval'`），向 `groupTask.source_team_id` 广播 `MSG.PRIVACY_APPROVAL`，payload：
  `{ auditId, groupId, taskId, authorizationRequestId, requiresTeamId: groupTask.source_team_id, requestingTeamId: body.team_id, level }`。

### E. 前端 `SettingsPage`（`packages/web/src/pages/SettingsPage.tsx`）

- 新增一个 `Privacy` 区块（`<h3>Privacy</h3>`），挂载即 `GET /api/privacy/mode`。
- 控件（`data-testid` 逐字一致）：
  - `<select data-testid="privacy-mode-select">`，选项值 `off` / `observe` / `enforce`（文本 Off / Observe / Enforce），初值 = 响应 `mode`
  - `<span data-testid="privacy-mode-source">` 文本 = `source`（`env` 或 `runtime`）
  - `<button data-testid="privacy-mode-save">Save Privacy Mode</button>` → `PUT /api/privacy/mode`（`Content-Type: application/json`，body `{ mode }`）
  - `<button data-testid="privacy-mode-reset">Reset to Env</button>` → `DELETE /api/privacy/mode`
  - `<div data-testid="privacy-mode-status">`：PUT 成功文本含 `Privacy mode saved`；DELETE 成功文本含 `Privacy mode reset to env`；PUT/DELETE 非 2xx 或 fetch 抛错文本含 `Failed to save privacy mode`
- 每次 PUT/DELETE 成功后用响应体更新 select 的值与 `privacy-mode-source`；PUT/DELETE 失败时保留用户选的值。
- 现有 Settings 区块（Server Info / Connection / Federation Peers / API Keys）行为不变。

### F. 前端 `AuthorizationsPage`（`packages/web/src/pages/AuthorizationsPage.tsx`）

- 头部加两个 tab 按钮：`<button data-testid="auth-tab-authorizations">Authorizations</button>`、`<button data-testid="auth-tab-privacy">Privacy Approvals</button>`；**默认选中 Authorizations**，该 tab 下的挂载 fetch、轮询、卡片渲染与今天完全一致（`TC-G025-001` 原样通过）。
- 选中 Privacy Approvals 时：`GET /api/privacy/approvals?team_id=${teamId}`（`teamId` 沿用现有 `acb-teamId` 逻辑）→ 渲染 `data-testid="privacy-approval-card"` 卡片，含：
  - 任务标题文本；`<span data-testid="privacy-approval-level">`（`level`）；`<span data-testid="privacy-approval-reason">`（`reason ?? '-'`）
  - `Approve` 按钮 → `POST /api/authorizations/${authorization_request_id}/approve` → 成功后重拉 approvals
  - `Reject` 按钮 → `POST /api/authorizations/${authorization_request_id}/reject` → 成功后重拉 approvals
- 无数据：`<div data-testid="privacy-approvals-empty">No pending privacy approvals</div>`。
- WS：现有 `relevantTypes` 加 `'privacy.approval'`；收到它时若当前在 Privacy Approvals tab 就重拉 approvals，否则照旧重拉 pending authorizations。

## 约束

- 零新依赖；不改消息网关/任务门槛的既有判定逻辑（只换模式读数来源）；不改 `POST /api/authorizations/:id/approve|reject` 的语义。
- 运行时模式持久化到 `privacy_settings` 表（重启后仍生效），`DELETE` 清掉后回到 `PRIVACY_MODE` 环境变量语义。
- 既有测试：只允许改 `api/domains.test.ts` 两处 schema 版本断言 13 → 14，其它断言不动；`AuthorizationsPage` 默认 tab 行为不变。
- 构建代理不得读 `idsd-pilot/privacy/holdout/`，不得做 git 操作。

## 失败条件

- `GET/PUT/DELETE /api/privacy/mode` 缺失、字段不对、非法值没被 400 拒绝。
- 运行时覆盖不生效（PUT enforce 后仍按 env 的 observe 放行）或 DELETE 后不回落 env。
- 不落库（新进程 / 重新建库前不持久化）或新表让既有 schema 迁移挂掉。
- `/api/privacy/approvals` 把没有 require_approval 审计的授权请求也列出来，或 `team_id` / `status` 过滤不对，或字段不全。
- `MSG.PRIVACY_APPROVAL` 常量缺失或值不是 `privacy.approval`。
- SettingsPage 没有 Privacy 区块、切模式不发 PUT、Reset 不发 DELETE、状态行缺失。
- AuthorizationsPage 没有两个 tab、Privacy tab 不拉 `/api/privacy/approvals`、默认 tab 行为被改坏（`TC-G025-001` 挂）。
- 新增 npm 依赖、改既有断言（除两处版本号）、或动 holdout。
