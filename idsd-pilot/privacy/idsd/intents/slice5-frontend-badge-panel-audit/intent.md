# 意图：切片 5 —— 隐私前端（消息级别徽标 / 群隐私面板 / 审计页）

## 目标

把前四个切片已经交付的隐私能力暴露到 React 前端，让用户在界面上看得见、改得动、查得到：

1. **消息级别徽标**：带 `privacy` 标签的消息在气泡上显示级别徽标（L1 灰 / L2 黄 / L3 红），脱敏过的消息另带 `redacted` 小标；没有标签的消息与今天完全一样。
2. **群隐私面板**：`GroupsPage` 选中群后，在 Contract 区块下方多一个**默认折叠**的 `Privacy` 折叠面板，展开后加载并可编辑该群隐私策略（`GET/PUT /api/groups/:id/privacy`）。
3. **隐私审计页**：新页面 `PrivacyAuditPage` 挂路由 `/privacy`，导航栏加 `Privacy` 链接，展示 `GET /api/privacy/audit` 的审计记录，支持按 decision 过滤与刷新。

**只动前端**（`packages/web/src`）。不新增后端路由、不改 schema、不改 WS 消息类型、不加 npm 依赖——消费的 API 全部是切片 1–3 已交付的。

## 明确不做

- **SettingsPage 的「隐私模块开关」**：`PRIVACY_MODE` 是 server 进程环境变量（`getPrivacyMode()` 每次读 `process.env`），前端改不了，要做得先加后端配置 API——不在本切片。Setting 页不动。
- **AuthorizationsPage 的「隐私审批」tab**：切片 3 的 `require_approval` 走的是标准授权请求（`authorization_requests`），`AuthorizationsPage` 现有卡片已经能看到并批准，不重复做 tab。AuthorizationsPage 不动。
- `capability_levels` 列表编辑：结构是数组，本切片面板不提供编辑，保存时原样保留从 server 读回的值。

## 契约（观察面是组件渲染结果；holdout 在 `packages/web` 的 vitest + jsdom + testing-library 里渲染组件断言）

### 1. `packages/web/src/components/PrivacyBadge.tsx`（新）

```ts
export interface PrivacyBadgeProps { level: DataLevel; redacted?: boolean }
export function PrivacyBadge({ level, redacted }: PrivacyBadgeProps): JSX.Element
```

- 根元素：`<span data-testid="privacy-badge" data-level={level} title="...">`，可见文本恰好是级别本身（`L1` / `L2` / `L3`）。
- 颜色（class 里必须含对应 token）：
  - `L1` → `bg-gray-600`
  - `L2` → `bg-yellow-600`
  - `L3` → `bg-red-600`
- `redacted === true` 时在根元素内（或紧跟其后）额外渲染 `<span data-testid="privacy-redacted">redacted</span>`；`redacted` 为假或未传时不渲染该元素。
- 尺寸/圆角等其余 class 自定（如 `text-[10px] px-1 rounded`）。

### 2. `packages/web/src/components/MessageBubble.tsx`（改）

- `MessageBubbleProps` 新增可选 `privacy?: PrivacyLabel`（类型来自 `@agent-chat-box/shared`）。
- `senderKind` 为 `human` / `agent` 且传了 `privacy` 时，在发送者名字那一行（`BOT` 标附近）渲染 `<PrivacyBadge level={privacy.level} redacted={privacy.redacted} />`。
- 没有 `privacy` 时：DOM 里不得出现 `data-testid="privacy-badge"` 或 `data-testid="privacy-redacted"`，其余渲染与现在一致。
- `senderKind === 'system'`：保持现在的居中一行，不渲染徽标（即使传了 `privacy`）。

### 3. `packages/web/src/components/MessageList.tsx`（改）

- 内部 `Message` 接口加可选 `privacy?: PrivacyLabel`。
- 传给 `MessageBubble` 时原样带上 `privacy={msg.privacy}`，历史消息（`GET /api/channels/:id/messages` 的 `messages[]`）与 WS `message.new` 里的 `message.privacy` 两条来源都要生效。

### 4. `GroupsPage` 的隐私折叠面板（改 `packages/web/src/pages/GroupsPage.tsx`）

- 位置：Contract 区块之后，仍只在 `selectedGroup` 存在时出现。
- **默认折叠**：一个切换按钮 `<button data-testid="privacy-panel-toggle">Privacy</button>`；点击展开/收起，展开前**不渲染**任何表单控件、**不发**任何隐私请求。
  （硬约束：现有测试 `TC-G023-005` 用 `screen.getByRole('combobox')` 取唯一的契约下拉框——折叠状态下页面里不能多出任何 `<select>`；选中群时也不能多出 fetch，否则现有 `mockFetchSequence` 会串位。）
