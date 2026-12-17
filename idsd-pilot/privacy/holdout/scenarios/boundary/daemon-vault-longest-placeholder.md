---
{
  "checks": [
    { "name": "vault：PHONE_10 不被 PHONE_1 截胡，重复出现都还原对", "unit": "vault-longest-placeholder.ts" }
  ]
}
---
# 边界场景：占位符前缀冲突时更长者优先

## 操作
1. `save('t1', { PHONE_1: '13800138000', PHONE_10: '13100131000' })`。
2. `restore('t1', 'PHONE_10 和 PHONE_1 和 PHONE_10')`。

## 期望
- 还原成 `13100131000 和 13800138000 和 13100131000`——`PHONE_10` 不能被 `PHONE_1` 截胡。
