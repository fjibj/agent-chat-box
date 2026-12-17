# 期望：切片 10 —— Stage 3：域/联邦级别匹配 + taint 传播

> 观察面：HTTP inject（域 / 群任务 / 消息 / 审计）+ 一个 unit（`federation-level-filter.ts`：用假 WS 注册 Hub peer 后走真 `GET /api/federation/poll`）。

## 成功场景

| 场景 | 期望行为 |
|---|---|
| 域能力声明带 level_cap | 建群 G1（owner）、G2；建域 → 邀请 G2 加入；`POST /api/domains/:id/capabilities {group_id:G2, capabilities:['code'], level_cap:'L2'}` → 200；`GET .../capabilities` 里 G2 `level_cap:'L2'`，未声明过的 G1 为 `'L1'` |
| 发现按 required_level 硬过滤 | G1 声明 `['code']`（无 level_cap→L1），G2 声明 `['code']` + `level_cap:'L3'`。`GET .../discover?group_id=G2&capabilities=code` → 两群都在；`&required_level=L2` → 只剩 G2；`&required_level=L3` → 只剩 G2；`&required_level=L1` → 两群都在。每项带 `level_cap` |
| 消息继承任务级别与 taint | 建群 G；发群任务标题含身份证号（描述空）→ 201 `required_level:'L3'`；往群频道发消息 `content:'请查收材料', task_id:<taskId>`（observe）→ 201：`message.privacy.level='L3'`、`taint:['ID_CARD']`、`redacted:false`；`GET /api/privacy/audit?group_id=G&channel=chat&decision=allow` 里该条 `level:'L3'` |
| taint 合并与去重 | 任务标题含身份证号（L3/ID_CARD），消息正文含手机号且带 `task_id` → `privacy.level='L3'`、`taint:['PHONE','ID_CARD']`（正文在前） |
| 联邦 poll 按 level_cap 过滤 | 群里建两个群任务：普通标题（L1）、标题含身份证号（L3）；unit 用假 WS 以群邀请码注册 peer `team-fed-b` 后：`GET /api/federation/poll?team_id=team-fed-b` → 两个任务都在（各带 `requiredLevel`）；`&level_cap=L2` → 只剩 L1 那个；`&level_cap=L3` → 两个都在；`&level_cap=L1` → 只剩 L1 那个；`&level_cap=L9` → 400 |

## 失败场景

| 场景 | 期望行为 |
|---|---|
| level_cap 非法被拒 | `POST .../capabilities {group_id:G2, capabilities:['code'], level_cap:'L9'}` → 400 `{error:'level_cap must be L1, L2, or L3'}`，G2 的 `level_cap` 与 `capabilities` 都不变 |
| 继承级别导致 enforce 拒绝 | `PRIVACY_MODE=enforce`、群隐私 `max_inbound_level:'L2', auto_redact:false`：任务标题含身份证号（L3）；发正文 `'普通文本'` + `task_id` → 403 `{code:'PRIVACY_DENIED'}`（不带 task_id 的同内容消息 201，用于对照）；审计一条 `decision:'deny', level:'L3', reason:'level_exceeds_max_inbound'` |

## 边界场景

| 场景 | 期望行为 |
|---|---|
| discover required_level 非法 | `GET .../discover?group_id=G2&required_level='L9'` → 400 `{error:'required_level must be L1, L2, or L3'}` |
| 引用不存在的任务不继承 | 发消息 `task_id:'no-such-task'`、正文 `'纯文本'`（observe）→ 201、`taskId` 保留、`privacy.level='L1'`、`taint:[]` |
| 脱敏后仍因继承级别被拒 | enforce、`max_inbound_level:'L2'`、`auto_redact:true`（entities PHONE, mode placeholder）、任务标题含身份证号：发正文含手机号 + `task_id` → 403（脱敏去掉手机号后正文回到 L1，但任务继承的 L3 仍超限），审计 `decision:'deny', level:'L3'` |
