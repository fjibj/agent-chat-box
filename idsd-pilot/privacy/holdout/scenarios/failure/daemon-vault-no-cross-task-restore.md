---
{
  "checks": [
    { "name": "vault：任务间还原互不串台，drop 只影响自己", "unit": "vault-isolation.ts" }
  ]
}
---
# 失败场景：还原表不跨任务串台

## 操作
1. tA 与 tB 各自 `save({ PHONE_1: 不同原文 })`。
2. 分别还原；再试没存过的 tC。
3. `drop('tA')` 后分别还原 tA、tB。

## 期望
- tA、tB 各自还原出自己的原文，绝不串台；tC 原样。
- `drop(tA)` 只清 tA，tB 不受影响。
