# 期望：切片 4 —— Daemon 本地脱敏 + vault

> 观察面是 `packages/daemon/src/privacy/` 的导出（vault / local-classify / local-redact / policy-sync / guard），策略同步与 server 的 HTTP 接口对打。

## 成功场景

| 场景 | 期望行为 |
|---|---|
| vault 存与还原 | `save(t1, {PHONE_1, ID_CARD_1})` 后 `has(t1)=true`、`has(t2)=false`；`restore(t1, '联系 PHONE_1，证件 ID_CARD_1')` 换回原文；没映射的占位符（`PERSON_1`）留着；同一占位符多次出现全部换掉；没存过的任务原样返回 |
| vault 合并与清除 | 对同一任务第二次 `save` 合并新键；重复的占位符保留先写入的原文；`drop(t1)` 后 `has(t1)=false`、`restore` 原样返回，之后可以重新 `save` |
| 本地分类 | `classifyLocal` 与 shared `classifyText` 结果一致（手机号+邮箱：L2、taint 含 PHONE/EMAIL、计数对） |
| 本地脱敏（placeholder） | 两个手机号 → `PHONE_1`、`PHONE_2`，`redactions` 按出现顺序，`mapping` 记着占位符→原文，`level=L2`、`taint=[PHONE]`；只列了 PHONE 时身份证不替换但 `level` 仍是 L3、`taint` 含 ID_CARD；无命中原样且 `mapping={}` |
| 本地脱敏（hash / drop） | `hash`：占位符 `PHONE_<sha256(原文) 前 8 位>`，`mapping` 有对应；`drop`：片段被删、`mapping` 不含空占位符 |
| enforce 下脱敏→入 vault→还原→任务结束清掉 | 策略 `auto_redact=true, entities=['PHONE'], mode='placeholder'`：`prepareOutbound` 文本变 `电话 PHONE_1 请回电`、`privacy={level:L2, taint:['PHONE'], redacted:true, redactions:[{placeholder:'PHONE_1',type:'PHONE'}], policyId:传进来的}`；`restoreInbound(taskId, '请回电 PHONE_1')` 换回手机号；`finishTask(taskId)` 后 vault 没有这个任务、还原原样返回；不带 taskId 的调用不建映射；没传 policyId 时为 `'default'` |
| 策略同步走真 HTTP 并缓存 | 先 `PUT /api/groups/:id/privacy` 设好策略；`syncGroupPolicy(serverUrl, groupId)` 拿到与设置一致的策略（含默认值填充），`getCachedGroupPolicy` 拿到同一份；server 端改策略后，不带 force 的调用仍返回缓存旧值；`force: true` 拿到新值；`ws://` 形式的地址也能同步 |

## 失败场景

| 场景 | 期望行为 |
|---|---|
| 还原表不跨任务串台 | tA 与 tB 各自 `PHONE_1` 指向不同原文，各自还原各自；没存过的任务原样；`drop(tA)` 不影响 tB |
| enforce 拿不到策略 → 闭门 | `policy=null` 时 `prepareOutbound` 返回 `blocked=true`、`reason='policy_unavailable'`、不带 `privacy`、不写 vault |
| 策略同步出错不抛不污染缓存 | 未知群 → `{ok:false, error}` 且不缓存；不可达地址（`http://127.0.0.1:1`）→ `{ok:false, error}`；已有缓存的任务在 force 同步失败后缓存仍是旧值 |

## 边界场景

| 场景 | 期望行为 |
|---|---|
| observe 不改写不落 vault | 不设 `PRIVACY_MODE`：文本原样、`privacy.redacted=false` 且带 level/taint/policyId、vault 没写；`policy=null` 时按默认策略算（普通文本 L1） |
| off 完全旁路 | `PRIVACY_MODE=off`：`prepareOutbound` 只返回 `{content: 原文}`，没有 `privacy`、不 blocked、不写 vault；即使 `policy=null` 也不 blocked |
| 非法模式值按 observe | `PRIVACY_MODE=bogus` → 行为同 observe（文本不改、标签 redacted=false） |
| enforce 但不允许自动脱敏 | `auto_redact=false`：不 blocked、文本原样、`privacy.redacted=false`、vault 没写 |
| 占位符前缀冲突 | vault 里同时有 `PHONE_1` 与 `PHONE_10`：`PHONE_10` 必须还原成它自己的原文，不能被 `PHONE_1` 截胡；重复出现也都换对 |
