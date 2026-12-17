---
{
  "checks": [
    {
      "name": "含银行卡号判为 L3",
      "method": "POST",
      "url": "/api/privacy/classify",
      "body": { "text": "卡号：6222021234567890123" },
      "expect": {
        "status": 200,
        "json": {
          "level": "L3",
          "taint": ["BANK_CARD"],
          "entity_counts": { "$eq": { "BANK_CARD": 1 } }
        },
        "bodyNotContains": ["6222021234567890123"]
      }
    }
  ]
}
---
# 成功场景：银行卡号分级

## 操作
1. 把一句含 19 位卡号 `6222021234567890123` 的文本送去分类。

## 期望
- 返回 L3，taint 为 `["BANK_CARD"]`，entity_counts 为 `{"BANK_CARD": 1}`。
- 响应里不回显卡号原文。
