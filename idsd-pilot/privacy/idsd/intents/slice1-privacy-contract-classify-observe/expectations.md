# 期望：切片 1 —— 隐私契约、数据分级与观测审计

## 成功场景

| 场景 | 期望行为 |
|---|---|
| 读一个没配过隐私策略的群 | 读得到一份填满默认值的隐私策略：`version=1`、`default_level=L1`、`max_inbound_level=L1`、`outbound.auto_redact=false`、`outbound.mode=placeholder`、`logging.store_content=true`、`logging.store_metadata=true`、`logging.retention_days=30`、`model_tier=normal`、`require_attestation=false`、`capability_levels=[]` |
| 写隐私策略再读回 | 给群写入一份合法策略（含 `outbound`、`logging`、`capability_levels`）→ 返回成功；再读回来字段一致 |
| 只写部分策略 | 只写 `{ default_level: 'L2', max_inbound_level: 'L2' }` 也能成功，其余字段取默认值，读回来是合并后的完整策略 |
| 普通文本分级 | "今天天气不错，会议改到下午三点" → L1，无命中实体 |
| 手机号分级 | 文本含 `13800138000` → L2，命中 `PHONE` |
| 邮箱分级 | 文本含 `zhangsan@example.com` → L2，命中 `EMAIL` |
| 身份证分级 | 文本含 `110101199003072316` → L3，命中 `ID_CARD` |
| 银行卡分级 | 文本含 19 位卡号 `6222021234567890123` → L3，命中 `BANK_CARD` |
| API Key 分级 | 文本含 `sk_abcdefghijklmnopqrstuvwx` → L3，命中 `API_KEY` |
| 多种实体取最高 | 一段文本同时有手机号、邮箱、身份证 → L3；`taint` 含三种类型；`entity_counts` 各计 1 |
| 发一条带身份证的消息 | 在群里发消息 → 201，消息成功发出（内容原样，不被拦截、不被改写）；`message.privacy.level=L3`、`taint` 含 `ID_CARD`、`redacted=false` |
| 发消息自动留审计 | 发完上面那条消息后查审计 → 多一条 `channel=chat`、`level=L3`、`decision=allow`、`reason=observe`、`entity_counts={"ID_CARD":1}` 的记录，带 64 位十六进制 `payload_hash` 和该群 `policy_id`/`group_id` |
| 非群频道也分级 | 在默认频道 `channel-general` 发带手机号的消息 → 同样分级、审计，`policy_id=default`、`group_id` 为空 |
| 查询审计 | 按 `group_id` 过滤只看到该群的记录；按时间倒序；`limit` 生效 |

## 失败场景

| 场景 | 期望行为 |
|---|---|
| 策略 `version` 不是 1 | 400 拒绝，读回的策略仍是原值 |
| 非法级别值（`default_level: 'L9'`） | 400 拒绝 |
| 能力名不在群契约的 `shared_capabilities` 里 | 400 拒绝 |
| `min_trust` 不在 0–1（如 1.5 或 -0.1） | 400 拒绝 |
| `outbound.mode` 不是枚举值 | 400 拒绝 |
| 不存在的群读写隐私策略 | 404，`error` 为 `Group not found` |
| 写策略时没有 `privacy` 对象 | 400 拒绝 |
| 发消息不带 `content` | 400 拒绝 |
| 往不存在的频道发消息 | 404 拒绝 |

## 边界场景

| 场景 | 期望行为 |
|---|---|
| 旧群契约没有 `privacy` 段 | 读隐私策略得到默认值；原契约的 `shared_capabilities` 等字段原样可读；把隐私策略写回之后，原契约字段一个不少，且 `GET /api/groups/:id/contract` 能看到 `privacy` 段 |
| 审计不泄露原文 | 审计记录里没有消息原文：`payload_hash` 是 64 位十六进制，`entity_counts` 只计数；整条记录的序列化文本里查不到原文与敏感片段 |
| 身份证明明里有像手机号的数字串 | 18 位身份证整段只算一个 `ID_CARD`，`entity_counts` 里不出现 `PHONE` |
| 一段文本里有两个手机号 | `entity_counts` 为 `{"PHONE":2}` |
| 消息读回仍带标签 | 发完消息后 `GET /api/channels/:id/messages` 读回的那条消息带 `privacy.level`；库里迁移前的老消息（没有标签）读回不带 `privacy` 字段，不报错 |
| 旧消息兼容 | 迁移后 `messages` 表已有数据的旧消息照常读出，不缺字段 |
