---
{
  "checks": [
    {
      "name": "创建群 DiscoverGroup1",
      "method": "POST",
      "url": "/api/groups",
      "body": {
        "name": "DiscoverGroup1",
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
      "name": "创建群 DiscoverGroup2",
      "method": "POST",
      "url": "/api/groups",
      "body": {
        "name": "DiscoverGroup2",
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
        "name": "DiscoverDomain",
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
      "name": "G1 声明 code（无 level_cap → L1）",
      "method": "POST",
      "url": "/api/domains/{{domainId}}/capabilities",
      "body": {
        "group_id": "{{group1}}",
        "capabilities": [
          "code"
        ]
      },
      "expect": {
        "status": 200
      }
    },
    {
      "name": "G2 声明 code + level_cap L3",
      "method": "POST",
      "url": "/api/domains/{{domainId}}/capabilities",
      "body": {
        "group_id": "{{group2}}",
        "capabilities": [
          "code"
        ],
        "level_cap": "L3"
      },
      "expect": {
        "status": 200
      }
    },
    {
      "name": "不传 required_level → 两群都在",
      "method": "GET",
      "url": "/api/domains/{{domainId}}/discover?group_id={{group2}}&capabilities=code",
      "expect": {
        "status": 200,
        "json": {
          "$length": 2
        }
      }
    },
    {
      "name": "required_level=L1 → 两群都在",
      "method": "GET",
      "url": "/api/domains/{{domainId}}/discover?group_id={{group2}}&capabilities=code&required_level=L1",
      "expect": {
        "status": 200,
        "json": {
          "$length": 2
        }
      }
    },
    {
      "name": "required_level=L2 → 只剩 G2（L3）",
      "method": "GET",
      "url": "/api/domains/{{domainId}}/discover?group_id={{group2}}&capabilities=code&required_level=L2",
      "expect": {
        "status": 200,
        "json": {
          "$all": {
            "group_id": "{{group2}}",
            "level_cap": "L3"
          }
        }
      }
    },
    {
      "name": "required_level=L3 → 只剩 G2",
      "method": "GET",
      "url": "/api/domains/{{domainId}}/discover?group_id={{group2}}&capabilities=code&required_level=L3",
      "expect": {
        "status": 200,
        "json": {
          "$all": {
            "group_id": "{{group2}}"
          }
        }
      }
    }
  ]
}
---
# 成功场景：发现按 required_level 硬过滤

## 操作
1. 建域、两群入域；G1 声明 `code`（默认 L1），G2 声明 `code` + `level_cap:'L3'`。
2. 依次用不带 / `L1` / `L2` / `L3` 的 `required_level` 调 `discover`。

## 期望
- 不带与 L1：两群都在；L2/L3：只剩 G2，且每项带 `level_cap`。
