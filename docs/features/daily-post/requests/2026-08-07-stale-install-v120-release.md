# 使用者A 舊版事故定案 + v1.2.0 重打包發行(全員重裝)

> **Doc class**: Request ticket (date-prefixed non-lifecycle — per `@rules/docs-numbering.md`). Per-task work breakdown unit for progress tracking.
> **Created**: 2026-08-07
> **Status**: In Progress
> **Priority**: P1

## Background

2026-08-07 使用者A 失敗於「168 論壇回覆」:裸 Playwright 錯誤 `page.goto: net::ERR_ABORTED at http://www.168gamesf.com/thread-1029993-1-1.html`(附 Call log)。

### 根因調查結論:實際執行的仍是 7/18 修復前的舊版程式

使用者A 自述「已用最新版」,但決定性證據指向排程執行的那份程式沒有 safeGoto:

1. **錯誤訊息形狀(決定性)**:7/20 zip 內 `daily-post.js` 與現行原始碼逐字比對相同,文章頁換頁(daily-post.js:294)走 safeGoto,ERR_ABORTED 只可能以「`[168] 文章頁 換頁失敗（已重試 3 次，網址: …）：page.goto: …`」的包裝格式出現(daily-post.js:148-151;失敗通知直取 `err.message`,daily-post.js:631)。使用者A 收到的是無包裝的裸錯誤,新版程式無任何產生路徑(另兩處裸 `page.goto` 均為貓貓谷網址)。
2. **版本標記不能當證據(7/21 票證據修正)**:7/20 zip 的 `notify.js` 無版本標記、`package.json` 為 1.0.0 —— 版本標記 commit(0cc3f99)是 7/21 打包之後才進的,**從未重新打包發行**。所有使用者(含維護者本人)的通知都沒有 `v` 字樣,「缺版本標記 → 舊版」的推論不成立。
3. **操作面根因定案為「修復後的發行包未被排程執行」**(錯誤形狀可證);至於檔案系統層的確切機制,未檢視 使用者A 的排程動作路徑與安裝檔案無法斷定,**首要假說**為:zip 內帶資料夾層 + Windows「解壓縮全部」再包一層造成的雙層巢狀(新檔在內層、排程跑外層舊檔),或解壓到新位置而排程未重註冊。

錯誤本體仍是 2026-07-18 需求票的防 CC 守門頁撞車,程式碼無新缺陷,不需改碼。

### 更新程序已確認的事實(供發放指引)

- 排程任務名自首個發行包(55b36e0, 7/13)起固定為「貓貓谷每日推文」,`Register-ScheduledTask -Force` 以任務名為鍵覆寫 —— 換位置重跑 ①設定 不會產生兩條排程
- 帳密在安裝資料夾 `secrets.json`,不在 zip 內;整包移除 → 重跑設定精靈重填即可
- 舊資料夾須**先跑 ③移除.bat 再刪**(移除排程的腳本在資料夾裡;忘了做也會被新註冊覆寫,僅過渡期留孤兒排程)
- MotW 解除在 ①設定 的註冊流程內(register-task.ps1:11-24),純覆蓋檔案不重跑設定會被 Windows 警告視窗擋住背景執行

## Requirements

- 升版 1.1.0 → **1.2.0**(MINOR:新增隨機延遲功能,程式/設定資料完全向下相容 —— secrets.json、config.js 格式皆未變。依 [7/21 票](./2026-07-21-notify-version-tag.md) 2026-08-07 修訂後的規範:版號只看開發者視角的程式相容性,「發放程序需重跑①設定/整包重裝」屬發放面,不影響版號;維護者決策,原 2.0.0 方案取消),`package.json` + `package-lock.json` 同步
- 待 [zip 平放](./2026-08-07-zip-flat-structure.md) 與 [隨機延遲](./2026-08-07-random-schedule-delay.md) 兩票完成後,以 `打包.command` 重打 v1.2.0 zip
- 發放指引(給非開發者的更新步驟):舊資料夾跑 ③移除 → 刪舊資料夾 → 解壓新 zip(解壓縮全部)→ ①設定 重填 → ②立即測試
- 逐台確認全員升至 v1.2.0(心跳帶 `v1.2.0`);使用者A 為必要驗收對象(本次事故機器)
- 發行包僅限私下傳給頻道成員,不得上傳公開網路(zip 刻意內含 Discord webhook 的 `config.js`;若外流須輪替 webhook)

## Scope

| Scope | Description |
| ----- | ----------- |
| In    | 版本號、重打包、發放與逐台版本確認、7/21 票未竟發行 AC 的承接 |
| Out   | 程式碼修改(無新缺陷)、168 守門頁行為本身 |

## Related Files

| File | Action | Description |
| ---- | ------ | ----------- |
| `package.json` | Modify | 1.1.0 → 1.2.0 |
| `package-lock.json` | Modify | 版本同步 |
| `dist/貓貓谷每日推文.zip` | Regenerate | v1.2.0 發行包(平放結構 + 隨機延遲 + 版本標記通知) |

## Acceptance Criteria

- [ ] 兩張前置功能票(zip 平放、隨機延遲)均完成(平放已 Candidate Complete;隨機延遲餘 Windows 實機驗證)
- [x] 版本 1.2.0,重打包成功,zip 抽查全過(2026-08-07 `npm run test:dist` 七組 PASS:平放、必要檔+依賴、無機密、webhook、版本×3、內容=原始碼經打包規則逐位元組、node.exe PE;涵蓋 safeGoto/版本標記/RandomDelay/新文案 —— 內容一致性比對已隱含)
- [x] zip 抽查含 `config.js` 存在且 webhook 已設定(test:dist 第 4 組,require 驗值不輸出)
- [ ] 發放核對名單以發放當下 Discord 頻道成員為準並快照到本單;使用者A 必列;發放管道須為私訊/私人頻道並記錄於本單
- [ ] 發放後 3 天內逐台確認心跳含 `v1.2.0`;心跳缺席不等於未更新(可能關機或 notifyOnSuccess=false),需個別追問;使用者A 更新後連續成功(或失敗訊息帶 v1.2.0 + safeGoto 包裝,再開新單調查)
- [ ] 本票關閉時一併了結 [2026-07-21-notify-version-tag.md](./2026-07-21-notify-version-tag.md) 的發行 AC(v1.1.0 從未發放,由 v1.2.0 取代)

## Progress

| Phase | Status | Note |
| ----- | ------ | ---- |
| Analysis | Done | 2026-08-07 定案:舊版未生效於排程執行路徑;7/21 票「缺版本標記=舊版」證據修正 |
| Development | Done | 2026-08-07 版本 1.2.0 + v1.2.0 zip 打包完成 |
| Testing | In Progress | test:dist 自動抽查全過;待 Windows 實機註冊驗證(隨機延遲票 AC) |
| Acceptance | Pending | 發放後 Discord 逐台確認 |

## References

- 前置票:[2026-08-07-zip-flat-structure.md](./2026-08-07-zip-flat-structure.md)、[2026-08-07-random-schedule-delay.md](./2026-08-07-random-schedule-delay.md)
- 前案:[2026-07-18-safe-goto-retry.md](./2026-07-18-safe-goto-retry.md)(錯誤本體)、[2026-07-21-notify-version-tag.md](./2026-07-21-notify-version-tag.md)(版本標記;其發行 AC 由本票承接)
- 證據:7/20 zip 與現行原始碼比對(daily-post.js 一致、notify.js 無版本標記、package.json 1.0.0)
