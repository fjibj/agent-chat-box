---
{
  "checks": [
    {
      "name": "身份证里的数字串不会被当成手机号",
      "method": "POST",
      "url": "/api/privacy/classify",
      "body": { "text": "身份证 110101199003072316" },
      "expect": {
        "status": 200,
        "json": {
          "level": "L3",
          "taint": ["ID_CARD"],
          "entity_counts": { "$eq": { "ID_CARD": 1 } }
        }
      }
    }
  ]
}
---
# 边界场景：18 位身份证里的片段不能算成手机号

## 操作
1. 分类只含 18 位身份证号 `110101199003072316` 的文本。

## 期望
- 整段只算一个 `ID_CARD`：entity_counts 精确等于 `{"ID_CARD": 1}`，taint 精确等于 `["ID_CARD"]`。
- 同一批字符不能重复算给另一个实体（身份证中间的 `1990030723…` 看着像手机号，但已被 ID_CARD 占用）。
