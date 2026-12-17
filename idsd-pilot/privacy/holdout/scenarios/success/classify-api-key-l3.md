---
{
  "checks": [
    {
      "name": "含 API Key 判为 L3",
      "method": "POST",
      "url": "/api/privacy/classify",
      "body": { "text": "配置里的密钥 sk_abcdefghijklmnopqrstuvwx 记得轮换" },
      "expect": {
        "status": 200,
        "json": {
          "level": "L3",
          "taint": ["API_KEY"],
          "entity_counts": { "$eq": { "API_KEY": 1 } }
        },
        "bodyNotContains": ["sk_abcdefghijklmnopqrstuvwx"]
      }
    }
  ]
}
---
# 成功场景：API Key 分级

## 操作
1. 把一句含 `sk_abcdefghijklmnopqrstuvwx`（`sk_` + 24 位字母）的文本送去分类。

## 期望
- 返回 L3，taint 为 `["API_KEY"]`，entity_counts 为 `{"API_KEY": 1}`。
- 响应里不回显密钥原文。
