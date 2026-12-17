# 期望：切片 9 —— `capability_levels` 编辑

> 观察面：`holdout/web` 组件测试（渲染 `GroupsPage`，mock fetch 按 URL 返回）。

## 成功场景

| 场景 | 期望行为 |
|---|---|
| 回填 + 编辑 + 新增后保存 | GET 策略带 `capability_levels:[{name:'code',max_level:'L2',min_trust:0.5}]` → 展开后 `privacy-capability-name-0` 值 `code`、`privacy-capability-level-0` 值 `L2`、`privacy-capability-trust-0` 值 `0.5`；把 trust 改成 `0.8`；点 `privacy-capability-add` 出现第 2 行（默认 `L1`/`0.5`），填 name `review`、level `L3`、trust `0.9`；保存 → PUT body `privacy.capability_levels` 为 `[{name:'code',max_level:'L2',min_trust:0.8},{name:'review',max_level:'L3',min_trust:0.9}]` 且其余字段原样 |
| 删除一行后保存 | GET 策略带两行（`code`、`review`）→ 展开点 `privacy-capability-remove-0` → 只剩一行且 `privacy-capability-name-0` 值 `review`（下标前移）→ 保存 → PUT body `capability_levels` 只有 `review` 一行 |

## 边界场景

| 场景 | 期望行为 |
|---|---|
| 空名丢弃 + 越界夹紧 + 空信任归 0 | 加两行：第一行 name 留空、trust `0.5`；第二行 name `review`、trust 清空 → 保存 → `capability_levels` 只剩 `review` 且 `min_trust: 0`。另把一行 trust 设成 `5`（超过 1）→ 夹成 `1` |
| 无 capability_levels 时保存为空数组 | GET 策略 `capability_levels: []` → 展开后 `privacy-capability-name-0` 不存在；点 `privacy-capability-add` 但不填 name → 保存 → PUT body `capability_levels: []`，其余字段与加载时一致 |
