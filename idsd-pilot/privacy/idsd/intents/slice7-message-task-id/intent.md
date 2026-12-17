# 意图：切片 7 —— 消息携带 `task_id` 贯通（message.new 还原的前置）

## 目标

补齐切片 4 留下的接入层缺口：server 的聊天消息模型目前没有任务关联字段，daemon 收到 `message.new` 时几乎永远拿不到 taskId，聊天通道里「按任务 vault 还原」形同虚设。本切片让消息可以携带一个可选的 `task_id`，存库、随历史与 `message.new` 广播原样回传；daemon 侧既有还原逻辑（`m.taskId ?? m.task_id`）不用改。

## 契约

### A. schema v15

- `messages` 表加一列 `task_id TEXT`（可空）。
- `packages/server/src/db/schema.sql` 的 `CREATE TABLE messages` 加 `task_id TEXT`（放在 `privacy_json` 之后、`created_at` 之前），文件头 `PRAGMA user_version = 14` → `15`。
- `packages/server/src/db/index.ts`：新建库版本设 15；迁移链在 v14 之后加 `if (version <= 14)` 幂等迁移：`PRAGMA table_info(messages)` 里没有 `task_id` 列才 `ALTER TABLE messages ADD COLUMN task_id TEXT`，随后 `PRAGMA user_version = 15`（已有列不重复加，重复跑迁移也不报错）。
- 版本号引脚同步（机械改动，允许）：`api/domains.test.ts` 两处 `14` → `15`、`modules/privacy/privacy-migration.test.ts` 的一处 `14` → `15`、`test-helpers.ts` 的 `PRAGMA user_version = 14` → `15`。**除此之外不得改动任何既有断言。**

### B. 共享类型 `Message`

`packages/shared/src/types.ts` 的 `Message` 接口加 `taskId?: string;`（放在 `privacy` 之后、`createdAt` 之前）。

### C. 写入与读取（`packages/server/src/api/messages.ts`）

- `saveMessage(data)` 新增可选入参 `taskId?: string`：
  - 空串或纯空白 → 视作未提供（不落库、返回对象不带 `taskId` 键）；
  - 有值 → 存 `task_id` 列，返回的 `Message` 带 `taskId`。
- `rowToMessage` / `getRecentMessages` / `GET /api/channels/:id/messages` 的 SELECT 都要带上 `task_id`；行里非空才映射为 `taskId` 字段，**没带的任务消息对象里不出现 `taskId` 键**（老数据兼容）。
- `POST /api/channels/:id/messages`：body 接受可选 `task_id`（snake_case 入参，与其它 server 入参习惯一致）。
  - `task_id` 给了且既不是 `string` 也不是 `null` → 400 `{ error: 'task_id must be a string' }`，不落库、不广播、不记审计；
  - `task_id` 是空串 / 纯空白 / `null` → 按未提供处理（201，消息无 `taskId`）；
  - `task_id` 不校验任务是否存在（消息可引用已删除的任务）；
  - `task_id` 合法时经 `saveMessage` 落库，`201 { message }` 与 `broadcastToChannel(id, MSG.MSG_NEW, { message })` 里的 `message.taskId` 都在。
- `packages/server/src/ws/handler.ts` 的 `message.send` 同样接受可选 `task_id`：非法类型 → `sendError(client, msg.id, 'INVALID_PAYLOAD', 'task_id must be a string')` 不落库；空串/空白按未提供；合法则 `saveMessage({ ..., taskId })`，ack 与广播的 `message` 带 `taskId`。
- 隐私网关（`gateMessageOutbound`）输入不变，`task_id` 不影响分类与决策；带手机号的消息同时带 `task_id` 时 `privacy` 与 `taskId` 并存。

## 非目标

- 不改 daemon（`packages/daemon/src/index.ts` 已按 `m.taskId ?? m.task_id` 取 taskId）。
- 不做迁移回填（老消息保持 `task_id = NULL`）。
- 不把 `task_id` 加进 `MessageList` 前端展示或 `PrivacyLabel`。
