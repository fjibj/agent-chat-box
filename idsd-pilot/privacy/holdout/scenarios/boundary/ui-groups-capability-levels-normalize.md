---
{
  "checks": [
    {
      "name": "空名丢弃、min_trust 夹到 [0,1]、清空归 0",
      "web": "groups-capability-levels-normalize.test.tsx"
    }
  ]
}
---
# 边界场景：capability_levels 保存归一化

## 操作
1. 策略带 `code` 一行；trust 改成 5。
2. 新增一行不填 name；再新增一行填 `ops` 并清空 trust。
3. 保存。

## 期望
- PUT body `capability_levels` 只剩两行：`code` 的 `min_trust: 1`，`ops` 的 `min_trust: 0`（`L1`）；空名行被丢弃。
