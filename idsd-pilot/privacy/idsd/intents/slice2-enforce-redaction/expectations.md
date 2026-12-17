# 期望：切片 2 —— enforce：拦截与脱敏

## 成功场景

| 场景 | 期望行为 |
|---|---|
| enforce 下消息级别没超限 | 群的 `max_inbound_level=L3`，发一条带手机号的消息 → 201，内容原样，`privacy.redacted=false`，审计 `decision=allow` |
| enforce 下超限且允许脱敏（placeholder） | `max_inbound_level=L1`、`auto_redact=true`、`entities=["PHONE"]`，发一条只含手机号的消息 → 201；`content` 里是 `PHONE_1` 而不是手机号；`privacy.redacted=true`、`redactions=[{"placeholder":"PHONE_1","type":"PHONE"}]`；审计 `decision=redact`、`reason=redacted_to_fit` |
| 两个同类型实体 | 一条消息里两个手机号 → 占位符分别是 `PHONE_1`、`PHONE_2`；两个都在 `redactions` 里 |
| hash 模式 | `outbound.mode=hash` → 占位符形如 `PHONE_<8 位十六进制>`，且 content 里不出现手机号原文 |
| drop 模式 | `outbound.mode=drop` → 手机号被删掉，前后文本还在、别的文本原样 |
| 只能脱敏部分实体 | `entities=["PHONE"]` 的消息里同时有手机号和身份证（`auto_redact=true`，`max_inbound_level=L1`）→ 手机号能脱、身份证脱不掉 → 403 deny |
| 拒绝后再脱敏的说法不成立 | 上一条被拒的消息：`messages` 表里没有它（频道消息列表为空） |
| 审计能看到 deny | `GET /api/privacy/audit?decision=deny` 能查到那条被拒记录，reason 为 `level_exceeds_max_inbound` |

## 失败场景

| 场景 | 期望行为 |
|---|---|
| enforce 下超限但不允许脱敏 | `auto_redact=false`，发带手机号的消息 → 403，`code=PRIVACY_DENIED`，带 `audit_id`；error 里不出现手机号；消息不落库 |
| 被拒消息不产生广播/落库 | 403 之后读频道消息 → 空；审计里是 deny |
| 原级别高于 max_inbound 且无法降低 | 已是 L3 的文本（身份证）就算脱敏手机号也还是 L3 → 403 |
| 非法 PRIVACY_MODE 值 | 设成 `PRIVACY_MODE=bogus` 时按 observe 处理：不拦不改，decision=allow、reason=observe |

## 边界场景

| 场景 | 期望行为 |
|---|---|
| PRIVACY_MODE=off | 发带身份证号的消息 → 201，消息没有 `privacy` 字段，审计为空 |
| observe 回退 | 不设 PRIVACY_MODE（默认 observe）时的行为与切片 1 完全一致：超限也只记不拦 |
| 脱敏后正好达标 | 脱敏后重新分类得到 L1（≤ max_inbound L1）→ 放行；`privacy.level` 还是原级别 L2/L3（记录的是原始分级） |
| redactions 与文本一致 | `redactions` 里每个 placeholder 都出现在脱敏后的 content 里；原事实体片段一个都不出现 |
| 老消息/别的频道不受影响 | 默认频道在 enforce 下按默认策略（default_level L1、max_inbound_level L1）走同一套判定 |
| 脱敏后的消息读回 | `GET /api/channels/:id/messages` 读回的是脱敏后的 content，且带 `privacy.redacted=true` |
