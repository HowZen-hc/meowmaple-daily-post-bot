# 168 論壇換頁加入 safeGoto 自動重試(守門頁 / ERR_ABORTED 根治)

> **Doc class**: Request ticket (date-prefixed non-lifecycle — per `@rules/docs-numbering.md`). Per-task work breakdown unit for progress tracking.
> **Created**: 2026-07-18
> **Status**: In Progress
> **Priority**: P1

## Background

2026-07-18 04:00(台北時間)排程執行失敗於「168 論壇回覆」步驟:`page.goto: net::ERR_ABORTED`(`daily-post.js:176`)。實測確認 `168gamesf.com` 前面有一層防 CC 守門頁:無 cookie 的第一次請求只回 611 bytes 的空白頁,內含 `setTimeout(reload, 1001)` 一秒後自動重新整理,帶 cookie 的第二次請求才回真正頁面(128KB)。守門頁的自動重新整理與腳本的下一個換頁動作在毫秒級時間差內相撞時,導航被瀏覽器作廢,即 `ERR_ABORTED`。腳本每次執行都是全新 `newContext()`(無 cookie),因此每天必過守門頁,失敗與否取決於當天時間差,屬機率性故障。

註:2026-07-13 的 `8e4e740` 修過同症狀的撞車,但僅覆蓋「回覆後截圖」段(開新分頁);本次失敗的登入→文章頁路徑不在該修復範圍。

## Requirements

- 新增共用函式 `safeGoto(page, url, label)`:
  - `goto` 拋錯(`ERR_ABORTED` 等導航錯誤)時自動重試,最多 3 次,每次間隔 5 秒
  - `goto` 成功但載到守門頁(內容極短且含 `reload()` 腳本)時,等待其自動重新整理完成、確認拿到真頁面才回傳;逾時視同失敗進入重試
  - 重試耗盡才拋出原錯誤,錯誤訊息保留原網址與步驟資訊
- 168 論壇流程五處換頁全部改用 `safeGoto`:首頁(`daily-post.js:111`)、forum.php 驗證(`:156`)、文章頁(`:176`)、pid 截圖頁(`:245`)、後備截圖頁(`:284`)
- 保留 7/13 的「新分頁 + pid 截圖」機制,不回退

## Scope

| Scope | Description |
| ----- | ---------------------------------- |
| In    | `safeGoto` 共用函式、168 流程五處換頁替換 |
| Out   | 貓貓谷(meowms.net)的換頁(無守門頁證據,暫不動)、整輪排程層級的失敗重跑(另案評估) |

## Related Files

| File | Action | Description |
| -------------------- | ------ | -------------------- |
| `daily-post.js` | Modify | 新增 `safeGoto`,替換 168 流程五處 `page.goto` |

## Acceptance Criteria

- [x] `safeGoto` 對導航錯誤自動重試,最多 3 次、間隔 5 秒,重試耗盡才拋錯(首次 + 3 次重試 = 4 次嘗試,模擬測試 hits=4 驗證)
- [x] `safeGoto` 能辨識守門頁(611B 空白頁 + reload 腳本)並等到真頁面才放行(特徵涵蓋 `location.reload` 與 `setTimeout("reload()")` 兩種寫法;真實網站煙霧測試通過)
- [x] 168 流程五處 `page.goto` 全數改用 `safeGoto`,無遺漏(雙審查逐一確認;meow 兩處為範圍外,維持原樣)
- [x] pid 截圖邏輯行為不變(仍開新分頁、仍以 `#post_{pid}` 為目標)
- [x] 失敗通知訊息仍能辨識失敗步驟與網址(label + 網址寫入最終錯誤訊息,原始錯誤保留於 `cause`)
- [ ] 「② 立即測試.bat」等效流程(本機手動執行)完整走通一次 —— 會真的發文,保留給使用者手動執行
- [x] Pass /codex-review-fast(第一輪 4 P1 → 修復 → 覆核雙審 ✅ Ready,0 findings)

## Progress

| Phase      | Status | Note |
| ---------- | ------ | ---- |
| Analysis   | Done   | 2026-07-18 會話中完成根因診斷(curl 實測守門頁行為) |
| Development | Done  | `safeGoto` 實作完成,五處換頁已替換;review 一輪修復 4 P1 + 2 P2 + 3 Nit |
| Testing    | Done   | 模擬三情境(守門頁/斷線重試/重試耗盡)全過;最終版真實網站唯讀煙霧測試通過;precommit(語法檢查替代)通過 |
| Acceptance | In Progress | 待使用者以「② 立即測試.bat」實際走通一次(會真的發文,不由自動化代跑) |

## References

- 根因診斷:2026-07-18 會話 —— curl 兩次請求對照(第一次 611B 守門頁、第二次 128KB 真頁面)
- 前次相關修復:commit `8e4e740` — fix: target own 168 reply by pid when screenshotting(僅覆蓋截圖段)
