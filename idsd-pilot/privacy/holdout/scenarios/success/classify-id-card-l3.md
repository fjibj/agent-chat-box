---
{
  "checks": [
    {
      "name": "含身份证号判为 L3",
      "method": "POST",
      "url": "/api/privacy/classify",
      "body": { "text": "身份证号 110101199003072316，请核对" },
      "expect": {
        "status": 200,
        "json": {
          "level": "L3",
          "taint": ["ID_CARD"],
          "entity_counts": { "$eq": { "ID_CARD": 1 } }
        },
        "bodyNotContains": ["110101199003072316"]
      }
    }
  ]
}
---
# 成功场景：身份证号分级

## 操作
1. 把一句含 18 位身份证号 `110101199003072316` 的文本送去分类。

## 期望
- 返回 L3，taint 为 `["ID_CARD"]`，entity_counts 为 `{"ID_CARD": 1}`。
- 响应里不回显身份证号原文。
