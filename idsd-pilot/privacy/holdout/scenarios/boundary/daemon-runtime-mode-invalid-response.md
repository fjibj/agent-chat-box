---
{
  "checks": [
    {
      "name": "非法响应不污染缓存；source=env 视作无覆盖",
      "unit": "runtime-mode-invalid-response.ts"
    }
  ]
}
---
# 边界场景：非法模式响应与 source=env

## 操作
1. 先缓存 enforce 覆盖。
2. 临时 http server 依次回 `{mode:'bogus',source:'runtime'}`、`['enforce']`、`{mode:'enforce',source:'env'}` 并各同步一次。

## 期望
- 前两个：`{ok:false, error:'Invalid privacy mode response'}`，缓存仍 enforce。
- 第三个：`{ok:true, runtime_mode:null, mode:'enforce', source:'env'}`，缓存清为 null。
