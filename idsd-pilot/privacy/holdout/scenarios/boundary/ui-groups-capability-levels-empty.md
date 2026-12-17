---
{
  "checks": [
    {
      "name": "空 capability_levels 渲染无行，保存空数组",
      "web": "groups-capability-levels-empty.test.tsx"
    }
  ]
}
---
# 边界场景：capability_levels 为空

## 操作
1. GET 策略 `capability_levels: []`，展开面板。
2. 确认没有行；点 `Add Capability` 但不填 name；保存。

## 期望
- 展开后 `privacy-capability-name-0` 不存在；点新增后出现空行。
- PUT body `capability_levels: []`，其余字段保持原样。
