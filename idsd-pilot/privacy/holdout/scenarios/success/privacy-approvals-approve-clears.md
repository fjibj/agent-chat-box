---
{
  "env": { "PRIVACY_MODE": "enforce" },
  "checks": [
    { "name": "创建 A 队", "method": "POST", "url": "/api/teams", "body": { "name": "ApproveTeamA", "user_id": "user-a" }, "expect": { "status": 201 }, "capture": { "teamA": "id" } },
    { "name": "创建 B 队", "method": "POST", "url": "/api/teams", "body": { "name": "ApproveTeamB", "user_id": "user-b" }, "expect": { "status": 201 }, "capture": { "teamB": "id" } },
    { "name": "创建机器", "method": "POST", "url": "/api/machines", "body": { "name": "ApproveMachineB" }, "expect": { "status": 201 }, "capture": { "machineId": "id" } },
    { "name": "创建 B 队 agent", "method": "POST", "url": "/api/agents", "body": { "machineId": "{{machineId}}", "name": "ApproveAgentB", "runtime": "claude", "capabilities": ["code"] }, "expect": { "status": 201 }, "capture": { "agentId": "id" } },
    { "name": "把 agent 归到 B 队", "method": "PATCH", "url": "/api/agents/{{agentId}}", "body": { "team_id": "{{teamB}}" }, "expect": { "status": 200 } },
    { "name": "创建群", "method": "POST", "url": "/api/groups", "body": { "name": "ApproveListGroup", "owner_team_id": "{{teamA}}" }, "expect": { "status": 201 }, "capture": { "groupId": "id" } },
    { "name": "生成邀请码", "method": "POST", "url": "/api/groups/{{groupId}}/invite", "body": {}, "expect": { "status": 200 }, "capture": { "inviteCode": "invite_code" } },
    { "name": "B 队加入群", "method": "POST", "url": "/api/groups/join", "body": { "invite_code": "{{inviteCode}}", "team_id": "{{teamB}}" }, "expect": { "status": 200 } },
    { "name": "契约：自动授权 + trust_threshold 0", "method": "PATCH", "url": "/api/groups/{{groupId}}/contract", "body": { "contract": { "shared_capabilities": ["code"], "resource_quota": { "max_tasks_per_hour": 10, "max_retry_per_task": 3 }, "authorization": "auto", "trust_threshold": 0, "visibility": { "task_input": true, "task_output": true, "internal_log": false } } }, "expect": { "status": 200 } },
    { "name": "隐私门槛：code 能力 L3 / min_trust 0.5", "method": "PUT", "url": "/api/groups/{{groupId}}/privacy", "body": { "privacy": { "capability_levels": [{ "name": "code", "max_level": "L3", "min_trust": 0.5 }] } }, "expect": { "status": 200 } },
    { "name": "发布要求 code 能力的任务", "method": "POST", "url": "/api/groups/{{groupId}}/tasks", "body": { "title": "Code task", "description": "plain description", "source_team_id": "{{teamA}}", "creator_id": "user-a", "required_capabilities": ["code"] }, "expect": { "status": 201 }, "capture": { "taskId": "id" } },
    { "name": "B 队 claim → pending_authorization", "method": "POST", "url": "/api/tasks/{{taskId}}/group-claim", "body": { "agent_id": "{{agentId}}", "team_id": "{{teamB}}" }, "expect": { "status": 200, "json": { "status": "pending_authorization" } }, "capture": { "authId": "authorization_request_id" } },
    { "name": "待审批列表先有一条", "method": "GET", "url": "/api/privacy/approvals?team_id={{teamA}}", "expect": { "status": 200, "json": { "approvals": { "$length": 1 } } } },
    { "name": "人工批准该授权请求", "method": "POST", "url": "/api/authorizations/{{authId}}/approve", "expect": { "status": 200, "json": { "success": true, "status": "approved" } } },
    { "name": "任务变成 claimed", "method": "GET", "url": "/api/tasks/{{taskId}}", "expect": { "status": 200, "json": { "status": "claimed" } } },
    { "name": "默认（pending）审批列表空了", "method": "GET", "url": "/api/privacy/approvals?team_id={{teamA}}", "expect": { "status": 200, "json": { "approvals": { "$length": 0 } } } },
    { "name": "status=all 仍能看到这条已批准记录", "method": "GET", "url": "/api/privacy/approvals?team_id={{teamA}}&status=all", "expect": { "status": 200, "json": { "approvals": [{ "authorization_request_id": "{{authId}}", "task_id": "{{taskId}}", "status": "approved", "reason": "trust_below_min_trust" }] } } }
  ]
}
---
# 成功场景：隐私审批批准后从待审批列表消失

## 操作
1. 同 `privacy-approvals-list-pending` 的搭建，让 B 队 claim 后被隐私门槛要求人工审批。
2. `POST /api/authorizations/:id/approve`。
3. 再查默认列表与 `status=all`。

## 期望
- 批准后任务 `claimed`；默认列表为空；`status=all` 里该条 `status='approved'`，reason 仍是 `trust_below_min_trust`。
