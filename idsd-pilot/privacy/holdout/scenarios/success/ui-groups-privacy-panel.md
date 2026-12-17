---
{
  "checks": [
    { "name": "群隐私面板默认折叠 → 展开加载 → 编辑保存且保留其它字段", "web": "groups-privacy-panel.test.tsx" }
  ]
}
---
# 成功场景：群隐私面板加载与保存

## 操作
1. 渲染 `GroupsPage`，选群 Alpha；面板未展开时断言页面只有一个 combobox、没有隐私请求。
2. 点 `Privacy` 折叠按钮 → `GET /api/groups/g-1/privacy` → 控件回显策略（default L2、max inbound L3、auto_redact 勾选、mode hash）。
3. 改 default → L3、取消 auto_redact、mode → drop，点 `Save Privacy`。

## 期望
- 折叠时不多出 `<select>`、不多发请求（现有 `getByRole('combobox')` 仍唯一）。
- 展开只发一次 GET；保存发 `PUT /api/groups/g-1/privacy`，body 的隐私字段是新值，`outbound.entities`、`logging`、`capability_levels`、`model_tier` 等原样保留；状态行出现 `Privacy saved`。
