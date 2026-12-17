---
{
  "checks": [
    {
      "name": "含手机号判为 L2",
      "method": "POST",
      "url": "/api/privacy/classify",
      "body": { "text": "客户电话是 13800138000，请尽快联系" },
      "expect": {
        "status": 200,
        "json": {
          "level": "L2",
          "taint": ["PHONE"],
          "entity_counts": { "$eq": { "PHONE": 1 } }
        },
        "bodyNotContains": ["13800138000"]
      }
    }
  ]
}
---
# 成功场景：手机号分级

## 操作
1. 把一句含中国大陆手机号 `13800138000` 的文本送去分类。

## 期望
- 返回 L2，taint 为 `["PHONE"]`，entity_counts 为 `{"PHONE": 1}`。
- 响应里不回显命中的原文片段（不能出现 `13800138000`）。
