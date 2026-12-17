---
{
  "checks": [
    {
      "name": "缺 text 返回 400",
      "method": "POST",
      "url": "/api/privacy/classify",
      "body": {},
      "expect": { "status": 400 }
    },
    {
      "name": "text 不是字符串返回 400",
      "method": "POST",
      "url": "/api/privacy/classify",
      "body": { "text": 123 },
      "expect": { "status": 400 }
    }
  ]
}
---
# 失败场景：分类接口的参数校验

## 操作
1. POST `/api/privacy/classify` 不带 text。
2. POST 一个数字当 text。

## 期望
- 两次都返回 400。
