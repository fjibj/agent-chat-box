---
{
  "checks": [
    { "name": "审计页挂载即拉 /api/privacy/audit 并按记录渲染字段", "web": "audit-page-lists.test.tsx" }
  ]
}
---
# 成功场景：隐私审计页列出记录

## 操作
1. mock `/api/privacy/audit` 返回两条记录（redact + 实体 PHONE:1 + hash；allow + 空实体 + 空 hash）。
2. 另 mock 一条多实体记录（PHONE:1、ID_CARD:2）。

## 期望
- 挂载请求不带 decision 查询参数。
- 行上 `data-decision` / `data-level` 正确；行内 level / decision / reason / channel / entities（`PHONE:1`；空为 `none`）/ hash 前 8 位（空为 `-`）都对。
- 多实体用单空格连接（`PHONE:1 ID_CARD:2`）。
