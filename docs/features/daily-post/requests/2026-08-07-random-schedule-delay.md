# 排程啟動時間隨機延遲 0–59 分

> **Doc class**: Request ticket (date-prefixed non-lifecycle — per `@rules/docs-numbering.md`). Per-task work breakdown unit for progress tracking.
> **Created**: 2026-08-07
> **Status**: In Progress
> **Priority**: P2

## Background

現行排程固定整點觸發(如 09:00),多台機器同時打論壇。維護者要求:每天實際啟動時間在使用者設定時刻後隨機加 0–59 分(設 09:00 → 實跑 09:00–09:59),且**每天重新隨機**,不是註冊時抽一次就固定。

注意既有 `-StartWhenAvailable` 的補跑行為:時段承諾僅在「該時段內電腦開機」時成立;若整個時段都關機,醒來後會盡快補跑(可能落在時段外)。此為既有行為,保留不變,但所有使用者文案都要帶這個但書。

技術選型:用 Windows 排程器原生 `-RandomDelay`(每次觸發重抽,符合「每天不同」需求),而非程式內 sleep —— 排程有 15 分鐘執行上限(`register-task.ps1:36`),程式內睡 59 分鐘會被強制終止。

## Requirements

- `register-task.ps1` 觸發器加 `-RandomDelay (New-TimeSpan -Minutes 59)`
- `setup.js` 完成頁文案「已排定每天 X:00 自動執行」→「每天 X:00–X:59 間隨機時間執行;若該時段電腦關機,開機後會自動補跑」
- `說明.txt` 同步說明隨機延遲 + 關機補跑行為(避免使用者以為排程壞掉沒準時跑)

## Scope

| Scope | Description |
| ----- | ----------- |
| In    | `register-task.ps1` 觸發器、`setup.js` 完成頁文案、`說明.txt` |
| Out   | 延遲上限可設定化(寫死 59 分)、非 Windows 平台 |

## Related Files

| File | Action | Description |
| ---- | ------ | ----------- |
| `register-task.ps1` | Modify | `New-ScheduledTaskTrigger -Daily -At $time -RandomDelay (New-TimeSpan -Minutes 59)`(現 register-task.ps1:33) |
| `setup.js` | Modify | 完成頁「每天 X:00」→「每天 X:00–X:59 間隨機時間」 |
| `說明.txt` | Modify | 說明啟動時間為隨機延遲 |

## Acceptance Criteria

- [ ] 發放前於 Windows 實機(維護者自有機器)跑 ①設定 註冊,以 `Export-ScheduledTask -TaskName '貓貓谷每日推文'` 驗證 XML 含 `RandomDelay PT59M`(macOS 開發機無法驗證,此為發行前置門檻)
- [ ] 每日觸發時間非固定 —— 觀察性證據而非硬性判準(隨機本可重複):發行後 7 天由 Discord 心跳時間戳觀察,同一台到達分鐘全數相同才視為異常並調查
- [x] setup 完成頁與 `說明.txt` 文案與行為一致(含關機補跑但書、「每天重新隨機、時間不固定」不過度承諾;test/schedule-random-delay.test.js 情境1b–3 守護)
- [x] 既有測試(safeGoto / locateOwnPost / notify)不受影響(npm test 四套全過)
- [x] Pass /codex-review-fast(三輪迭代後 ✅ Ready,0 findings)

## Progress

| Phase | Status | Note |
| ----- | ------ | ---- |
| Analysis | Done | 2026-08-07 選型定案:排程器原生 RandomDelay,排除程式內 sleep(15 分鐘執行上限) |
| Development | Done | 2026-08-07 register-task.ps1 -RandomDelay + setup/說明 文案;/codex-test-review ✅、/codex-review-fast ✅ |
| Testing | In Progress | macOS 靜態驗證完成(schedule-random-delay 5 檢查:1/1b/2/3/4);待發放前 Windows 實機註冊驗證(AC 第一項)+ 發行後心跳觀察 |
| Acceptance | Pending | 併入 v1.2.0 發行票驗收 |

## References

- 發行票:[2026-08-07-qqq-stale-install-v120-release.md](./2026-08-07-qqq-stale-install-v120-release.md)
- `register-task.ps1:33-36` 觸發器與 15 分鐘執行上限
- Microsoft 文件:[New-ScheduledTaskTrigger `-RandomDelay`](https://learn.microsoft.com/powershell/module/scheduledtasks/new-scheduledtasktrigger)(每次觸發重抽延遲)
