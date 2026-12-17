---
{
  "checks": [
    { "name": "保存隐私收到 400 → 状态行提示失败，已改的值不丢", "web": "groups-privacy-save-failure.test.tsx" }
  ]
}
---
# 边界场景：群隐私保存失败有提示

## 操作
1. 展开群隐私面板，把 default level 改成 L3，点 `Save Privacy`；mock 的 PUT 返回 400。

## 期望
- 状态行文本含 `Failed to save privacy`；下拉框仍是 L3（没有被重置），页面不崩。
