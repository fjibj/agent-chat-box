---
{
  "checks": [
    {
      "name": "普通文本判为 L1",
      "method": "POST",
      "url": "/api/privacy/classify",
      "body": { "text": "今天天气不错，会议改到下午三点" },
      "expect": {
        "status": 200,
        "json": { "level": "L1", "taint": [], "entity_counts": { "$eq": {} } }
      }
    }
  ]
}
---
# 成功场景：普通文本分级

## 操作
1. 把一句不含任何敏感实体的普通文本送去分类。

## 期望
- 返回 L1，taint 为空数组，entity_counts 为空对象。
