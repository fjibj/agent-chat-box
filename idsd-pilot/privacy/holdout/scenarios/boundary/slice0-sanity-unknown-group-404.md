---
{
  "checks": [
    {
      "name": "读不存在的群",
      "method": "GET",
      "url": "/api/groups/group-does-not-exist",
      "expect": { "status": 404 }
    }
  ]
}
---
# 边界场景：评估器自检 —— 不存在的群返回 404

## 操作
1. 读一个不存在的群。

## 期望
- 返回 404 —— 说明评估器的状态码断言和错误路径都正常。
