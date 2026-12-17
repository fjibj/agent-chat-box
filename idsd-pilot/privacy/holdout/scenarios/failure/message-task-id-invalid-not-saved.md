---
{
  "checks": [
    {
      "name": "建群拿默认频道",
      "method": "POST",
      "url": "/api/groups",
      "body": {
        "name": "TaskIdNoSaveGroup",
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
      "name": "非法 task_id 请求被拒",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": {
        "content": "Rejected task message",
        "sender_id": "user-default",
        "sender_kind": "human",
        "task_id": 123
      },
      "expect": {
        "status": 400
      }
    },
    {
      "name": "列表里没有这条消息",
      "method": "GET",
      "url": "/api/channels/{{channelId}}/messages",
      "expect": {
        "status": 200,
        "json": {
          "messages": {
            "$none": {
              "content": "Rejected task message"
            }
          }
        }
      }
    },
    {
      "name": "审计里也没有这条消息的 allow 记录",
      "method": "GET",
      "url": "/api/privacy/audit?group_id={{groupId}}&decision=allow",
      "expect": {
        "status": 200,
        "json": {
          "records": {
            "$length": 0
          }
        }
      }
    }
  ]
}
---
# 失败场景：非法 task_id 请求不落库不记审计

## 操作
1. 建群拿频道。
2. 发消息 	ask_id: 123 → 400。
3. 查消息列表与 server 的 privacy 审计。

## 期望
- 400；列表里没有该内容；decision=allow 审计为空。
