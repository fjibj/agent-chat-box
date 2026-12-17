---
{
  "checks": [
    { "name": "MessageList 把历史消息与 WS message.new 里的 privacy 透传给气泡", "web": "message-list-privacy.test.tsx" }
  ]
}
---
# 成功场景：消息列表透传隐私标签

## 操作
1. mock 历史接口返回两条消息：一条带 `privacy`（L3、redacted）、一条不带。
2. 另一例由 WS `message.new` 推来一条带 `privacy`（L2、未脱敏）的消息。

## 期望
- 历史带标签的那条气泡有 `privacy-badge`（L3、红）与 `privacy-redacted`；不带标签的那条没有徽标。
- WS 推来的消息气泡有 L2 黄徽标，没有 redacted 标记。
