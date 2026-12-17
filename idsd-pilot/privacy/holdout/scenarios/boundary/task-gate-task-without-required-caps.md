---
{
  "env": { "PRIVACY_MODE": "enforce" },
  "checks": [
    { "name": "创建 A 队", "method": "POST", "url": "/api/teams", "body": { "name": "GateTeamA", "user_id": "user-a" }, "expect": { "status": 201 }, "capture": { "teamA": "id" } },
    { "name": "创建 B 队", "method": "POST", "url": "/api/teams", "body": { "name": "GateTeamB", "user_id": "user-b" }, "expect": { "status": 201 }, "capture": { "teamB": "id" } },
    { "name": "创建机器", "method": "POST", "url": "/api/machines", "body": { "name": "GateMachineB" }, "expect": { "status": 201 }, "capture": { "machineId": "id" } },
    { "name": "创建 B 队 agent", "method": "POST", "url": "/api/agents", "body": { "machineId": "{{machineId}}", "name": "GateAgentB", "runtime": "claude", "capabilities": ["code", "review"] }, "expect": { "status": 201 }, "capture": { "agentId": "id" } },
    { "name": "把 agent 归到 B 队", "method": "PATCH", "url": "/api/agents/{{agentId}}", "body": { "team_id": "{{teamB}}" }, "expect": { "status": 200 } },
    { "name": "创建群", "method": "POST", "url": "/api/groups", "body": { "name": "GateNoReqCapsGroup", "owner_team_id": "{{teamA}}" }, "expect": { "status": 201 }, "capture": { "groupId": "id" } },
    { "name": "生成邀请码", "method": "POST", "url": "/api/groups/{{groupId}}/invite", "body": {}, "expect": { "status": 200 }, "capture": { "inviteCode": "invite_code" } },
    { "name": "B 队加入群", "method": "POST", "url": "/api/groups/join", "body": { "invite_code": "{{inviteCode}}", "team_id": "{{teamB}}" }, "expect": { "status": 200 } },
    { "name": "契约：自动授权 + trust_threshold 0", "method": "PATCH", "url": "/api/groups/{{groupId}}/contract", "body": { "contract": { "shared_capabilities": ["code", "review", "test"], "resource_quota": { "max_tasks_per_hour": 10, "max_retry_per_task": 3 }, "authorization": "auto", "trust_threshold": 0, "visibility": { "task_input": true, "task_output": true, "internal_log": false } } }, "expect": { "status": 200 } },
    { "name": "门槛：code L1 / min_trust 1", "method": "PUT", "url": "/api/groups/{{groupId}}/privacy", "body": { "privacy": { "capability_levels": [{ "name": "code", "max_level": "L1", "min_trust": 1 }] } }, "expect": { "status": 200 } },
    { "name": "发布不带 required_capabilities 的任务（描述带手机号也无妨）", "method": "POST", "url": "/api/groups/{{groupId}}/tasks", "body": { "title": "普通任务", "description": "电话 13800138000", "source_team_id": "{{teamA}}", "creator_id": "user-a" }, "expect": { "status": 201 }, "capture": { "taskId": "id" } },
    { "name": "任务没写 required_capabilities → 不被门槛覆盖，照旧自动批准", "method": "POST", "url": "/api/tasks/{{taskId}}/group-claim", "body": { "agent_id": "{{agentId}}", "team_id": "{{teamB}}" }, "expect": { "status": 200, "json": { "success": true, "status": "claimed", "auto_approved": true }, "bodyNotContains": ["privacy"] } },
    { "name": "没有 task 审计记录", "method": "GET", "url": "/api/privacy/audit?group_id={{groupId}}&channel=task", "expect": { "status": 200, "json": { "records": { "$length": 0 } } } }
  ]
}
---
# 边界场景：任务没有 required_capabilities → 不被门槛覆盖

## 操作
1. 建 A、B 两队和 B 队 agent；建群（A 队 owner），邀请 B 队入群；契约 auto、`trust_threshold=0`。
2. 门槛 `code{max_level:L1, min_trust:1}`。
3. enforce 下发布一个没有 `required_capabilities`、描述里带手机号（L2）的任务，B 队来领。

## 期望
- 门槛按「能力」挂，任务没要求被覆盖的能力 → 照旧自动批准（`claimed`、`auto_approved=true`），响应里没有 `privacy`。
- 没有 `channel='task'` 的审计记录。
