# 截圖定位改用 findpost 現算頁碼(修 7/20「找不到自己留言」)

> **Doc class**: Request ticket (date-prefixed non-lifecycle — per `@rules/docs-numbering.md`). Per-task work breakdown unit for progress tracking.
> **Created**: 2026-07-20
> **Status**: Done
> **Priority**: P1

## Background

2026-07-20 使用者(使用者E/Yujun)排程失敗於「168 論壇回覆」:`locator.waitFor: Timeout 15000ms exceeded — waiting for locator('#post_31365667')`。診斷 log 顯示回覆已成功(status=200、解析到 pid),但依回覆回應 finalUrl 的 `page=23321` 落地後,該頁只有較舊的留言(post_31364891~31365045),自己那則不在頁上。

實測驗證根因:Discuz 的 `findpost` 重導向(`forum.php?mod=redirect&goto=findpost&ptid=<tid>&pid=<pid>`)對同一 pid 回答 **page=23322** —— 回覆當下算的頁碼在凌晨大量同時回覆 + 版方持續清樓(頁碼位移)下會過期,不能拿來當定位依據。另確認:該樓貼文事後會被版方刪除(7/20 的 pid 兩天後已不存在),清樓即頁碼飄移的來源。

附帶澄清:使用者回報 `https://www.168gamesf.com` 連不上(ERR_CONNECTION_REFUSED)—— 網站未開 443/HTTPS,程式全程走 http://,與本故障無關。

## Requirements

- 新增 `locateOwnPost(page, pid, candidateUrls)`:依序嘗試候選網址,每個候選 `safeGoto`(單次,不內層重試)+ 等待 `#post_{pid}` 15 秒;落空印診斷(落地網址 + 該頁 pid 清單),隔 5 秒換下一個;全部落空才拋錯
- 候選順序:`findpost`(載入當下現算頁碼)→ 回覆 finalUrl(備援)→ `findpost` 再一次(吸收資料庫延遲)
- `safeGoto` 增加可選 `maxRetries` 參數(預設 3,既有呼叫點行為不變);locate 路徑用 0,避免雙層重試相乘撞上排程 15 分鐘上限
- 空候選清單明確拋錯

## Scope

| Scope | Description |
| ----- | ---------------------------------- |
| In    | `locateOwnPost` 候選重試、`safeGoto` maxRetries 參數化 |
| Out   | 無 pid 時的後備截圖路徑(page=99999,維持原樣)、整輪排程失敗重跑 |

## Related Files

| File | Action | Description |
| -------------------- | ------ | -------------------- |
| `daily-post.js` | Modify | 新增 `locateOwnPost` + `safeGoto` maxRetries;pid 定位改多候選 |
| `test/safe-goto.test.js` | New | safeGoto 三情境回歸測試(守門頁/斷線重試/重試耗盡) |
| `test/locate-own-post.test.js` | New | locateOwnPost 三情境回歸測試(重現 7/20 過期頁情境) |
| `package.json` | Modify | 新增 `npm test` 腳本,precommit 從此有真測試可跑 |

## Acceptance Criteria

- [x] `findpost` 為第一優先定位來源,finalUrl 降為備援(候選 [findpost, finalUrl, findpost])
- [x] 任一候選導航失敗或找不到目標,換下一個候選;全部落空才拋錯(Codex P1 修正後驗證)
- [x] 每次落空印出落地網址與該頁 pid 清單(診斷不退化)
- [x] `safeGoto` 既有呼叫點行為不變(舊 3 情境回歸測試維持全過)
- [x] 最壞耗時受控:locate 路徑內層 maxRetries=0,不與候選迴圈相乘
- [x] 本機回歸測試 3 情境(findpost 一次到位/過期頁後重試/全數落空拋錯)全過
- [x] 真實網站唯讀驗證:findpost 對現存 pid 正確落地並找到 `#post_{pid}`
- [x] 使用者端實際排程/「② 立即測試」走通一次(2026-07-21 使用者E以新版排程實跑成功;7/20 失敗者即同一人,現場驗證通過)
- [x] Pass /codex-review-fast(第一輪 1 P1 → 修復;副審 2 P2 + 1 Nit → 修復;終審 ✅ Ready 0 findings)

## Progress

| Phase      | Status | Note |
| ---------- | ------ | ---- |
| Analysis   | Done   | 2026-07-20 根因驗證:findpost 現算 page=23322 vs finalUrl 過期 page=23321 |
| Development | Done  | `locateOwnPost` + `safeGoto` maxRetries;review 迴圈修 1 P1 + 2 P2 + 1 Nit |
| Testing    | Done   | 兩套本機回歸(6 情境)全過;真實網站唯讀 findpost 定位成功 |
| Acceptance | Done | 2026-07-21 使用者E新版實跑成功;其餘未更新機器見 [2026-07-21-notify-version-tag.md](./2026-07-21-notify-version-tag.md) |

## References

- 前案:[2026-07-18-safe-goto-retry.md](./2026-07-18-safe-goto-retry.md)(守門頁 / ERR_ABORTED;本次 log 可見 safeGoto 實戰救回一次換頁逾時)
- 根因證據:7/20 使用者 log 截圖(finalUrl page=23321 落地全是舊留言)+ findpost 實測 301 → page=23322
