---
{
  "env": { "PRIVACY_MODE": "enforce" },
  "checks": [
    { "name": "创建 A 队", "method": "POST", "url": "/api/teams", "body": { "name": "GateTeamA", "user_id": "user-a" }, "expect": { "status": 201 }, "capture": { "teamA": "id" } },
    { "name": "创建 B 队", "method": "POST", "url": "/api/teams", "body": { "name": "GateTeamB", "user_id": "user-b" }, "expect": { "status": 201 }, "capture": { "teamB": "id" } },
    { "name": "创建机器", "method": "POST", "url": "/api/machines", "body": { "name": "GateMachineB" }, "expect": { "status": 201 }, "capture": { "machineId": "id" } },
    { "name": "创建 B 队 agent", "method": "POST", "url": "/api/agents", "body": { "machineId": "{{machineId}}", "name": "GateAgentB", "runtime": "claude", "capabilities": ["code", "review"] }, "expect": { "status": 201 }, "capture": { "agentId": "id" } },
    { "name": "把 agent 归到 B 队", "method": "PATCH", "url": "/api/agents/{{agentId}}", "body": { "team_id": "{{teamB}}" }, "expect": { "status": 200 } },
    { "name": "创建群", "method": "POST", "url": "/api/groups", "body": { "name": "GateDefaultLevelGroup", "owner_team_id": "{{teamA}}" }, "expect": { "status": 201 }, "capture": { "groupId": "id" } },
    { "name": "生成邀请码", "method": "POST", "url": "/api/groups/{{groupId}}/invite", "body": {}, "expect": { "status": 200 }, "capture": { "inviteCode": "invite_code" } },
    { "name": "B 队加入群", "method": "POST", "url": "/api/groups/join", "body": { "invite_code": "{{inviteCode}}", "team_id": "{{teamB}}" }, "expect": { "status": 200 } },
    { "name": "隐私：default_level=L2，门槛 code L1 / min_trust 0", "method": "PUT", "url": "/api/groups/{{groupId}}/privacy", "body": { "privacy": { "default_level": "L2", "capability_levels": [{ "name": "code", "max_level": "L1", "min_trust": 0 }] } }, "expect": { "status": 200 } },
    { "name": "发布任务：只有普通文本（分类为 L1）", "method": "POST", "url": "/api/groups/{{groupId}}/tasks", "body": { "title": "普通任务", "description": "写一段代码", "source_team_id": "{{teamA}}", "creator_id": "user-a", "required_capabilities": ["code"] }, "expect": { "status": 201 }, "capture": { "taskId": "id" } },
    { "name": "任务级别被 default_level 抬到 L2 → 超 L1 上限 → 403", "method": "POST", "url": "/api/tasks/{{taskId}}/group-claim", "body": { "agent_id": "{{agentId}}", "team_id": "{{teamB}}" }, "expect": { "status": 403, "json": { "error": "Task blocked by privacy policy", "code": "PRIVACY_DENIED", "audit_id": { "$exists": true } } }, "capture": { "auditId": "audit_id" } },
    { "name": "审计：level=L2、entity_counts 为空对象", "method": "GET", "url": "/api/privacy/audit?group_id={{groupId}}&channel=task", "expect": { "status": 200, "json": { "records": [{ "id": "{{auditId}}", "decision": "deny", "reason": "capability_level_exceeded", "level": "L2", "task_id": "{{taskId}}", "entity_counts": { "$eq": {} } }] } } }
  ]
}
---
# 失败场景：default_level 把普通文本的任务级别抬高到超过能力上限

## 操作
1. 建 A、B 两队和 B 队 agent；建群（A 队 owner），邀请 B 队入群；契约保持默认（manual）。
2. 隐私 `default_level='L2'`，门槛 `code{max_level:'L1', min_trust:0}`。
3. 发布要求 `code`、只有普通文本的任务，B 队来领。

## 期望
- 任务级别按 max(default_level=L2, 分类 L1)=L2 → 超过 L1 上限 → 403 `PRIVACY_DENIED`。
- 审计一条 deny：reason=capability_level_exceeded、level=L2、entity_counts 是空对象。
