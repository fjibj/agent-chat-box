---
{
  "checks": [
    {
      "name": "多种实体取最高级别",
      "method": "POST",
      "url": "/api/privacy/classify",
      "body": {
        "text": "联系人 13800138000，邮箱 zhangsan@example.com，身份证 110101199003072316"
      },
      "expect": {
        "status": 200,
        "json": {
          "level": "L3",
          "taint": { "$any": { "$eq": "PHONE" } },
          "entity_counts": { "$eq": { "PHONE": 1, "EMAIL": 1, "ID_CARD": 1 } }
        }
      }
    }
  ]
}
---
# 成功场景：多种实体取最高级别

## 操作
1. 一段文本同时含手机号 `13800138000`、邮箱 `zhangsan@example.com`、身份证 `110101199003072316`。

## 期望
- 级别取最高：L3。
- taint 含三种类型，entity_counts 精确为 `{"PHONE": 1, "EMAIL": 1, "ID_CARD": 1}`。
