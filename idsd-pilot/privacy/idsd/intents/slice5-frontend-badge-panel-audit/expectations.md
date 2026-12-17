# 期望：切片 5 —— 隐私前端（消息级别徽标 / 群隐私面板 / 审计页）

> 观察面是 `packages/web` 里 React 组件的渲染结果（vitest + jsdom + testing-library，fetch 用 mock 喂数据）。只动前端。

## 成功场景

| 场景 | 期望行为 |
|---|---|
| 消息级别徽标 | 给 `MessageBubble` 传 `privacy = { level: 'L2', taint: ['PHONE'], redacted: false, policyId: 'g1' }`：气泡里出现 `privacy-badge`，文本 `L2`，class 含 `bg-yellow-600`；L1 → `bg-gray-600`；L3 → `bg-red-600`；`redacted: true` 时多出 `privacy-redacted`（文本 `redacted`），`redacted: false` 时没有 |
| 消息列表透传标签 | `MessageList` 从历史接口拿到的消息带 `privacy`，气泡上有徽标；从 WS `message.new` 推来的消息带 `privacy` 也一样；没带标签的消息没有徽标 |
| 群隐私面板加载与保存 | `GroupsPage` 选中群 → 面板默认折叠（页面上仍只有一个 combobox、没有隐私请求）→ 点 `Privacy` 展开 → 发 `GET /api/groups/g-1/privacy` → 控件回显读到的策略（default L2、max inbound L3、auto_redact 勾选、mode hash）→ 把 default 改成 L3、关掉 auto_redact、mode 改 drop → 点 `Save Privacy` → `PUT /api/groups/g-1/privacy`，body 里这三个字段是新值，`capability_levels` / `outbound.entities` / `logging` 等原样保留，状态行出现 `Privacy saved` |
| 审计页列出记录 | `PrivacyAuditPage` 挂载请求 `/api/privacy/audit`，两条记录渲染两行：行上 `data-decision` / `data-level` 对；行内 level / decision / reason（null 显示 `-`）/ channel / 实体计数（`PHONE:1 ID_CARD:2`，空为 `none`）/ hash 前 8 位（空为 `-`）都对 |
| 审计页按 decision 过滤 | 把过滤下拉改成 `deny` → 重新请求 `/api/privacy/audit?decision=deny`，只剩 deny 的行；改回 `all` → 请求不带查询串、行全回来；点 `Refresh` 按当前过滤再拉一次 |
| 审计页路由与导航 | 渲染 `App`：导航里有 `Privacy` 链接指向 `/privacy`；点它进入 `/privacy`，页面标题 `Privacy Audit` 出现 |

## 失败场景

| 场景 | 期望行为 |
|---|---|
| 审计接口失败有提示 | `GET /api/privacy/audit` 返回非 2xx 或 fetch 抛错 → 页面显示 `Failed to load privacy audit`，不崩溃、不渲染空态列表 |

## 边界场景

| 场景 | 期望行为 |
|---|---|
| 无标签不显示徽标 | 不传 `privacy` 的 `MessageBubble`（human / agent）没有 `privacy-badge`；`senderKind: 'system'` 即使传了 `privacy` 也不渲染徽标；`PrivacyBadge` 单独渲染时 `redacted` 缺省不显示 redacted 标 |
| 群隐私保存失败有提示 | `PUT` 返回 400 → 状态行显示 `Failed to save privacy`，页面不崩、已填的值不丢 |
| 审计页空态 | `records: []` → 显示 `No privacy audit records`，没有任何 `audit-row` |
