---
{
  "env": { "PRIVACY_MODE": "enforce" },
  "checks": [
    { "name": "创建 A 队", "method": "POST", "url": "/api/teams", "body": { "name": "GateTeamA", "user_id": "user-a" }, "expect": { "status": 201 }, "capture": { "teamA": "id" } },
    { "name": "创建 B 队", "method": "POST", "url": "/api/teams", "body": { "name": "GateTeamB", "user_id": "user-b" }, "expect": { "status": 201 }, "capture": { "teamB": "id" } },
    { "name": "创建机器", "method": "POST", "url": "/api/machines", "body": { "name": "GateMachineB" }, "expect": { "status": 201 }, "capture": { "machineId": "id" } },
    { "name": "创建 B 队 agent", "method": "POST", "url": "/api/agents", "body": { "machineId": "{{machineId}}", "name": "GateAgentB", "runtime": "claude", "capabilities": ["code", "review"] }, "expect": { "status": 201 }, "capture": { "agentId": "id" } },
    { "name": "把 agent 归到 B 队", "method": "PATCH", "url": "/api/agents/{{agentId}}", "body": { "team_id": "{{teamB}}" }, "expect": { "status": 200 } },
    { "name": "创建群", "method": "POST", "url": "/api/groups", "body": { "name": "GateApprovalGroup", "owner_team_id": "{{teamA}}" }, "expect": { "status": 201 }, "capture": { "groupId": "id" } },
    { "name": "生成邀请码", "method": "POST", "url": "/api/groups/{{groupId}}/invite", "body": {}, "expect": { "status": 200 }, "capture": { "inviteCode": "invite_code" } },
    { "name": "B 队加入群", "method": "POST", "url": "/api/groups/join", "body": { "invite_code": "{{inviteCode}}", "team_id": "{{teamB}}" }, "expect": { "status": 200 } },
    { "name": "契约：自动授权 + trust_threshold 0（没有门槛时本会自动批准）", "method": "PATCH", "url": "/api/groups/{{groupId}}/contract", "body": { "contract": { "shared_capabilities": ["code", "review", "test"], "resource_quota": { "max_tasks_per_hour": 10, "max_retry_per_task": 3 }, "authorization": "auto", "trust_threshold": 0, "visibility": { "task_input": true, "task_output": true, "internal_log": false } } }, "expect": { "status": 200 } },
    { "name": "隐私门槛：code 能力 L3 / min_trust 0.5", "method": "PUT", "url": "/api/groups/{{groupId}}/privacy", "body": { "privacy": { "capability_levels": [{ "name": "code", "max_level": "L3", "min_trust": 0.5 }] } }, "expect": { "status": 200 } },
    { "name": "发布要求 code 能力的任务", "method": "POST", "url": "/api/groups/{{groupId}}/tasks", "body": { "title": "Code task", "description": "plain description", "source_team_id": "{{teamA}}", "creator_id": "user-a", "required_capabilities": ["code"] }, "expect": { "status": 201 }, "capture": { "taskId": "id" } },
    { "name": "B 队信誉 0 不达 min_trust → 强制人工审批", "method": "POST", "url": "/api/tasks/{{taskId}}/group-claim", "body": { "agent_id": "{{agentId}}", "team_id": "{{teamB}}" }, "expect": { "status": 200, "json": { "success": true, "status": "pending_authorization", "authorization_request_id": { "$exists": true }, "privacy": { "decision": "require_approval", "level": "L1", "reason": "trust_below_min_trust", "audit_id": { "$exists": true } } } }, "capture": { "authId": "authorization_request_id", "auditId": "privacy.audit_id" } },
    { "name": "任务停在 pending_authorization", "method": "GET", "url": "/api/tasks/{{taskId}}", "expect": { "status": 200, "json": { "status": "pending_authorization" } } },
    { "name": "审计按 decision=require_approval 查得到", "method": "GET", "url": "/api/privacy/audit?group_id={{groupId}}&channel=task&decision=require_approval", "expect": { "status": 200, "json": { "records": [{ "id": "{{auditId}}", "decision": "require_approval", "reason": "trust_below_min_trust", "level": "L1", "task_id": "{{taskId}}", "actor_team_id": "{{teamB}}", "channel": "task" }] } } },
    { "name": "没有 allow 记录", "method": "GET", "url": "/api/privacy/audit?group_id={{groupId}}&channel=task&decision=allow", "expect": { "status": 200, "json": { "records": { "$length": 0 } } } },
    { "name": "人工批准该审批请求", "method": "POST", "url": "/api/authorizations/{{authId}}/approve", "expect": { "status": 200, "json": { "success": true, "status": "approved" } } },
    { "name": "批准后任务变成 claimed", "method": "GET", "url": "/api/tasks/{{taskId}}", "expect": { "status": 200, "json": { "status": "claimed" } } }
  ]
}
---
# 成功场景：信誉不够但级别没超 → 强制人工审批，批准后正常执行

## 操作
1. 建 A、B 两队和 B 队 agent；建群（A 队 owner），邀请 B 队入群。
2. 契约设成 `authorization=auto`、`trust_threshold=0`（没有信任门槛时这个契约会自动批准）。
3. 隐私门槛 `capability_levels=[{name:'code', max_level:'L3', min_trust:0.5}]`；B 队信誉 0。
4. 发布要求 `code` 能力、普通文本的任务，B 队来领。

## 期望
- 200 但 `status='pending_authorization'`（没有自动批准），带 `authorization_request_id` 和 `privacy={decision:'require_approval', level:'L1', reason:'trust_below_min_trust', audit_id}`。
- 任务停在 `pending_authorization`。
- 审计一条 require_approval（按 decision=require_approval 查得到、按 decision=allow 查不到）。
- 走 `POST /api/authorizations/:id/approve` 批准后，任务变成 `claimed`。
