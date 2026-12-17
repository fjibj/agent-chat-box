---
{
  "env": { "PRIVACY_MODE": "enforce" },
  "checks": [
    { "name": "创建 A 队", "method": "POST", "url": "/api/teams", "body": { "name": "GateTeamA", "user_id": "user-a" }, "expect": { "status": 201 }, "capture": { "teamA": "id" } },
    { "name": "创建 B 队", "method": "POST", "url": "/api/teams", "body": { "name": "GateTeamB", "user_id": "user-b" }, "expect": { "status": 201 }, "capture": { "teamB": "id" } },
    { "name": "创建机器", "method": "POST", "url": "/api/machines", "body": { "name": "GateMachineB" }, "expect": { "status": 201 }, "capture": { "machineId": "id" } },
    { "name": "创建 B 队 agent", "method": "POST", "url": "/api/agents", "body": { "machineId": "{{machineId}}", "name": "GateAgentB", "runtime": "claude", "capabilities": ["code", "review"] }, "expect": { "status": 201 }, "capture": { "agentId": "id" } },
    { "name": "把 agent 归到 B 队", "method": "PATCH", "url": "/api/agents/{{agentId}}", "body": { "team_id": "{{teamB}}" }, "expect": { "status": 200 } },
    { "name": "创建群（默认契约：manual）", "method": "POST", "url": "/api/groups", "body": { "name": "GateWithinMaxGroup", "owner_team_id": "{{teamA}}" }, "expect": { "status": 201 }, "capture": { "groupId": "id" } },
    { "name": "生成邀请码", "method": "POST", "url": "/api/groups/{{groupId}}/invite", "body": {}, "expect": { "status": 200 }, "capture": { "inviteCode": "invite_code" } },
    { "name": "B 队加入群", "method": "POST", "url": "/api/groups/join", "body": { "invite_code": "{{inviteCode}}", "team_id": "{{teamB}}" }, "expect": { "status": 200 } },
    { "name": "隐私门槛：code 能力 L3 / min_trust 0", "method": "PUT", "url": "/api/groups/{{groupId}}/privacy", "body": { "privacy": { "capability_levels": [{ "name": "code", "max_level": "L3", "min_trust": 0 }] } }, "expect": { "status": 200 } },
    { "name": "发布任务：描述带身份证号（L3）", "method": "POST", "url": "/api/groups/{{groupId}}/tasks", "body": { "title": "核对客户资料", "description": "身份证 320102199001011234 需要核对", "source_team_id": "{{teamA}}", "creator_id": "user-a", "required_capabilities": ["code"] }, "expect": { "status": 201 }, "capture": { "taskId": "id" } },
    { "name": "L3 正好在上限 L3 → allow", "method": "POST", "url": "/api/tasks/{{taskId}}/group-claim", "body": { "agent_id": "{{agentId}}", "team_id": "{{teamB}}" }, "expect": { "status": 200, "json": { "success": true, "status": "pending_authorization", "privacy": { "decision": "allow", "level": "L3", "reason": "trust_meets_min_trust", "audit_id": { "$exists": true } } }, "bodyNotContains": ["320102199001011234"] }, "capture": { "auditId": "privacy.audit_id" } },
    { "name": "审计：level=L3、entity_counts 记到身份证 1 个", "method": "GET", "url": "/api/privacy/audit?group_id={{groupId}}&channel=task", "expect": { "status": 200, "json": { "records": [{ "id": "{{auditId}}", "decision": "allow", "reason": "trust_meets_min_trust", "level": "L3", "task_id": "{{taskId}}", "entity_counts": { "$eq": { "ID_CARD": 1 } }, "payload_hash": { "$matches": "^[0-9a-f]{64}$" } }] } } }
  ]
}
---
# 成功场景：任务级别正好在能力上限内 → 放行

## 操作
1. 建 A、B 两队和 B 队 agent；建群（A 队 owner），邀请 B 队入群；契约保持默认（manual）。
2. 隐私门槛 `capability_levels=[{name:'code', max_level:'L3', min_trust:0}]`。
3. 发布一个要求 `code` 能力、描述里带身份证号（L3）的任务，B 队来领。

## 期望
- 200 `status='pending_authorization'`，`privacy={decision:'allow', level:'L3', reason:'trust_meets_min_trust', audit_id}`；响应里找不到身份证号原文。
- 审计一条 allow：level=L3、entity_counts={"ID_CARD":1}、payload_hash 是 64 位十六进制。
