# 打包改平放結構(消除解壓雙層資料夾陷阱)

> **Doc class**: Request ticket (date-prefixed non-lifecycle — per `@rules/docs-numbering.md`). Per-task work breakdown unit for progress tracking.
> **Created**: 2026-08-07
> **Status**: Candidate Complete
> **Priority**: P2

## Background

現行 zip 內自帶一層「貓貓谷每日推文/」資料夾(`打包.command` 壓縮時以 `dist/` 為相對基準),而 Windows「解壓縮全部」預設又會再建一層以 zip 檔名命名的資料夾,解壓結果變成 `貓貓谷每日推文\貓貓谷每日推文\…` 雙層巢狀。外層是空殼,程式與 bat 都在內層。

這個結構是「以為更新了、其實排程還在跑舊檔案」事故的溫床 —— 2026-08-07 使用者A 舊版事故(見 [2026-08-07-qqq-stale-install-v120-release.md](./2026-08-07-qqq-stale-install-v120-release.md))的最可能成因即為此;維護者本人也踩過同樣的雙層困惑。

維護者已決策:改平放,不需顧慮「不用解壓縮全部、直接拖檔案」的散落情境,說明文件講清楚即可。

## Requirements

- zip 內不再包資料夾層,檔案直接位於 zip 根目錄:「解壓縮全部」後得到單層「貓貓谷每日推文\」資料夾,`① 設定.bat` 直接可見
- `說明.txt` 解壓步驟同步改寫(強調用「解壓縮全部」)
- 順帶修正 `說明.txt` 帳密聲明過寬問題(review 發現):「不會上傳到任何地方」→「只存在本機 `secrets.json`、僅送往兩個登入網站,不會進 Discord 通知或發行包」

## Scope

| Scope | Description |
| ----- | ----------- |
| In    | `打包.command` 壓縮相對基準、`說明.txt` 解壓說明 |
| Out   | 自動更新機制、安裝器(exe/msi) |

## Related Files

| File | Action | Description |
| ---- | ------ | ----------- |
| `打包.command` | Modify | `os.path.relpath(full, out)` → `os.path.relpath(full, stage)`(現 打包.command:76) |
| `說明.txt` | Modify | 解壓步驟改為「解壓縮全部 → 進入貓貓谷每日推文資料夾(單層)」;帳密聲明改為「只存本機 secrets.json、僅送兩個登入網站」 |

## Acceptance Criteria

- [x] 重打包後檢查:所有路徑無 `貓貓谷每日推文/` 前綴(自動化於 `npm run test:dist` 第 1 組,2026-08-07 對 v1.2.0 包實測 PASS)
- [x] 非 ASCII 檔名 UTF-8 旗標行為不變(沿用 python zipfile;test:dist 以 UTF-8 檔名直接讀取 bat 檔成功即證)
- [x] `說明.txt` 敘述與新結構一致(解壓步驟文案為人工核對;zip 端與原始碼逐位元組一致由 test:dist 第 6 組保證),帳密聲明已修正(test/schedule-random-delay.test.js 情境4 守護)
- [x] Pass /codex-review-fast(與隨機延遲票同輪:首輪 4 P2+1 P3 → 修復;二輪 2 P2 → 修復;三輪 ✅ Ready)

## Progress

| Phase | Status | Note |
| ----- | ------ | ---- |
| Analysis | Done | 2026-08-07 根因定位:改動前的 打包.command:73(現 76)相對基準為 `out` 而非 `stage` |
| Development | Done | 2026-08-07 打包.command:76 改 relpath 基準為 stage |
| Testing | Done | 2026-08-07 test:dist 對 v1.2.0 新包全 PASS;/codex-test-review ✅ |
| Acceptance | Pending | 併入 v1.2.0 發行票驗收(發放後由使用者端實際更新確認) |

## References

- 事故票:[2026-08-07-qqq-stale-install-v120-release.md](./2026-08-07-qqq-stale-install-v120-release.md)
- 打包相容性既往坑:bat 純 ASCII / ps1 BOM / zip UTF-8 旗標(見 `打包.command` 內註解)
