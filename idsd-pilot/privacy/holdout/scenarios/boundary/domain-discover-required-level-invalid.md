---
{
  "checks": [
    {
      "name": "创建群 BadReqGroup1",
      "method": "POST",
      "url": "/api/groups",
      "body": {
        "name": "BadReqGroup1",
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
      "name": "创建群 BadReqGroup2",
      "method": "POST",
      "url": "/api/groups",
      "body": {
        "name": "BadReqGroup2",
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
        "name": "BadReqDomain",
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
      "name": "required_level=L9 → 400",
      "method": "GET",
      "url": "/api/domains/{{domainId}}/discover?group_id={{group2}}&capabilities=code&required_level=L9",
      "expect": {
        "status": 400,
        "json": {
          "error": "required_level must be L1, L2, or L3"
        }
      }
    }
  ]
}
---
# 边界场景：discover 的 required_level 非法

## 操作
1. 建域、G2 入域。
2. `GET .../discover?group_id=G2&required_level=L9`。

## 期望
- 400 `{error:'required_level must be L1, L2, or L3'}`。
