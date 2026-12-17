---
{
  "checks": [
    {
      "name": "群隐私面板回填并编辑/新增 capability_levels 后保存",
      "web": "groups-capability-levels-edit.test.tsx"
    }
  ]
}
---
# 成功场景：capability_levels 回填、编辑、新增后保存

## 操作
1. 渲染 GroupsPage，选群，展开 Privacy 面板（GET 策略带一行 `code L2 0.5`）。
2. 把 trust 改成 0.8；点 `Add Capability` 填 `review / L3 / 0.9`；点 `Save Privacy`。

## 期望
- 初始行回显 `code` / `L2` / `0.5`；新增行默认 `L1` / `0.5`。
- PUT body 的 `privacy.capability_levels` 为两行编辑后的值，其余字段（default_level / max_inbound_level / outbound）保持原样。
