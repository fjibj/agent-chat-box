---
{
  "checks": [
    { "name": "建群", "method": "POST", "url": "/api/groups", "body": { "name": "DaemonSyncGroup", "owner_team_id": "team-default" }, "expect": { "status": 201 }, "capture": { "groupId": "id" } },
    { "name": "设置群隐私策略（供同步）", "method": "PUT", "url": "/api/groups/{{groupId}}/privacy", "body": { "privacy": { "default_level": "L2", "max_inbound_level": "L3", "outbound": { "auto_redact": true, "entities": ["PHONE", "EMAIL"], "mode": "hash" }, "capability_levels": [{ "name": "code", "max_level": "L1", "min_trust": 0.5 }] } }, "expect": { "status": 200 } },
    { "name": "syncGroupPolicy 走真 HTTP：拉取 / 缓存 / force 刷新 / ws 地址转换", "unit": "policy-sync-fetch-cache.ts" }
  ]
}
---
# 成功场景：daemon 从 server 拉取群隐私策略并缓存

## 操作
1. 通过 server 建群并 `PUT /api/groups/:id/privacy` 设好策略（L2 默认、L3 上限、auto_redact + hash，capability_levels 一条）。
2. `syncGroupPolicy(serverUrl, groupId)` → 拿到策略、写入缓存；server 端改成 `mode=drop` 后不带 force 再同步一次；再带 `force:true`；再把地址换成 `ws://…/` 形式同步一次。

## 期望
- 首次同步拿到的策略与设置一致（默认值已填充），`getCachedGroupPolicy` 与返回的策略相同。
- 非 force 命中缓存返回旧值（hash）；force 拿到新值（drop）。
- `ws://` 地址自动转成 http 并同步成功。
