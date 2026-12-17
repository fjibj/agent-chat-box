# 意图：切片 11 —— Playwright 隐私 E2E（真实浏览器 + 真实构建产物）

## 目标

用仓库既有 Playwright 脚手架（`playwright.config.ts`：webServer 启 server 于 :3000，服务 `packages/web/dist`，本机用 msedge）补上设计文档 6.3 的浏览器端验证，但**按已实现的真实行为写**：

1. **UI 切 enforce → 群隐私面板限级 → L3 消息被拒 → 审计页看到 deny**（一条链路跨 Settings / Groups / 隐私审计三个页面）。
2. **隐私审批 tab 端到端**：API 造出隐私门槛 `require_approval` 的跨团队领单 → Authorizations 页 Privacy Approvals tab 看到卡片 → 点 Approve → 任务变 `claimed`。

> 备注：设计文档 6.3 的场景 1 写的是「发 L3 消息 → 弹审批 → 批准 → 消息放行」，但本实现里聊天消息超限在 enforce 下直接 deny（无消息级审批）；审批流落在跨团队领单（切片 3/6）。E2E 按实际行为写，不为了对文档而改实现。

## 契约：两条 e2e spec（放 `e2e/`，被 `npm run test:e2e` 与 `npx playwright test e2e/<file>` 拾取）

### A. `e2e/privacy-enforce-deny.spec.ts`

单条 test（`test.setTimeout(90_000)`），步骤：

1. `page.goto('/settings')`；等 `[data-testid="privacy-mode-select"]` 可见；选 `enforce`；点 `[data-testid="privacy-mode-save"]`；断言 `[data-testid="privacy-mode-status"]` 文本含 `Privacy mode saved`（若按钮文案不同以实际为准）。
2. 用 `request.post('/api/groups', { data: { name, owner_team_id: 'team-default' } })` 建群（`name` 带 `Date.now()` 唯一化），取 `id`。
3. `page.goto('/groups')`；点群名（exact 文本）选中；等 `Save Contract`；点 `[data-testid="privacy-panel-toggle"]`；等 `[data-testid="privacy-max-inbound-level"]`；选 `L2`；若 `[data-testid="privacy-auto-redact"]` 是勾选态则取消勾选；点 `[data-testid="privacy-save"]`；断言 `[data-testid="privacy-status"]` 含 `Privacy saved`。
4. `request.post('/api/channels/group-channel-' + groupId + '/messages', { data: { content: '身份证 110101199003072316', sender_id: 'e2e', sender_kind: 'human' } })` → 断言状态 403 且响应 JSON `code === 'PRIVACY_DENIED'`。
5. `page.goto('/privacy')`；断言 `h2` 文本 `Privacy Audit`；断言 `[data-testid="audit-row"][data-decision="deny"]` 至少一行可见，且首行的 `audit-level` 文本为 `L3`、`audit-decision` 为 `deny`。
6. 收尾（`try/finally` 或 `afterAll`）：`request.delete('/api/privacy/mode')` 把运行时模式还原回 env，避免污染其它 e2e。

### B. `e2e/privacy-approval-tab.spec.ts`

单条 test（`test.setTimeout(90_000)`），步骤：

1. 全程用 `request` 造场景（名字都带 `Date.now()`）：
   - `POST /api/teams` 建 A（`user_id:'user-a'`）、B（`user_id:'user-b'`）；
   - `POST /api/machines` → `POST /api/agents`（`capabilities:['code','review']`）→ `PATCH /api/agents/:id {team_id:B}`；
   - `POST /api/groups {owner_team_id:A}` → `POST /api/groups/:id/invite` → `POST /api/groups/join {invite_code, team_id:B}`；
   - `PATCH /api/groups/:id/contract`：`authorization:'auto'`、`trust_threshold:0`、`shared_capabilities:['code','review','test']`、带 `resource_quota` 与 `visibility`；
   - `PUT /api/privacy/mode {mode:'enforce'}`；
   - `PUT /api/groups/:id/privacy {privacy:{capability_levels:[{name:'code',max_level:'L3',min_trust:0.5}]}}`；
   - `POST /api/groups/:id/tasks {title, description:'plain description', source_team_id:A, creator_id:'user-a', required_capabilities:['code']}` → `taskId`；
   - `POST /api/tasks/:taskId/group-claim {agent_id, team_id:B}` → 200、`status:'pending_authorization'`、`privacy.decision:'require_approval'`。
2. `page.goto('/authorizations')`；在 `placeholder="team-id"` 输入框填 A 队 id 并点 `Switch`；点 `[data-testid="auth-tab-privacy"]`。
3. 断言 `[data-testid="privacy-approval-card"]` 可见且文本含任务标题；卡内 `privacy-approval-level` 为 `L1`、`privacy-approval-reason` 为 `trust_below_min_trust`。
4. 卡内点 `Approve`；等该卡消失（`[data-testid="privacy-approvals-empty"]` 可见或卡片数变 0）。
5. `request.get('/api/tasks/' + taskId)` → 断言 `status === 'claimed'`。
6. 收尾：`request.delete('/api/privacy/mode')`。

## 非目标

- 不改 `playwright.config.ts`、不改 `e2e/auth.setup.ts` 与既有 e2e 用例。
- 不引入新依赖（`@playwright/test` 已在 devDependencies；本机 Edge 已安装）。
- 不做视觉回归/截图。
