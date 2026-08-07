# 通知帶版本號(釐清 7/21「三機失敗」實為舊版未更新)

> **Doc class**: Request ticket (date-prefixed non-lifecycle — per `@rules/docs-numbering.md`). Per-task work breakdown unit for progress tracking.
> **Created**: 2026-07-21
> **Status**: In Progress
> **Priority**: P2

## Background

2026-07-21 三位使用者失敗於「168 論壇回覆」:使用者B(上午 9:00)、使用者C與 使用者D(中午 12:00),錯誤同為 `locator.waitFor: Timeout 15000ms exceeded — waiting for locator('#post_XXXXXXX')`;使用者E(上午 10:00)成功。

### 根因調查結論:非新 bug,是舊版程式未更新

**決定性證據:使用者(維護者)當日確認,三台失敗機器都尚未安裝 7/20 的新包。** 以下為確認前的旁證(交叉支持同一結論):

1. **失敗 pid 事後全部可定位**:當日 12:13 對三個失敗 pid 實測 findpost 重導向,均正確落地且頁上確有 `#post_{pid}`(僅證明「事後可定位」,非當下版本)。

   | 使用者 | pid | 論壇貼文時間 | 失敗通知時間 | 12:13 findpost 實測 |
   | ------ | --- | ---------- | ----------- | ------------------- |
   | 使用者B | 31369961 | 09:00 | 上午 9:00 | 301 → page=23355,頁上有該 post |
   | 使用者C | 31370367 | 12:00 | 中午 12:00 | 301 → page=23357,頁上有該 post |
   | 使用者D | 31370368 | 12:00 | 中午 12:00(同組訊息) | 301 → page=23357,頁上有該 post |
   | 使用者E(對照,新版) | – | 10:00 | ✅ 成功 | – |

2. **時間差旁證(支持、非充分)**:新版 `locateOwnPost` 走完整候選鏈需 ≥55 秒(3 候選 × 15 秒等待 + 2×5 秒間隔,另加換頁時間;回應網址 finalUrl 沒帶 pid(但內文解析得到)時候選只有 2 個 findpost、候選在 safeGoto 就失敗時會更短,故非鐵證);論壇貼文時間(伺服器時鐘實測誤差 ±1 秒)為 9:00 / 12:00,Discord 失敗通知(失敗當下即送)同分鐘送達 —— 與舊版「單次 goto + 15 秒即拋錯」的節奏吻合,新版典型路徑難以擠進同一分鐘。
3. **對照組**:7/20 失敗回報者使用者E(當時唯一確定拿到新包的使用者)於 7/21 排程成功 —— 7/20 findpost 修正的現場驗收通過。

### 暴露的真正缺陷

通知訊息無版本資訊,新舊版在同一步驟的失敗訊息一字不差,無法從 Discord 分辨「已修好的 bug 在舊版重現」與「新版的新 bug」—— 版本最終靠維護者逐台確認才定案,確認前只能靠貼文時間戳與失敗耗時等旁證猜測。

## Requirements

