---
{
  "checks": [
    {
      "name": "含邮箱判为 L2",
      "method": "POST",
      "url": "/api/privacy/classify",
      "body": { "text": "有问题发 zhangsan@example.com" },
      "expect": {
        "status": 200,
        "json": { "level": "L2", "taint": ["EMAIL"], "entity_counts": { "$eq": { "EMAIL": 1 } } },
        "bodyNotContains": ["zhangsan@example.com"]
      }
    }
  ]
}
---
# 成功场景：邮箱分级

## 操作
1. 把一句含邮箱 `zhangsan@example.com` 的文本送去分类。

## 期望
- 返回 L2，taint 为 `["EMAIL"]`，entity_counts 为 `{"EMAIL": 1}`。
- 响应里不回显邮箱原文。
