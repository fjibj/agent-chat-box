---
{
  "checks": [
    { "name": "classifyLocal 与 shared classifyText 一致；redactLocal(placeholder) 编号/映射/级别正确", "unit": "local-redact-placeholder.ts" }
  ]
}
---
# 成功场景：本地分类与 placeholder 脱敏

## 操作
1. `classifyLocal('电话 13800138000 邮箱 a@b.com')` 与 shared `classifyText` 对比。
2. `redactLocal('电话 13800138000 请回电，备用 13900139000', ['PHONE'], 'placeholder')`。
3. `redactLocal('电话 13800138000 证件 320102199001011234', ['PHONE'], 'placeholder')`。
4. `redactLocal('普通文本', ['PHONE'], 'placeholder')`。

## 期望
- 本地分类结果与 shared 完全一致。
- 两个手机号 → `PHONE_1`、`PHONE_2`，`mapping` 记着占位符→原文，`level=L2`、`taint=[PHONE]`。
- 只列 PHONE 时身份证原样留着，但 `level` 仍按原文本算成 L3、`taint` 含 ID_CARD，`mapping` 只记被替换的。
- 无命中：文本原样、`redactions=[]`、`mapping={}`、`level=L1`、`taint=[]`。
