---
{
  "checks": [
    { "name": "消息气泡按级别显示徽标（L1 灰 / L2 黄 / L3 红），redacted 带标记", "web": "privacy-badge-levels.test.tsx" }
  ]
}
---
# 成功场景：消息级别徽标

## 操作
1. 渲染 `MessageBubble`，传入 `privacy` 标签（L1 / L2 / L3，以及 L2 + redacted），human 与 agent 两种气泡。

## 期望
- 徽标文本就是级别本身，`data-level` 一致，颜色 token 对应：L1 `bg-gray-600`、L2 `bg-yellow-600`、L3 `bg-red-600`。
- `redacted: true` 时多出 `privacy-redacted`（文本含 redacted）；`false` 时没有。
- agent 气泡的 `BOT` 标旁同样有徽标。
