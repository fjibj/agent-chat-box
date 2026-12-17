---
{
  "checks": [
    { "name": "创建 A 队", "method": "POST", "url": "/api/teams", "body": { "name": "GateTeamA", "user_id": "user-a" }, "expect": { "status": 201 }, "capture": { "teamA": "id" } },
    { "name": "创建 B 队", "method": "POST", "url": "/api/teams", "body": { "name": "GateTeamB", "user_id": "user-b" }, "expect": { "status": 201 }, "capture": { "teamB": "id" } },
    { "name": "创建机器", "method": "POST", "url": "/api/machines", "body": { "name": "GateMachineB" }, "expect": { "status": 201 }, "capture": { "machineId": "id" } },
    { "name": "创建 B 队 agent", "method": "POST", "url": "/api/agents", "body": { "machineId": "{{machineId}}", "name": "GateAgentB", "runtime": "claude", "capabilities": ["code", "review"] }, "expect": { "status": 201 }, "capture": { "agentId": "id" } },
    { "name": "把 agent 归到 B 队", "method": "PATCH", "url": "/api/agents/{{agentId}}", "body": { "team_id": "{{teamB}}" }, "expect": { "status": 200 } },
    { "name": "创建群", "method": "POST", "url": "/api/groups", "body": { "name": "GateObserveGroup", "owner_team_id": "{{teamA}}" }, "expect": { "status": 201 }, "capture": { "groupId": "id" } },
    { "name": "生成邀请码", "method": "POST", "url": "/api/groups/{{groupId}}/invite", "body": {}, "expect": { "status": 200 }, "capture": { "inviteCode": "invite_code" } },
    { "name": "B 队加入群", "method": "POST", "url": "/api/groups/join", "body": { "invite_code": "{{inviteCode}}", "team_id": "{{teamB}}" }, "expect": { "status": 200 } },
    { "name": "契约：自动授权 + trust_threshold 0", "method": "PATCH", "url": "/api/groups/{{groupId}}/contract", "body": { "contract": { "shared_capabilities": ["code", "review", "test"], "resource_quota": { "max_tasks_per_hour": 10, "max_retry_per_task": 3 }, "authorization": "auto", "trust_threshold": 0, "visibility": { "task_input": true, "task_output": true, "internal_log": false } } }, "expect": { "status": 200 } },
    { "name": "门槛：code L1 / min_trust 1（enforce 下会把 B 队挡去审批）", "method": "PUT", "url": "/api/groups/{{groupId}}/privacy", "body": { "privacy": { "capability_levels": [{ "name": "code", "max_level": "L1", "min_trust": 1 }] } }, "expect": { "status": 200 } },
    { "name": "发布要求 code 能力的任务", "method": "POST", "url": "/api/groups/{{groupId}}/tasks", "body": { "title": "Code task", "description": "plain description", "source_team_id": "{{teamA}}", "creator_id": "user-a", "required_capabilities": ["code"] }, "expect": { "status": 201 }, "capture": { "taskId": "id" } },
    { "name": "observe（不设 PRIVACY_MODE）下门槛不生效 → 照旧自动批准", "method": "POST", "url": "/api/tasks/{{taskId}}/group-claim", "body": { "agent_id": "{{agentId}}", "team_id": "{{teamB}}" }, "expect": { "status": 200, "json": { "success": true, "status": "claimed", "auto_approved": true }, "bodyNotContains": ["privacy"] } },
    { "name": "没有 task 审计记录", "method": "GET", "url": "/api/privacy/audit?group_id={{groupId}}&channel=task", "expect": { "status": 200, "json": { "records": { "$length": 0 } } } }
  ]
}
---
# 边界场景：observe 模式下信任门槛不生效，领取行为与现状一致

## 操作
1. 建 A、B 两队和 B 队 agent；建群（A 队 owner），邀请 B 队入群。
2. 契约 `authorization=auto`、`trust_threshold=0`；门槛 `code{max_level:L1, min_trust:1}`（enforce 下 B 队信誉 0 会被挡去审批）。
3. 不设 `PRIVACY_MODE`（默认 observe），发布要求 `code` 的任务，B 队来领。

## 期望
- 照旧自动批准：200 `status='claimed'`、`auto_approved=true`。
- 响应里没有 `privacy` 字段。
- 没有 `channel='task'` 的审计记录。
