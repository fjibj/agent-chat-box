---
{
  "checks": [
    {
      "name": "两个手机号计数为 2",
      "method": "POST",
      "url": "/api/privacy/classify",
      "body": { "text": "备用联系人 13800138000，紧急联系 13900139000" },
      "expect": {
        "status": 200,
        "json": {
          "level": "L2",
          "taint": ["PHONE"],
          "entity_counts": { "$eq": { "PHONE": 2 } }
        }
      }
    }
  ]
}
---
# 边界场景：同类实体多次命中要计数

## 操作
1. 分类含两个手机号 `13800138000` 和 `13900139000` 的文本。

## 期望
- 级别仍是 L2；taint 只有一项 `PHONE`（去重）；entity_counts 精确等于 `{"PHONE": 2}`。
