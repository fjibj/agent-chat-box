---
{
  "checks": [
    { "name": "redactLocal：hash / drop 写法与 entities 过滤", "unit": "local-redact-modes.ts" }
  ]
}
---
# 成功场景：本地脱敏的 hash / drop 模式与实体过滤

## 操作
1. `redactLocal('电话 13800138000', ['PHONE'], 'hash')`，与手工算的 sha256 前 8 位对比。
2. `redactLocal('联系人 13800138000 请回电', ['PHONE'], 'drop')`。
3. `redactLocal('邮箱 a@b.com 电话 13800138000', ['PHONE'], 'placeholder')`。

## 期望
- hash：占位符 `PHONE_<8 位 hex>`，`redactions`/`mapping` 一致。
- drop：片段被删掉（前后文本还在），`mapping={}`、`redactions=[{placeholder:'', type:'PHONE'}]`，`level` 仍是原文本的 L2。
- entities 只列 PHONE 时邮箱不替换，文本里只有手机号变 `PHONE_1`。
