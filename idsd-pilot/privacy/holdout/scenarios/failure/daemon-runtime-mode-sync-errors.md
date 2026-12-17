---
{
  "checks": [
    {
      "name": "同步出错不抛不污染缓存",
      "unit": "runtime-mode-sync-errors.ts"
    }
  ]
}
---
# 失败场景：同步失败不抛异常、保留已有覆盖

## 操作
1. 先在真 server 上缓存 enforce 覆盖。
2. 对不可达地址 `http://127.0.0.1:1` 同步。
3. 对临时 500 http server 同步。

## 期望
- 不可达：不抛，`{ok:false, error}`，已有 enforce 覆盖保留。
- 500：`{ok:false}` 且 `error` 含 `Failed to fetch privacy mode: 500`，覆盖仍保留。
