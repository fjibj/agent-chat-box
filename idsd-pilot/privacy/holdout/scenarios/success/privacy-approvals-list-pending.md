---
{
  "env": { "PRIVACY_MODE": "enforce" },
  "checks": [
    { "name": "创建 A 队", "method": "POST", "url": "/api/teams", "body": { "name": "ApprovalTeamA", "user_id": "user-a" }, "expect": { "status": 201 }, "capture": { "teamA": "id" } },
    { "name": "创建 B 队", "method": "POST", "url": "/api/teams", "body": { "name": "ApprovalTeamB", "user_id": "user-b" }, "expect": { "status": 201 }, "capture": { "teamB": "id" } },
    { "name": "创建机器", "method": "POST", "url": "/api/machines", "body": { "name": "ApprovalMachineB" }, "expect": { "status": 201 }, "capture": { "machineId": "id" } },
    { "name": "创建 B 队 agent", "method": "POST", "url": "/api/agents", "body": { "machineId": "{{machineId}}", "name": "ApprovalAgentB", "runtime": "claude", "capabilities": ["code"] }, "expect": { "status": 201 }, "capture": { "agentId": "id" } },
    { "name": "把 agent 归到 B 队", "method": "PATCH", "url": "/api/agents/{{agentId}}", "body": { "team_id": "{{teamB}}" }, "expect": { "status": 200 } },
    { "name": "创建群", "method": "POST", "url": "/api/groups", "body": { "name": "ApprovalListGroup", "owner_team_id": "{{teamA}}" }, "expect": { "status": 201 }, "capture": { "groupId": "id" } },
    { "name": "生成邀请码", "method": "POST", "url": "/api/groups/{{groupId}}/invite", "body": {}, "expect": { "status": 200 }, "capture": { "inviteCode": "invite_code" } },
    { "name": "B 队加入群", "method": "POST", "url": "/api/groups/join", "body": { "invite_code": "{{inviteCode}}", "team_id": "{{teamB}}" }, "expect": { "status": 200 } },
    { "name": "契约：自动授权 + trust_threshold 0", "method": "PATCH", "url": "/api/groups/{{groupId}}/contract", "body": { "contract": { "shared_capabilities": ["code"], "resource_quota": { "max_tasks_per_hour": 10, "max_retry_per_task": 3 }, "authorization": "auto", "trust_threshold": 0, "visibility": { "task_input": true, "task_output": true, "internal_log": false } } }, "expect": { "status": 200 } },
    { "name": "隐私门槛：code 能力 L3 / min_trust 0.5", "method": "PUT", "url": "/api/groups/{{groupId}}/privacy", "body": { "privacy": { "capability_levels": [{ "name": "code", "max_level": "L3", "min_trust": 0.5 }] } }, "expect": { "status": 200 } },
    { "name": "发布要求 code 能力的任务", "method": "POST", "url": "/api/groups/{{groupId}}/tasks", "body": { "title": "Code task", "description": "plain description", "source_team_id": "{{teamA}}", "creator_id": "user-a", "required_capabilities": ["code"] }, "expect": { "status": 201 }, "capture": { "taskId": "id" } },
    { "name": "B 队信誉 0 不达 min_trust → pending_authorization", "method": "POST", "url": "/api/tasks/{{taskId}}/group-claim", "body": { "agent_id": "{{agentId}}", "team_id": "{{teamB}}" }, "expect": { "status": 200, "json": { "success": true, "status": "pending_authorization", "authorization_request_id": { "$exists": true }, "privacy": { "decision": "require_approval", "reason": "trust_below_min_trust" } } }, "capture": { "authId": "authorization_request_id", "auditId": "privacy.audit_id" } },
    { "name": "A 队视角的隐私审批列表有一条完整记录", "method": "GET", "url": "/api/privacy/approvals?team_id={{teamA}}", "expect": { "status": 200, "json": { "approvals": [{ "authorization_request_id": "{{authId}}", "task_id": "{{taskId}}", "group_id": "{{groupId}}", "task_title": "Code task", "level": "L1", "reason": "trust_below_min_trust", "audit_id": "{{auditId}}", "requesting_team_id": "{{teamB}}", "requesting_agent_id": "{{agentId}}", "requires_team_id": "{{teamA}}", "status": "pending", "created_at": { "$gt": 0 }, "expires_at": { "$gt": 0 } }] } } },
    { "name": "B 队（请求方）视角查不到待审批", "method": "GET", "url": "/api/privacy/approvals?team_id={{teamB}}", "expect": { "status": 200, "json": { "approvals": { "$length": 0 } } } },
    { "name": "不带 team_id 时也能看到这一条", "method": "GET", "url": "/api/privacy/approvals", "expect": { "status": 200, "json": { "approvals": [{ "authorization_request_id": "{{authId}}", "status": "pending" }] } } }
  ]
}
---
# 成功场景：隐私审批列表

## 操作
1. 建 A/B 两队、B 队 agent（能力 code）、群（A owner）、B 入群。
2. 契约 auto + trust_threshold 0；门槛 `code L3 / min_trust 0.5`；发布要求 code 的任务，B 队 claim → `pending_authorization`（require_approval）。
3. `GET /api/privacy/approvals?team_id=A队`；再 `?team_id=B队`；再不带队过滤。

## 期望
- A 队视角一条记录，字段齐全：授权请求 id、任务 id/标题、群 id、level L1、reason trust_below_min_trust、audit_id、请求方 B、审批方 A、status pending、created_at/expires_at 大于 0。
- B 队视角为空（审批方过滤）；不带过滤能看到这一条。
