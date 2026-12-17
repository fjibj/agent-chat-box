---
{
  "env": { "PRIVACY_MODE": "enforce" },
  "checks": [
    { "name": "创建 A 队", "method": "POST", "url": "/api/teams", "body": { "name": "PlainTeamA", "user_id": "user-a" }, "expect": { "status": 201 }, "capture": { "teamA": "id" } },
    { "name": "创建 B 队", "method": "POST", "url": "/api/teams", "body": { "name": "PlainTeamB", "user_id": "user-b" }, "expect": { "status": 201 }, "capture": { "teamB": "id" } },
    { "name": "创建机器", "method": "POST", "url": "/api/machines", "body": { "name": "PlainMachineB" }, "expect": { "status": 201 }, "capture": { "machineId": "id" } },
    { "name": "创建 B 队 agent", "method": "POST", "url": "/api/agents", "body": { "machineId": "{{machineId}}", "name": "PlainAgentB", "runtime": "claude", "capabilities": ["code"] }, "expect": { "status": 201 }, "capture": { "agentId": "id" } },
    { "name": "把 agent 归到 B 队", "method": "PATCH", "url": "/api/agents/{{agentId}}", "body": { "team_id": "{{teamB}}" }, "expect": { "status": 200 } },
    { "name": "创建群（默认契约 manual，无隐私门槛）", "method": "POST", "url": "/api/groups", "body": { "name": "PlainManualGroup", "owner_team_id": "{{teamA}}" }, "expect": { "status": 201 }, "capture": { "groupId": "id" } },
    { "name": "生成邀请码", "method": "POST", "url": "/api/groups/{{groupId}}/invite", "body": {}, "expect": { "status": 200 }, "capture": { "inviteCode": "invite_code" } },
    { "name": "B 队加入群", "method": "POST", "url": "/api/groups/join", "body": { "invite_code": "{{inviteCode}}", "team_id": "{{teamB}}" }, "expect": { "status": 200 } },
    { "name": "发布普通任务（不要求能力）", "method": "POST", "url": "/api/groups/{{groupId}}/tasks", "body": { "title": "Plain task", "description": "plain description", "source_team_id": "{{teamA}}", "creator_id": "user-a" }, "expect": { "status": 201 }, "capture": { "taskId": "id" } },
    { "name": "B 队 claim → 普通人工审批（pending_authorization）", "method": "POST", "url": "/api/tasks/{{taskId}}/group-claim", "body": { "agent_id": "{{agentId}}", "team_id": "{{teamB}}" }, "expect": { "status": 200, "json": { "status": "pending_authorization", "authorization_request_id": { "$exists": true } } } },
    { "name": "隐私审批列表为空（普通授权请求不该出现）", "method": "GET", "url": "/api/privacy/approvals?team_id={{teamA}}", "expect": { "status": 200, "json": { "approvals": { "$length": 0 } } } },
    { "name": "status=all 也为空", "method": "GET", "url": "/api/privacy/approvals?team_id={{teamA}}&status=all", "expect": { "status": 200, "json": { "approvals": { "$length": 0 } } } },
    { "name": "普通待审批列表仍看得到它（回归）", "method": "GET", "url": "/api/authorizations/pending?team_id={{teamA}}", "expect": { "status": 200, "json": [{ "task_title": "Plain task", "status": "pending" }] } }
  ]
}
---
# 失败场景：非隐私审批不列进隐私审批列表

## 操作
1. enforce 下建群用默认契约（manual）、不设隐私门槛；发布不带能力要求的任务，B 队 claim → 普通人工审批 `pending_authorization`。
2. 查 `GET /api/privacy/approvals`（默认与 status=all）。

## 期望
- 隐私审批列表为空——这条授权请求没有 `require_approval` 审计，不算隐私审批。
- 现有 `GET /api/authorizations/pending` 仍能查到它（普通审批不受影响）。
