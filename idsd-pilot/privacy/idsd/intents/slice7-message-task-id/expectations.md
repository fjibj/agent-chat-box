# 期望：切片 7 —— 消息携带 `task_id` 贯通

> 观察面：HTTP inject（建群拿 `channel_id` → 发消息 / 列历史）；daemon 与前端不在本片观察面内。

## 成功场景

| 场景 | 期望行为 |
|---|---|
| 带 task_id 发消息 | `POST /api/channels/:id/messages { content, task_id: 'task-abc-1' }` → 201，`message.task_id` 回显为 `taskId: 'task-abc-1'` |
| 历史消息带回 taskId | 同上之后 `GET /api/channels/:id/messages` → 该消息条目带 `taskId: 'task-abc-1'` |
| 与隐私标签并存 | observe 下带手机号的消息 + `task_id` → 201：`message.taskId` 在，`message.privacy.level='L2'`、`taint:['PHONE']`、`redacted:false` 也在 |

## 失败场景

| 场景 | 期望行为 |
|---|---|
| task_id 类型非法 | `task_id: 123` → 400 `{ error: 'task_id must be a string' }` |
| 非法请求不落库 | 上一条之后 `GET /api/channels/:id/messages` 里查不到那条内容（消息总数不变） |

## 边界场景

| 场景 | 期望行为 |
|---|---|
| 不带 task_id 的老行为 | 不带 `task_id` 发消息 → 201，响应体里不出现 `taskId`（`bodyNotContains: ["taskId"]`） |
| 空串 task_id 视作未提供 | `task_id: ''` → 201，响应体里不出现 `taskId` |
| null task_id 视作未提供 | `task_id: null` → 201，响应体里不出现 `taskId` |
| 不校验任务存在性 | `task_id: 'no-such-task'` → 201 且 `message.taskId='no-such-task'`，历史里也查得到 |
