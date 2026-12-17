---
{
  "env": { "PRIVACY_MODE": "enforce" },
  "checks": [
    { "name": "创建 A 队", "method": "POST", "url": "/api/teams", "body": { "name": "GateTeamA", "user_id": "user-a" }, "expect": { "status": 201 }, "capture": { "teamA": "id" } },
    { "name": "创建 B 队", "method": "POST", "url": "/api/teams", "body": { "name": "GateTeamB", "user_id": "user-b" }, "expect": { "status": 201 }, "capture": { "teamB": "id" } },
    { "name": "创建机器", "method": "POST", "url": "/api/machines", "body": { "name": "GateMachineB" }, "expect": { "status": 201 }, "capture": { "machineId": "id" } },
    { "name": "创建 B 队 agent", "method": "POST", "url": "/api/agents", "body": { "machineId": "{{machineId}}", "name": "GateAgentB", "runtime": "claude", "capabilities": ["code", "review"] }, "expect": { "status": 201 }, "capture": { "agentId": "id" } },
    { "name": "把 agent 归到 B 队", "method": "PATCH", "url": "/api/agents/{{agentId}}", "body": { "team_id": "{{teamB}}" }, "expect": { "status": 200 } },
    { "name": "创建群", "method": "POST", "url": "/api/groups", "body": { "name": "GateDenyGroup", "owner_team_id": "{{teamA}}" }, "expect": { "status": 201 }, "capture": { "groupId": "id" } },
    { "name": "生成邀请码", "method": "POST", "url": "/api/groups/{{groupId}}/invite", "body": {}, "expect": { "status": 200 }, "capture": { "inviteCode": "invite_code" } },
    { "name": "B 队加入群", "method": "POST", "url": "/api/groups/join", "body": { "invite_code": "{{inviteCode}}", "team_id": "{{teamB}}" }, "expect": { "status": 200 } },
    { "name": "契约：自动授权 + trust_threshold 0", "method": "PATCH", "url": "/api/groups/{{groupId}}/contract", "body": { "contract": { "shared_capabilities": ["code", "review", "test"], "resource_quota": { "max_tasks_per_hour": 10, "max_retry_per_task": 3 }, "authorization": "auto", "trust_threshold": 0, "visibility": { "task_input": true, "task_output": true, "internal_log": false } } }, "expect": { "status": 200 } },
    { "name": "隐私门槛：code 能力 L1 / min_trust 0", "method": "PUT", "url": "/api/groups/{{groupId}}/privacy", "body": { "privacy": { "capability_levels": [{ "name": "code", "max_level": "L1", "min_trust": 0 }] } }, "expect": { "status": 200 } },
    { "name": "发布任务：描述带手机号（L2）", "method": "POST", "url": "/api/groups/{{groupId}}/tasks", "body": { "title": "回电客户", "description": "客户电话 13800138000", "source_team_id": "{{teamA}}", "creator_id": "user-a", "required_capabilities": ["code"] }, "expect": { "status": 201 }, "capture": { "taskId": "id" } },
    { "name": "L2 超过能力上限 L1 → 403 PRIVACY_DENIED", "method": "POST", "url": "/api/tasks/{{taskId}}/group-claim", "body": { "agent_id": "{{agentId}}", "team_id": "{{teamB}}" }, "expect": { "status": 403, "json": { "error": "Task blocked by privacy policy", "code": "PRIVACY_DENIED", "audit_id": { "$exists": true } }, "bodyNotContains": ["13800138000"] }, "capture": { "auditId": "audit_id" } },
    { "name": "任务仍是 pending", "method": "GET", "url": "/api/tasks/{{taskId}}", "expect": { "status": 200, "json": { "status": "pending" } } },
    { "name": "没有创建授权请求", "method": "GET", "url": "/api/authorizations/pending", "expect": { "status": 200, "json": { "$length": 0 } } },
    { "name": "审计一条 deny，detail 对得上", "method": "GET", "url": "/api/privacy/audit?group_id={{groupId}}&channel=task", "expect": { "status": 200, "json": { "records": [{ "id": "{{auditId}}", "decision": "deny", "reason": "capability_level_exceeded", "level": "L2", "task_id": "{{taskId}}", "actor_id": "{{agentId}}", "actor_team_id": "{{teamB}}", "channel": "task", "entity_counts": { "$eq": { "PHONE": 1 } }, "payload_hash": { "$matches": "^[0-9a-f]{64}$" } }] } } }
  ]
}
---
# 失败场景：任务级别超过能力的 max_level → 拒绝

## 操作
1. 建 A、B 两队和 B 队 agent；建群（A 队 owner），邀请 B 队入群。
2. 契约 `authorization=auto`、`trust_threshold=0`；隐私门槛 `capability_levels=[{name:'code', max_level:'L1', min_trust:0}]`。
3. 发布要求 `code` 能力、描述里带手机号（L2）的任务，B 队来领。

## 期望
- 403 `{error:'Task blocked by privacy policy', code:'PRIVACY_DENIED', audit_id}`，响应里找不到手机号原文。
- 任务仍是 `pending`；`GET /api/authorizations/pending` 为空（没创建授权请求）。
- 审计一条 deny：reason=capability_level_exceeded、level=L2、entity_counts={"PHONE":1}、task_id/actor_id/actor_team_id/payload_hash 都对得上。
