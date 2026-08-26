# 貓貓谷登入選擇器被全站註冊彈窗攔截(填欄位 / 登入判定 / 導頁重試)

> **Doc class**: Request ticket (date-prefixed non-lifecycle — per `@rules/docs-numbering.md`). Per-task work breakdown unit for progress tracking.
> **Created**: 2026-08-26
> **Status**: Candidate Complete
> **Note**: 9/9 驗收條件已勾選(其中 8 條為非品質閘門,第 9 條為 `/codex-review-fast` → `/precommit` 閘門)。AC-trace 對 8 條非閘門條件全判 COVERED,但第 3、8 條信心度為 Medium(非 High),故為 Candidate Complete 而非 Completed。實跑驗收待使用者執行。
> **Priority**: P0

## Background

2026-08-26 貓貓谷(meowms.net)改版,在**全站共用 header** 加入隱藏的註冊 modal。`signin.php` 原始 HTML 中 `#modal-username`(offset 53647)排在真正的 `#username`(offset 63312)之前,因此 `daily-post.js:421` 的 `input[type="text"].first()` 選到隱藏欄位,`fill()` 等 30 秒後拋 `element is not visible`。

同一天 Discord 通知可見分界:`[QQQ]` 01:25 成功、`[帥嘲]` 05:48 失敗 —— 同版本 v1.2.0、不同機器,差別只在網站改版落在兩者之間(排程有 ±59 分隨機延遲,`register-task.ps1:33`)。改版後**所有機器都會失敗**,且失敗訊息會被誤讀成帳密錯誤。

連帶發現:`:439`/`:463` 以「頁面上有 `input[type="password"]`」判定未登入,而全站每頁都有隱藏的 `#modal-password`(首頁實測),此判定已永久成立 —— 修好填欄位後會立刻卡在這裡。

## Requirements

- 帳號 / 密碼填寫改為鎖定登入表單範圍(`form[action*="signin"]` 內的 `input[name="username"]` 與 `input[name="password"]`),不使用中文 placeholder 當選擇器(文案易隨改版變動)
- 登入按鈕同樣鎖定登入表單,避免與 modal 的註冊按鈕競爭
- `:439` / `:463` 的「是否仍未登入」判定,改為只計算登入表單內(或可見)的密碼欄
- 貓貓谷兩處 `page.goto`(`:416` signin、`:449` post_review)改用既有的 `safeGoto`(`GOTO_RETRIES=3`、`GOTO_TIMEOUT_MS=30000`)—— 實測該站當前極不穩定(單次載入 5s / 8.6s / 14.2s / 42s,5 次中 1 次逾時)
- **改用 `safeGoto` 不得弄丟 `post_review` 的 HTTP 狀態檢查**:現行 `:448-454` 取 `page.goto()` 的 `Response` 並以 `reviewResp.ok()` 擋掉錯誤頁(否則錯誤頁沒有 `.status-available`,會被誤判成「今日已推文」而發假成功通知),但 `safeGoto` 兩個 `return` 皆為裸 return(回傳 `undefined`)。需二選一並補測試:讓 `safeGoto` 回傳最終導航的 `Response`(守門頁放行後以 reload 後的結果為準,取不到則回傳 `null`,呼叫端維持現行「取不到就不擋」的寬鬆語意),或在導頁後另做一次明確的 HTTP 狀態檢查
- 找不到登入表單時,錯誤訊息需明確指向「網站可能改版」,與「帳號或密碼錯誤」區分開
- 重新打包 `dist/貓貓谷每日推文.zip` 並 bump 版本,讓 Discord 通知的版本號可辨識各機器是否已更新

## Scope

| Scope | Description |
| ----- | ----------- |
| In    | `daily-post.js` 貓貓谷登入流程(`checkMeowMaple`)、對應回歸測試、重新打包發版 |
| Out   | 168 論壇流程(未受影響,已有 `safeGoto`)、`submitToMeowMaple` 的推文表單選擇器(本次未報錯,但同屬改版風險 —— 另案評估)、網站不穩定的排程層級重跑(維持現況) |

## Related Files

| File | Action | Description |
| ---- | ------ | ----------- |
| `daily-post.js` | Modify | `checkMeowMaple` 填欄位 / 登入判定 / 導頁改 `safeGoto` / 錯誤訊息 |
| `test/meow-login-selector.test.js` | Add | 回歸測試(本機 HTTP 伺服器模擬 modal-first 結構,比照 `test/safe-goto.test.js` 作法,以 `CONFIG.meow.baseUrl` 指向測試伺服器) |
| `package.json` | Modify | 版本 bump + 新測試檔加入 `npm test` |
| `dist/貓貓谷每日推文.zip` | Rebuild | 重新打包發行 |

## Acceptance Criteria

- [x] 帳號 / 密碼 / 登入按鈕皆鎖定登入表單範圍,頁面存在隱藏 modal 時仍能正確填入並送出
- [x] 登入成功判定不再被全站隱藏的 `#modal-password` 誤判為「未登入」
- [x] 貓貓谷兩處導頁改用 `safeGoto`,單次逾時會自動重試而非整輪失敗
- [x] `post_review` 的 HTTP 錯誤頁仍會被擋下並拋錯,不會退化成「今日已推文」的假成功(測試:伺服器回 500,斷言拋錯而非回報已推文)
- [x] 找不到登入表單時的錯誤訊息與「帳密錯誤」可區分,通知訊息看得出是改版
- [x] 回歸測試:模擬 modal 排在真欄位之前的頁面,斷言填入的是 `#username` 而非 `#modal-username`(刪掉修復後測試必須轉紅)
- [x] 回歸測試:模擬登入後頁面仍含隱藏 `#modal-password`,斷言判定為「已登入」
- [x] `npm test` 與 `npm run test:dist` 全過,重新打包後 zip 內 `daily-post.js` 與原始檔一致
- [x] Pass `/codex-review-fast` → `/precommit`

## Progress

| Phase | Status | Note |
| ----- | ------ | ---- |
| Analysis | Done | 2026-08-26 會話:Playwright 實測現場 DOM,5 次抽樣 HTML 位元組完全一致(92451B),排除間歇性;關閉 JS 後順序不變 → 伺服器端渲染 |
| Development | Done | `checkMeowMaple` 鎖定登入表單、登入判定改可見密碼欄、兩處導頁改 `safeGoto`(回傳 Response 以保留 HTTP 檢查);版本 1.2.0 → 1.2.1,zip 已重打包 |
| Testing | Done | 新增 `test/meow-login-selector.test.js`(5 情境);`npm test` exit=0 五檔全過,`npm run test:dist` 7/7。三處修復逐一做過反轉檢查,各自只讓對應情境轉紅 |
| Acceptance | In Progress | 需使用者以「② 立即測試.bat」實際走通一次(會真的發文,不由自動化代跑) |

## References

- 根因診斷:2026-08-26 會話 —— 原始 HTML `modal-username` @53647 早於 `id="username"` @63312;首頁亦含 `#modal-password`
- 失敗證據:Discord 通知 `[QQQ v1.2.0]` 01:25 成功 / `[帥嘲 v1.2.0]` 05:48 失敗(格式見 `notify.js:36-39`)
- 審查記錄:doc review 2 輪 ✅ Mergeable;code review 3 輪 ✅ Ready(`gate_reason=NONE`);AC-trace ✅ Adequate(gaps 無);`/precommit` ✅ PASS
- 推翻既有決定:`requests/2026-07-18-safe-goto-retry.md` § Scope 將「貓貓谷換頁」列為 Out(當時無守門頁證據);本次因該站穩定度惡化而納入
