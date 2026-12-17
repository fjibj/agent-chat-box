---
{
  "checks": [
    {
      "name": "创建群 BadCapGroup1",
      "method": "POST",
      "url": "/api/groups",
      "body": {
        "name": "BadCapGroup1",
        "owner_team_id": "team-default"
      },
      "expect": {
        "status": 201
      },
      "capture": {
        "group1": "id"
      }
    },
    {
      "name": "创建群 BadCapGroup2",
      "method": "POST",
      "url": "/api/groups",
      "body": {
        "name": "BadCapGroup2",
        "owner_team_id": "team-default"
      },
      "expect": {
        "status": 201
      },
      "capture": {
        "group2": "id"
      }
    },
    {
      "name": "建域",
      "method": "POST",
      "url": "/api/domains",
      "body": {
        "name": "BadCapDomain",
        "owner_group_id": "{{group1}}"
      },
      "expect": {
        "status": 201
      },
      "capture": {
        "domainId": "id"
      }
    },
    {
      "name": "邀请码",
      "method": "POST",
      "url": "/api/domains/{{domainId}}/invite",
      "body": {},
      "expect": {
        "status": 200
      },
      "capture": {
        "inviteCode": "invite_code"
      }
    },
    {
      "name": "G2 加入域",
      "method": "POST",
      "url": "/api/domains/join",
      "body": {
        "invite_code": "{{inviteCode}}",
        "group_id": "{{group2}}"
      },
      "expect": {
        "status": 200
      }
    },
    {
      "name": "level_cap=L9 非法 → 400",
      "method": "POST",
      "url": "/api/domains/{{domainId}}/capabilities",
      "body": {
        "group_id": "{{group2}}",
        "capabilities": [
          "code"
        ],
        "level_cap": "L9"
      },
      "expect": {
        "status": 400,
        "json": {
          "error": "level_cap must be L1, L2, or L3"
        }
      }
    },
    {
      "name": "G2 的能力与 level_cap 都没被改",
      "method": "GET",
      "url": "/api/domains/{{domainId}}/capabilities",
      "expect": {
        "status": 200,
        "json": {
          "$any": {
            "group_id": "{{group2}}",
            "capabilities": [],
            "level_cap": "L1"
          }
        }
      }
    }
  ]
}
---
# 失败场景：level_cap 非法被拒

## 操作
1. 建域、G2 入域（capabilities 为空，level_cap 未设）。
2. `POST .../capabilities {group_id:G2, capabilities:['code'], level_cap:'L9'}`。

## 期望
- 400 `{error:'level_cap must be L1, L2, or L3'}`；G2 的 capabilities 仍为 `[]`、level_cap 仍为 `L1`。
