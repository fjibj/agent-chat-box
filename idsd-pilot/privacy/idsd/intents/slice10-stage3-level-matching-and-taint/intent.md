# 意图：切片 10 —— Stage 3：域能力 `level_cap`、联邦级别匹配、taint 传播

## 目标

把设计文档 5.8 / 5.9 的 Stage 3 落成可验证的最小集：

1. **域能力 `level_cap`**：成员群在域里声明能力时可带「可接收的最高级别」；发现时按请求方 `required_level` 做**硬过滤**（不满足就不出现在结果里）。
2. **联邦 Hub 级别匹配**：群任务建索引时按任务标题+描述分类出 `required_level`；`GET /api/federation/poll` 可按 Runner 声明的 `level_cap` 过滤，`required_level > level_cap` 的任务不进候选。
3. **taint 传播**：带 `task_id` 的聊天消息继承该任务的级别与污染标签（`level = max(正文级别, 任务级别)`，`taint = 正文 taint ∪ 任务 taint`），继承后的级别参与网关放行/脱敏/拒绝判定与审计。

## 契约

### A. schema v16

- `domain_members` 加 `level_cap TEXT`（可空；`NULL` 等价 `'L1'`）；`federation_task_index` 加 `required_level TEXT`（可空；`NULL` 等价 `'L1'`）。
- `schema.sql`：两表 CREATE 语句各加该列，文件头 `PRAGMA user_version = 15` → `16`。
- `db/index.ts`：新建库设 16；迁移链加 `if (version <= 15)` 幂等块：分别 `PRAGMA table_info(domain_members)` / `PRAGMA table_info(federation_task_index)` 检查列是否存在，缺才 `ALTER TABLE ... ADD COLUMN ...`，然后 `PRAGMA user_version = 16`。
- 版本号引脚同步（机械改动，允许）：`api/domains.test.ts` 两处 `15` → `16`、`modules/privacy/privacy-migration.test.ts` 一处 `15` → `16`、`test-helpers.ts` 的 `PRAGMA user_version = 15` → `16`。**除此之外不得改既有断言。**

### B. 域能力声明与发现（`packages/server/src/api/domain-capabilities.ts`）

- `POST /api/domains/:id/capabilities`：body 新增可选 `level_cap`：
  - 给了且不是 `L1`/`L2`/`L3` → 400 `{ error: 'level_cap must be L1, L2, or L3' }`（不改任何列）；
  - 给了且合法 → 与 `capabilities` 一起写入 `domain_members.level_cap`；
  - 没给 → `level_cap` 保持原值不动。
- `GET /api/domains/:id/capabilities`：每项加 `level_cap`（列为 `NULL` 时回 `'L1'`）。
- `GET /api/domains/:id/discover`：query 新增可选 `required_level`：
  - 给了且非法 → 400 `{ error: 'required_level must be L1, L2, or L3' }`；
  - 给了且合法 → **硬过滤**：仅保留 `LEVEL_ORDER[level_cap] >= LEVEL_ORDER[required_level]` 的成员（`level_cap` 为 `NULL` 按 `'L1'`），不满足的完全不出现在结果里；
  - 没给 → 不做级别过滤（既有行为不变）；返回项加 `level_cap`（`NULL` → `'L1'`）。
  - 能力子集匹配、信誉排序、flagged 字段等既有逻辑不变。

### C. 联邦任务级别（`packages/server/src/federation/hub.ts` + `api/group-tasks.ts`）

- `indexGroupTask(taskId, groupId, sourceTeamId, requiredLabels, requiredLevel: DataLevel = 'L1')`：新增第五参（可选，默认 `'L1'`，既有 4 参调用不破），写入 `federation_task_index.required_level`。
- `POST /api/groups/:gid/tasks`：创建任务时 `classifyText(title + '\n' + (description || ''))` 得 `level`，作为 `requiredLevel` 传给 `indexGroupTask`；201 响应加 `required_level` 字段。
- `GET /api/federation/poll`：query 新增可选 `level_cap`：
  - 给了且非法 → 400 `{ error: 'level_cap must be L1, L2, or L3' }`；
  - 给了且合法 → 只返回 `required_level <= level_cap` 的任务（`NULL` 按 `'L1'`）；没给不做级别过滤（向后兼容）；
  - 返回的每个任务对象加 `requiredLevel`（`NULL` → `'L1'`）。
  - 既有 label 子集匹配与 peer 校验不变；`POST /api/federation/claim` 不加级别校验（poll 是硬过滤）。

### D. taint 传播（`packages/server/src/modules/privacy/gateway.ts` + 两个消息入口）

- `MessageGatewayInput` 新增可选 `taskId?: string`。
- `gateMessageOutbound` 在分类之后：若 `taskId` 非空且 `tasks` 表存在该任务，读 `title` / `description`，算 `taskClass = classifyText(title + '\n' + (description || ''))`：
  - `level = maxLevel(level, taskClass.level)`；
  - `taint` = 正文 `classification.taint` 在前、任务 `taskClass.taint` 中正文没有的类型按出现顺序接在后面（去重）；
  - 继承后的 `level` 用于后续 allow/redact/deny 判定（与 `max_inbound_level` 比较）与审计 `level`；`privacy.level` / `privacy.taint` 用继承后的值；
  - 审计的 `entity_counts` 仍只统计本条消息正文（不把任务标题算进去）；`payload_hash` 仍是正文 hash。
  - `taskId` 指向不存在的任务 → 不继承，按正文走。
- `api/messages.ts` 的 `POST /api/channels/:id/messages` 与 `ws/handler.ts` 的 `handleMessageSend` 把已规范化的 `taskId`（切片 7）传给 `gateMessageOutbound`。`gateMessageOutbound` 不带 `taskId` 的其它调用方行为不变。

## 非目标

- 不动 daemon；不做域级消息转发/联邦消息内容级别校验（设计文档 Stage 3 的「taint 沿链路跨域扩散」只落到本进程的任务→消息继承）。
- 不对 `domain-collab.ts` 的任务做级别推导（沿用 `indexGroupTask` 默认 `'L1'`）。
- 不改任务门槛 `task-gate.ts`。
