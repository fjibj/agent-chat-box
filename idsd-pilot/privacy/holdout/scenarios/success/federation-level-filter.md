---
{
  "checks": [
    {
      "name": "创建群 FederationLevelGroup",
      "method": "POST",
      "url": "/api/groups",
      "body": {
        "name": "FederationLevelGroup",
        "owner_team_id": "team-default"
      },
      "expect": {
        "status": 201
      },
      "capture": {
        "groupId": "id",
        "channelId": "channel_id"
      }
    },
    {
      "name": "群邀请码（给 Hub peer 注册用）",
      "method": "POST",
      "url": "/api/groups/{{groupId}}/invite",
      "body": {},
      "expect": {
        "status": 200
      },
      "capture": {
        "inviteCode": "invite_code"
      }
    },
    {
      "name": "发普通标题群任务（L1）",
      "method": "POST",
      "url": "/api/groups/{{groupId}}/tasks",
      "body": {
        "title": "普通任务",
        "description": "",
        "source_team_id": "team-default",
        "creator_id": "user-default"
      },
      "expect": {
        "status": 201,
        "json": {
          "required_level": "L1"
        }
      },
      "capture": {
        "taskLowId": "id"
      }
    },
    {
      "name": "发标题含身份证号的群任务（L3）",
      "method": "POST",
      "url": "/api/groups/{{groupId}}/tasks",
      "body": {
        "title": "身份证 110101199003072316 的任务",
        "description": "",
        "source_team_id": "team-default",
        "creator_id": "user-default"
      },
      "expect": {
        "status": 201,
        "json": {
          "required_level": "L3"
        }
      },
      "capture": {
        "taskHighId": "id"
      }
    },
    {
      "name": "poll 按 level_cap 硬过滤（unit 注册假 peer）",
      "unit": "federation-level-filter.ts"
    }
  ]
}
---
# 成功场景：联邦 poll 按 level_cap 过滤

## 操作
1. 建群、拿群邀请码；发两个群任务：普通标题（L1）、标题含身份证号（L3），各自 `required_level` 在 201 响应里校验。
2. unit 用假 WS 走 `federation.register` 注册 peer `team-fed-b`，然后依次 `GET /api/federation/poll?team_id=team-fed-b[&level_cap=…]`。

## 期望
- 不带 `level_cap`：两个任务都在且各带 `requiredLevel`（L1 / L3）；`L1`/`L2` → 只剩 L1 那个；`L3` → 两个都在；`L9` → 400 `level_cap must be L1, L2, or L3`。
