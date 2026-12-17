# 意图：切片 9 —— 群隐私面板的 `capability_levels` 编辑

## 目标

切片 5 的群隐私面板只能改四个字段，`capability_levels` 列表只读保留。本切片在 `packages/web/src/pages/GroupsPage.tsx` 的隐私面板里加一个 `capability_levels` 行编辑区：加载回填、增行、删行、编辑 `name` / `max_level` / `min_trust`，保存时随 `PUT /api/groups/:id/privacy` 一起提交。

## 契约（只动 `packages/web/src/pages/GroupsPage.tsx` 与前端测试）

### 状态

- 面板数据来自 `GET /api/groups/:id/privacy` 的 `privacy.capability_levels`（加载成功时按当前顺序回填；缺省/空 → 空列表；加载失败 → 空列表；切换群时清空）。
- 每行：`{ name: string; max_level: DataLevel; min_trust: number }`。

### 控件（`data-testid` 逐字一致，`i` 为 0 起的行下标）

| testid | 元素 | 说明 |
|---|---|---|
| `privacy-capability-name-{i}` | `<input type="text">` | 能力名 |
| `privacy-capability-level-{i}` | `<select>` 选项 `L1` / `L2` / `L3` | 最高级别 `max_level` |
| `privacy-capability-trust-{i}` | `<input type="number" step="0.05">` | 信任门槛 `min_trust` |
| `privacy-capability-remove-{i}` | `<button>` 文本 `Remove` | 删除该行（后面的行下标前移） |
| `privacy-capability-add` | `<button>` 文本 `Add Capability` | 追加一行 `{ name: '', max_level: 'L1', min_trust: 0.5 }` |

- 仅当隐私面板展开时渲染这些控件（折叠时页面仍只有 1 个 `combobox`、不发隐私请求——既有行为不变）。
- 加载失败（`privacyStatus = 'Failed to load privacy'`）时面板仍显示，控件为空列表（与既有失败兼容逻辑一致：此时点 Save 仍报 `Failed to save privacy` 且不发 PUT）。

### 保存规则（`privacy-save`）

- `capability_levels` = 当前行按顺序映射，规则：
  - `name` 取 `trim()`，**trim 后为空的行丢弃**；
  - `max_level` 原样；
  - `min_trust` = `Number(输入值)`；`NaN`（输入被清空等）→ `0`；超出 `[0, 1]` 时夹到 0 / 1。
- `PUT` body 其余字段与既有逻辑一致（`...privacyPolicy`，四个表单字段覆盖）；`capability_levels` 用上面算出的数组覆盖。
- 保存成功/失败的状态文案与既有行为一致（`Privacy saved` / `Failed to save privacy`）。
