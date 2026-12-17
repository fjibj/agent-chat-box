---
{
  "checks": [
    {
      "name": "创建群 LevelCapGroup1",
      "method": "POST",
      "url": "/api/groups",
      "body": {
        "name": "LevelCapGroup1",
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
      "name": "创建群 LevelCapGroup2",
      "method": "POST",
      "url": "/api/groups",
      "body": {
        "name": "LevelCapGroup2",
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
      "name": "建域（G1 owner）",
      "method": "POST",
      "url": "/api/domains",
      "body": {
        "name": "LevelCapDomain",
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
      "name": "域邀请码",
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
      "name": "G2 声明能力带 level_cap L2",
      "method": "POST",
      "url": "/api/domains/{{domainId}}/capabilities",
      "body": {
        "group_id": "{{group2}}",
        "capabilities": [
          "code"
        ],
        "level_cap": "L2"
      },
      "expect": {
        "status": 200,
        "json": {
          "success": true
        }
      }
    },
    {
      "name": "列表里 G2 有 level_cap L2",
      "method": "GET",
      "url": "/api/domains/{{domainId}}/capabilities",
      "expect": {
        "status": 200,
        "json": {
          "$any": {
            "group_id": "{{group2}}",
            "capabilities": [
              "code"
            ],
            "level_cap": "L2"
          }
        }
      }
    },
    {
      "name": "没声明过的 G1 默认 level_cap L1",
      "method": "GET",
      "url": "/api/domains/{{domainId}}/capabilities",
      "expect": {
        "status": 200,
        "json": {
          "$any": {
            "group_id": "{{group1}}",
            "level_cap": "L1"
          }
        }
      }
    }
  ]
}
---
# 成功场景：域能力声明带 level_cap

## 操作
1. 建群 G1、G2；建域（G1 owner）→ 邀请 → G2 加入。
2. `POST /api/domains/:id/capabilities {group_id:G2, capabilities:['code'], level_cap:'L2'}`。
3. `GET /api/domains/:id/capabilities`。

## 期望
- G2 声明成功，列表里 `level_cap: 'L2'`；没声明过的 G1 为 `'L1'`。
