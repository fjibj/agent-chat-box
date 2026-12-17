---
{
  "checks": [
    { "name": "建群", "method": "POST", "url": "/api/groups", "body": { "name": "DaemonSyncErrGroup", "owner_team_id": "team-default" }, "expect": { "status": 201 }, "capture": { "groupId": "id" } },
    { "name": "syncGroupPolicy：404 / 不可达都不抛不缓存、不覆盖已有缓存", "unit": "policy-sync-errors.ts" }
  ]
}
---
# 失败场景：策略同步出错时既不抛异常也不污染缓存

## 操作
1. 建一个群（用于「已有缓存」那一段）。
2. `syncGroupPolicy(serverUrl, 'group-does-not-exist-xyz')`；`syncGroupPolicy('http://127.0.0.1:1', 'any-group')`；正常同步一次后再对不可达地址做 `force:true`。

## 期望
- 未知群 404 与不可达地址都返回 `{ ok: false, error }`，不抛异常。
- 失败结果不进缓存；已有缓存不被失败的 force 覆盖。
