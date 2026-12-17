---
{
  "env": { "PRIVACY_MODE": "enforce" },
  "checks": [
    { "name": "创建 A 队", "method": "POST", "url": "/api/teams", "body": { "name": "GateTeamA", "user_id": "user-a" }, "expect": { "status": 201 }, "capture": { "teamA": "id" } },
    { "name": "创建 B 队", "method": "POST", "url": "/api/teams", "body": { "name": "GateTeamB", "user_id": "user-b" }, "expect": { "status": 201 }, "capture": { "teamB": "id" } },
    { "name": "创建机器", "method": "POST", "url": "/api/machines", "body": { "name": "GateMachineB" }, "expect": { "status": 201 }, "capture": { "machineId": "id" } },
    { "name": "创建 B 队 agent", "method": "POST", "url": "/api/agents", "body": { "machineId": "{{machineId}}", "name": "GateAgentB", "runtime": "claude", "capabilities": ["code", "review"] }, "expect": { "status": 201 }, "capture": { "agentId": "id" } },
    { "name": "把 agent 归到 B 队", "method": "PATCH", "url": "/api/agents/{{agentId}}", "body": { "team_id": "{{teamB}}" }, "expect": { "status": 200 } },
    { "name": "创建群", "method": "POST", "url": "/api/groups", "body": { "name": "GateAllowGroup", "owner_team_id": "{{teamA}}" }, "expect": { "status": 201 }, "capture": { "groupId": "id" } },
    { "name": "生成邀请码", "method": "POST", "url": "/api/groups/{{groupId}}/invite", "body": {}, "expect": { "status": 200 }, "capture": { "inviteCode": "invite_code" } },
    { "name": "B 队加入群", "method": "POST", "url": "/api/groups/join", "body": { "invite_code": "{{inviteCode}}", "team_id": "{{teamB}}" }, "expect": { "status": 200 } },
    { "name": "契约：自动授权 + trust_threshold 0", "method": "PATCH", "url": "/api/groups/{{groupId}}/contract", "body": { "contract": { "shared_capabilities": ["code", "review", "test"], "resource_quota": { "max_tasks_per_hour": 10, "max_retry_per_task": 3 }, "authorization": "auto", "trust_threshold": 0, "visibility": { "task_input": true, "task_output": true, "internal_log": false } } }, "expect": { "status": 200 } },
    { "name": "隐私门槛：code 能力 L3 / min_trust 0.5", "method": "PUT", "url": "/api/groups/{{groupId}}/privacy", "body": { "privacy": { "capability_levels": [{ "name": "code", "max_level": "L3", "min_trust": 0.5 }] } }, "expect": { "status": 200 } },
    { "name": "发布热身任务（无能力要求）", "method": "POST", "url": "/api/groups/{{groupId}}/tasks", "body": { "title": "Warmup task", "description": "plain warmup", "source_team_id": "{{teamA}}", "creator_id": "user-a" }, "expect": { "status": 201 }, "capture": { "warmTaskId": "id" } },
    { "name": "B 队领取热身任务（自动批准）", "method": "POST", "url": "/api/tasks/{{warmTaskId}}/group-claim", "body": { "agent_id": "{{agentId}}", "team_id": "{{teamB}}" }, "expect": { "status": 200, "json": { "status": "claimed", "auto_approved": true } } },
    { "name": "完成热身任务", "method": "PATCH", "url": "/api/tasks/{{warmTaskId}}", "body": { "status": "completed" }, "expect": { "status": 200 } },
    { "name": "B 队信誉分 = 1", "method": "GET", "url": "/api/groups/{{groupId}}/reputation/{{teamB}}", "expect": { "status": 200, "json": { "total_score": 1 } } },
    { "name": "发布要求 code 能力的任务", "method": "POST", "url": "/api/groups/{{groupId}}/tasks", "body": { "title": "Code task", "description": "plain description", "source_team_id": "{{teamA}}", "creator_id": "user-a", "required_capabilities": ["code"] }, "expect": { "status": 201 }, "capture": { "taskId": "id" } },
    { "name": "信誉达标 → 自动批准且 privacy.decision=allow", "method": "POST", "url": "/api/tasks/{{taskId}}/group-claim", "body": { "agent_id": "{{agentId}}", "team_id": "{{teamB}}" }, "expect": { "status": 200, "json": { "success": true, "status": "claimed", "auto_approved": true, "privacy": { "decision": "allow", "level": "L1", "reason": "trust_meets_min_trust", "audit_id": { "$exists": true } } } }, "capture": { "auditId": "privacy.audit_id" } },
    { "name": "任务已归 B 队", "method": "GET", "url": "/api/tasks/{{taskId}}", "expect": { "status": 200, "json": { "status": "claimed" } } },
    { "name": "审计一条 allow", "method": "GET", "url": "/api/privacy/audit?group_id={{groupId}}&channel=task", "expect": { "status": 200, "json": { "records": [{ "id": "{{auditId}}", "decision": "allow", "reason": "trust_meets_min_trust", "level": "L1", "task_id": "{{taskId}}", "actor_id": "{{agentId}}", "actor_team_id": "{{teamB}}", "channel": "task", "policy_id": "{{groupId}}", "payload_hash": { "$matches": "^[0-9a-f]{64}$" } }] } } }
  ]
}
---
# 成功场景：信誉达标的团队领取被门槛覆盖的任务 → 放行并自动批准

## 操作
1. 建 A、B 两队；建一台机器和一个 B 队 agent（capabilities: code, review）；建群（A 队 owner），邀请 B 队入群。
2. 群契约设成 `authorization=auto`、`trust_threshold=0`；隐私门槛 `capability_levels=[{name:'code', max_level:'L3', min_trust:0.5}]`。
3. B 队领一个无能力要求的热身任务并完成它，信誉分变成 1。
4. 发布一个要求 `code` 能力、只含普通文本的任务，B 队来领。

## 期望
- 200：`status='claimed'`、`auto_approved=true`；响应带 `privacy={decision:'allow', level:'L1', reason:'trust_meets_min_trust', audit_id}`。
- 任务状态是 claimed。
- 审计只有一条 `channel='task'` 的记录（热身任务没被门槛覆盖，不写审计）：decision=allow、reason=trust_meets_min_trust、level=L1、task_id/actor_id/actor_team_id 对得上、policy_id 是群 id、payload_hash 是 64 位十六进制。
