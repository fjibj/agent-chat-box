---
{
  "checks": [
    {
      "name": "删除一行 capability 后下标前移并保存",
      "web": "groups-capability-levels-remove.test.tsx"
    }
  ]
}
---
# 成功场景：删除 capability 行

## 操作
1. GET 策略带 `code`、`review` 两行。
2. 点 `privacy-capability-remove-0`。
3. 保存。

## 期望
- 删后只剩一行且 `privacy-capability-name-0` 为 `review`（L3 / 0.8）。
- PUT body `capability_levels` 只有 `review` 一行。
