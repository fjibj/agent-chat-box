---
{
  "checks": [
    {
      "name": "只检测指定实体类型",
      "method": "POST",
      "url": "/api/privacy/classify",
      "body": {
        "text": "电话 13800138000 和邮箱 zhangsan@example.com",
        "entities": ["EMAIL"]
      },
      "expect": {
        "status": 200,
        "json": {
          "level": "L2",
          "taint": ["EMAIL"],
          "entity_counts": { "$eq": { "EMAIL": 1 } }
        }
      }
    },
    {
      "name": "不指定 entities 时全部检测",
      "method": "POST",
      "url": "/api/privacy/classify",
      "body": { "text": "电话 13800138000 和邮箱 zhangsan@example.com" },
      "expect": {
        "status": 200,
        "json": {
          "level": "L2",
          "entity_counts": { "$eq": { "PHONE": 1, "EMAIL": 1 } }
        }
      }
    }
  ]
}
---
# 边界场景：`entities` 过滤参数

## 操作
1. 分类一段同时含手机号与邮箱的文本，但 `entities` 只传 `["EMAIL"]`。
2. 同一段文本不传 `entities` 再分类一次。

## 期望
- 传了 `entities` 只检测这些类型：只命中 EMAIL。
- 省略 `entities` 则全部检测：PHONE 和 EMAIL 各 1。
