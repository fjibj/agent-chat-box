# 意图：切片 2 —— enforce：拦截与脱敏

## 目标

在切片 1 的观测闭环之上打开开关：`PRIVACY_MODE=enforce` 时隐私网关真的开始动作——消息级别超过所在群允许的 `max_inbound_level`，就按契约 `outbound` 规则自动脱敏后放行；脱不干净或契约不允许脱敏就拒绝。每条决策（allow / redact / deny）都进审计，消息上留下脱敏后的内容与 redactions 清单。

## 约束

- **模式在每次发送时读取** `process.env.PRIVACY_MODE`（不得在模块加载时缓存）：`off` | `observe` | `enforce`，未设置或非法值按 `observe`。
- **enforce 的判定顺序**（消息出站，群契约的 `privacy` 段）：
  1. 算级别 `level = maxLevel(contract.default_level, 检测级别)`（与切片 1 同）。
  2. `LEVEL_ORDER[level] <= LEVEL_ORDER[max_inbound_level]` → **allow**，内容原样。
  3. 超限 且 `outbound.auto_redact === true` → 只对 `outbound.entities` 列出的实体类型做脱敏；对脱敏后的文本重新分类得 `levelAfter`；若 `levelAfter <= max_inbound_level` → **redact** 放行；否则 → **deny**。
  4. 超限 且 `auto_redact === false` → **deny**。
- **脱敏写法**（命中区间不重叠、长实体优先，与分类一致）：
  - `placeholder`：`<TYPE>_<n>`，同类型按出现顺序从 1 递增（`PHONE_1`、`PHONE_2`、`ID_CARD_1`）。
  - `hash`：`<TYPE>_<sha256(命中原文) 的前 8 位小写十六进制>`（如 `PHONE_3f2a1b0c`）。
  - `drop`：删掉命中片段（替换为空字符串，其余文本不动）。
- **redact 放行**：HTTP 201；`message.content` 是脱敏后的文本；`message.privacy = { level（原级别）, taint, redacted: true, redactions: [{ placeholder, type }], policyId }`；审计 `decision='redact'`、`reason='redacted_to_fit'`、`level` 为原级别、`entity_counts` 为原内容计数、`payload_hash` 为原内容 sha256。
- **deny**：HTTP 403，body `{ error: 'Message blocked by privacy policy', code: 'PRIVACY_DENIED', audit_id }`；消息**不落库、不广播**；审计 `decision='deny'`、`reason='level_exceeds_max_inbound'`。
- **observe 语义不变**：只记不拦、不改写（切片 1 行为）。`off` 继续完全旁路（不打标签、不写审计）。
- 审计 `decision` 现在有 `allow` / `redact` / `deny` 三种，`GET /api/privacy/audit?decision=` 过滤照常生效。
- 发一条消息同时发 WS 事件 `privacy.decision`：`{ auditId, decision, level, channel: 'chat' }`（广播到该频道）。
- 响应体里不得回显被脱敏的原文（如 403 的 error 里不带原文）。
- **不做**：跨团队审批/信任门槛（切片 3）、联邦/域级匹配、daemon vault、UI。

## 失败条件

- 默认（observe）或不设 `PRIVACY_MODE` 时，行为与切片 1 有任何不同（拦截/改写/decision 变了）。
- enforce 下脱敏后的文本里仍能找到被列出的实体，却仍然 201 放行。
- deny 的消息仍写进了 `messages` 表或仍被广播。
- `redactions` 清单与脱敏后的文本对不上（清单里的占位符在 content 里找不到）。
- 脱敏后的文本里出现原事实体片段（例如占位符写错、只替换了部分字符）。
- `PRIVACY_MODE=off` 时仍写审计或给消息打标签。
- 现有切片 1 的 29 个场景 + slice0 回归有任何一条回归失败。
- 新增 npm 依赖。
