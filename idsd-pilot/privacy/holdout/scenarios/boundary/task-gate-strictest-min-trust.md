---
{
  "env": { "PRIVACY_MODE": "enforce" },
  "checks": [
    { "name": "创建 A 队", "method": "POST", "url": "/api/teams", "body": { "name": "GateTeamA", "user_id": "user-a" }, "expect": { "status": 201 }, "capture": { "teamA": "id" } },
    { "name": "创建 B 队", "method": "POST", "url": "/api/teams", "body": { "name": "GateTeamB", "user_id": "user-b" }, "expect": { "status": 201 }, "capture": { "teamB": "id" } },
    { "name": "创建机器", "method": "POST", "url": "/api/machines", "body": { "name": "GateMachineB" }, "expect": { "status": 201 }, "capture": { "machineId": "id" } },
    { "name": "创建 B 队 agent", "method": "POST", "url": "/api/agents", "body": { "machineId": "{{machineId}}", "name": "GateAgentB", "runtime": "claude", "capabilities": ["code", "review"] }, "expect": { "status": 201 }, "capture": { "agentId": "id" } },
    { "name": "把 agent 归到 B 队", "method": "PATCH", "url": "/api/agents/{{agentId}}", "body": { "team_id": "{{teamB}}" }, "expect": { "status": 200 } },
    { "name": "创建群", "method": "POST", "url": "/api/groups", "body": { "name": "GateMinTrustGroup", "owner_team_id": "{{teamA}}" }, "expect": { "status": 201 }, "capture": { "groupId": "id" } },
    { "name": "生成邀请码", "method": "POST", "url": "/api/groups/{{groupId}}/invite", "body": {}, "expect": { "status": 200 }, "capture": { "inviteCode": "invite_code" } },
    { "name": "B 队加入群", "method": "POST", "url": "/api/groups/join", "body": { "invite_code": "{{inviteCode}}", "team_id": "{{teamB}}" }, "expect": { "status": 200 } },
    { "name": "契约：自动授权 + trust_threshold 0", "method": "PATCH", "url": "/api/groups/{{groupId}}/contract", "body": { "contract": { "shared_capabilities": ["code", "review", "test"], "resource_quota": { "max_tasks_per_hour": 10, "max_retry_per_task": 3 }, "authorization": "auto", "trust_threshold": 0, "visibility": { "task_input": true, "task_output": true, "internal_log": false } } }, "expect": { "status": 200 } },
    { "name": "门槛：code L3/0 与 review L3/1", "method": "PUT", "url": "/api/groups/{{groupId}}/privacy", "body": { "privacy": { "capability_levels": [{ "name": "code", "max_level": "L3", "min_trust": 0 }, { "name": "review", "max_level": "L3", "min_trust": 1 }] } }, "expect": { "status": 200 } },
    { "name": "发布要求 code+review 的任务（普通文本）", "method": "POST", "url": "/api/groups/{{groupId}}/tasks", "body": { "title": "联审任务", "description": "plain description", "source_team_id": "{{teamA}}", "creator_id": "user-a", "required_capabilities": ["code", "review"] }, "expect": { "status": 201 }, "capture": { "taskId": "id" } },
    { "name": "合并后的 min_trust=1，B 队信誉 0 → require_approval", "method": "POST", "url": "/api/tasks/{{taskId}}/group-claim", "body": { "agent_id": "{{agentId}}", "team_id": "{{teamB}}" }, "expect": { "status": 200, "json": { "success": true, "status": "pending_authorization", "privacy": { "decision": "require_approval", "level": "L1", "reason": "trust_below_min_trust", "audit_id": { "$exists": true } } } }, "capture": { "auditId": "privacy.audit_id" } },
    { "name": "审计一条 require_approval", "method": "GET", "url": "/api/privacy/audit?group_id={{groupId}}&channel=task", "expect": { "status": 200, "json": { "records": [{ "id": "{{auditId}}", "decision": "require_approval", "reason": "trust_below_min_trust", "level": "L1", "task_id": "{{taskId}}", "actor_team_id": "{{teamB}}" }] } } }
  ]
}
---
# 边界场景：任务要求多个被门槛覆盖的能力 → 取最严的 min_trust

## 操作
1. 建 A、B 两队和 B 队 agent；建群（A 队 owner），邀请 B 队入群；契约 auto、`trust_threshold=0`。
2. 门槛 `code{max_level:L3, min_trust:0}`、`review{max_level:L3, min_trust:1}`。
3. enforce 下发布要求 `code` + `review`、普通文本的任务，B 队信誉 0，来领。

## 期望
- 合并后 `min_trust=1`，B 队信誉 0 不达标 → `require_approval`（`status='pending_authorization'`，`reason='trust_below_min_trust'`），即使契约 auto 也不自动批准。
- 审计一条 require_approval。