- 首次展开时（每个群一次）：`GET /api/groups/${selectedGroup.id}/privacy` → `{ privacy: PrivacyPolicy }`，用返回值填充表单。
- 展开后的控件（都在面板容器内）：
  - `<select data-testid="privacy-default-level">`，选项 `L1` / `L2` / `L3`，初值 `policy.default_level`
  - `<select data-testid="privacy-max-inbound-level">`，选项 `L1` / `L2` / `L3`，初值 `policy.max_inbound_level`
  - `<input type="checkbox" data-testid="privacy-auto-redact">`，`checked = policy.outbound.auto_redact`
  - `<select data-testid="privacy-mode">`，选项 `placeholder` / `hash` / `drop`，初值 `policy.outbound.mode`
  - `<button data-testid="privacy-save">Save Privacy</button>`
  - 状态行 `<div data-testid="privacy-status">`：保存成功文本含 `Privacy saved`；保存失败（`res.ok === false` 或 fetch 抛错）文本含 `Failed to save privacy`；加载失败文本含 `Failed to load privacy`。
- 保存：`PUT /api/groups/${selectedGroup.id}/privacy`，`headers: { 'Content-Type': 'application/json' }`，body `{ privacy: { ...读回的 policy，default_level / max_inbound_level / outbound.auto_redact / outbound.mode 用表单当前值覆盖 } }`——`version`、`logging`、`model_tier`、`require_attestation`、`capability_levels`、`outbound.entities` 必须原样保留。
- 切换选中群：折叠状态与已加载策略重置（展开后拉新群的策略）。
- 现有 Contract / Members / Invite 等区块行为不变，现有 `GroupsPage.test.tsx` 全部原样通过（不改断言、不改 mock 序列）。

### 5. `packages/web/src/pages/PrivacyAuditPage.tsx`（新）

```ts
export function PrivacyAuditPage(): JSX.Element
```

- 标题 `<h2>Privacy Audit</h2>`。
- 挂载即 `GET /api/privacy/audit`（无过滤时为该 URL，不带查询串）。
- 过滤：`<select data-testid="audit-decision-filter">`，选项值 `all` / `allow` / `redact` / `deny` / `require_approval`；改变时重新请求：`all` → `/api/privacy/audit`，其余 → `/api/privacy/audit?decision=<值>`。
- 刷新按钮：`<button data-testid="audit-refresh">Refresh</button>`，按当前过滤重新请求。
- 列表：每条记录一个 `<div data-testid="audit-row" data-decision={record.decision} data-level={record.level}>`，内部包含：
  - `<span data-testid="audit-level">`：`record.level`
  - `<span data-testid="audit-decision">`：`record.decision`
  - `<span data-testid="audit-reason">`：`record.reason ?? '-'`
  - `<span data-testid="audit-channel">`：`record.channel`
  - `<span data-testid="audit-entities">`：`entity_counts` 的 `TYPE:COUNT` 用单个空格连接（如 `PHONE:1 ID_CARD:2`），空对象显示 `none`
  - `<span data-testid="audit-hash">`：`payload_hash` 前 8 位，空值显示 `-`
- 空结果：`<div data-testid="audit-empty">No privacy audit records</div>`，同时不渲染 `audit-row`。
- 请求失败（fetch 抛错或 `res.ok === false`）：`<div data-testid="audit-error">Failed to load privacy audit</div>`，不崩溃。

### 6. `App.tsx`（改）

- 导航栏在 `Settings` 之前加 `<NavLink to="/privacy">Privacy</NavLink>`。
- `<Route path="/privacy" element={<PrivacyAuditPage />} />`。

## 约束

- 零新依赖；只用 React + 现有 Tailwind 深色主题；不引入状态管理库。
- 组件 import 无副作用；不新增全局定时器。
- 现有 54 条 web 测试必须全部保持通过（不改断言、不改既有 mock 序列的结构）；根 / server 测试不受影响。
- `npm run typecheck`（含 `packages/web`）、`npm run lint`、`npm run quality:gates` 全绿。
- 构建代理不得读 `idsd-pilot/privacy/holdout/`，不得做 git 操作。

## 失败条件

- 消息有 `privacy` 但气泡上看不到级别；或没有 `privacy` 的消息冒出徽标；或 `redacted: true` 没有 redacted 标记。
- 级别颜色与约定不符（L2 不是黄 / L3 不是红 / L1 不是灰）。
- 隐私面板默认展开导致选中群时多出 `<select>` 或多出 fetch（现有 `GroupsPage.test.tsx` 会挂）。
- 保存隐私时丢掉了读回的其它字段（尤其 `capability_levels`、`outbound.entities`），或没有发 `PUT`。
- 审计页显示字段缺失/格式不对（实体计数、hash 截断）、过滤不发 `decision` 查询参数、空态或错误态不提示。
- `/privacy` 路由或导航链接缺失。
- 任何现有测试断言被改、被删，或新增 npm 依赖。