- `notify.js` 每則通知(成功/失敗/警告 + 帳密檢查測試訊息)帶上 `package.json` 版本:`[GAME_ID vX.Y.Z]`,心跳訊息即可看出誰還沒更新
- 版本讀取失敗顯示 `v?`,不影響通知本身
- 版本規範依 [semver](https://semver.org):MAJOR=程式/資料不相容變更(如 secrets.json、config.js 格式改變導致舊設定不能沿用)、MINOR=向下相容新功能、PATCH=向下相容修 bug。本次 1.0.0 → **1.1.0** 屬 MINOR(通知新增版本標記功能;7/20 findpost 修正單獨看是 PATCH,但當時未升版,一併涵蓋於 1.1.0)。之後每次重打包發行前必升版。(2026-08-07 修訂:原例示「需重跑①設定=MAJOR」取消 —— 使用者為非開發者、發放本就走整包重裝流程,重跑①屬發放程序而非程式不相容,版號只看開發者視角的相容性;維護者決策)
- 回歸測試:訊息含 ID+版本、無 GAME_ID 仍帶版本、三個通知出口實發驗證、版本 fallback 兩分支

## Scope

| Scope | Description |
| ----- | ---------------------------------- |
| In    | `notify.js` 訊息格式、`check-credentials.js` 測試訊息格式、`package.json` + `package-lock.json` 版本、通知回歸測試 |
| Out   | `locateOwnPost` 再強化(findpost 實測仍準,維持原樣)、自動更新機制 |

## Related Files

| File | Action | Description |
| -------------------- | ------ | -------------------- |
| `notify.js` | Modify | 新增 `buildMessage(icon, msg)`,訊息帶 `[ID vX.Y.Z]`;匯出 `_config` 供測試覆寫 |
| `check-credentials.js` | Modify | 測試訊息改走 `buildMessage`(review 發現的漏網 `notify.post` 呼叫點) |
| `package.json` | Modify | 版本 1.0.0 → 1.1.0;test script 加入新測試 |
| `package-lock.json` | Modify | 版本同步 1.1.0 |
| `test/notify-version.test.js` | New | 通知版本標記 5 情境回歸測試 |

## Acceptance Criteria

- [x] 通知格式 `❌ [遊戲ID v1.1.0] 2026-07-21 失敗於...`(三種等級 + 帳密檢查測試訊息皆帶版本)
- [x] 無 GAME_ID / 版本讀取失敗皆不影響訊息組成(fallback `v?` 兩分支測試,helper 層驗證;實發路徑由下一項的情境 3 覆蓋)
- [x] 本機回歸測試 5 情境全過(情境 3 攔截 https 走完整 post 序列化路徑實測三個通知出口;其餘為 buildMessage helper 層驗證),既有兩套測試(safeGoto / locateOwnPost)不受影響
- [ ] 重新打包 v1.1.0 並私傳給所有使用者;發放核對名單以「發放當下」的 Discord 頻道成員為準並快照到本單(成員會變動,不快照日後無法稽核),使用者B、使用者C、使用者D 三台為必要(本次事故機器),使用者E已是新版仍需升至 1.1.0
- [ ] 發放後 3 天內於 Discord 逐台確認心跳含 `v1.1.0`;心跳缺席不等於未更新(可能關機或 notifyOnSuccess=false),需個別追問;確認完成前本單不關
- [x] Pass /codex-test-review(首輪 3 P1 → 補測試/同步 lockfile;複審 ✅ Tests sufficient)
- [x] Pass /codex-review-fast(首輪 1 P1 check-credentials 漏帶版本 + 1 P2 lockfile → 修復;複審 ✅ Ready 0 findings)
- [x] Pass /precommit(lint/build 無 script 跳過;測試 11 情境全過)

## Progress

| Phase      | Status | Note |
| ---------- | ------ | ---- |
| Analysis   | Done   | 2026-07-21 根因定案:舊版未更新(維護者逐台確認;時間差與 findpost 實測為旁證) |
| Development | Done  | `buildMessage` + 版本 1.1.0;review 迴圈補 check-credentials 呼叫點與 lockfile |
| Testing    | Done   | notify 5 情境 + 既有 6 情境全過;/codex-test-review ✅ |
| Acceptance | Pending | 待重打包發行、Discord 觀察各機版本 |

## References

- 前案:[2026-07-20-locate-own-post-findpost.md](./2026-07-20-locate-own-post-findpost.md)(findpost 修正本體;其驗收由 7/21 使用者E實跑補齊)
- 根因證據:使用者當日確認三台失敗機器未更新(決定性)+ 7/21 Discord 通知截圖(失敗與貼文同分鐘,旁證)+ 當日 12:13 findpost 唯讀實測(Background 表格,三 pid 均正確落地)
- 版本規範:<https://semver.org>(本專案自 v1.1.0 起採用)
