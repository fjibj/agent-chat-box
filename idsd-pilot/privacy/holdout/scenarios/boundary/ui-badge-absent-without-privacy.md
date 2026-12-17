---
{
  "checks": [
    { "name": "没有 privacy 标签 / system 消息 / 未 redacted：不出现徽标或 redacted 标", "web": "badge-absent-without-privacy.test.tsx" }
  ]
}
---
# 边界场景：无标签不显示徽标

## 操作
1. human 气泡不传 `privacy`；agent 气泡不传 `privacy`；system 消息传了 `privacy`。
2. 单独渲染 `<PrivacyBadge level="L1" />` 不传 `redacted`。

## 期望
- 前两者 DOM 里没有 `privacy-badge`；system 消息也不渲染徽标。
- `PrivacyBadge` 只有徽标、没有 `privacy-redacted`。
