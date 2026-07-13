# daily-post

每日推文自動化工具 — 自動在 168 論壇（Discuz）留言並提交到貓貓谷推文系統。
支援打包給**非開發者朋友（Windows）**使用：解壓 → 雙擊設定 → 填表 → 每天自動跑，出錯/成功都會通知維護者。

## 流程

```mermaid
sequenceDiagram
    participant S as Script
    participant M as 貓貓谷
    participant F as 168 論壇
    participant D as Discord

    S->>M: 登入 + 檢查今日推文狀態
    alt 已推文
        M-->>S: 已提交過
        S->>D: ✅ [遊戲ID] 今日已推文（心跳）
    else 未推文
        S->>F: 登入 → 留言 → 截圖
        S->>M: 上傳截圖 + 提交推文
        alt 成功
            S->>D: ✅ [遊戲ID] 推文完成
        else 失敗
            S->>D: ❌ [遊戲ID] 失敗於某步驟（已濾帳密）
        end
    end
```

---

## A. 給非開發者朋友（Windows）

發行包內容：

```
貓貓谷每日推文/
├─ node.exe            ← 可攜版 Node（免安裝）
├─ node_modules/       ← 依賴（含 playwright，不含 Chromium）
├─ daily-post.js
├─ setup.js
├─ check-credentials.js ← 實際登入驗證帳密（唯讀，不發文）
├─ config.js
├─ register-task.ps1    ← 註冊排程（S4U 背景執行；不允許 S4U 時退回 Interactive）
├─ run-hidden.vbs       ← 排程用隱藏視窗啟動器（Interactive 也不閃 CMD）
├─ unregister-task.ps1  ← 移除排程
├─ notify.js
├─ ① 設定.bat           ← 送出時自動驗證帳密，錯誤當場擋下
├─ ② 立即測試.bat
├─ ③ 移除.bat           ← 不想用了：刪排程 + 可直接刪資料夾
├─ ④ 檢查帳密.bat       ← 隨時重驗帳密 + 發 Discord 測試訊息
└─ 說明.txt
```

**使用步驟：**

1. 解壓縮整個資料夾（放桌面即可）。
2. 雙擊 **「① 設定.bat」** → 會自動打開瀏覽器表單，填入：
   - 排程時間（每天幾點）
   - 遊戲 ID、貓貓谷帳號密碼（＝遊戲帳號密碼）
   - Discuz（168 論壇）帳號密碼
3. 按「儲存並設定排程」→ 完成。之後每天會自動執行（當下沒開機，開機後會補跑）。
4. 想馬上測一次：雙擊 **「② 立即測試.bat」**（會顯示瀏覽器讓你看過程）。

> 瀏覽器用系統已安裝的 **Chrome 或 Edge**，不需另外下載。
> 帳號密碼只存在你自己電腦的 `secrets.json`，不會上傳；**請勿把整個資料夾分享給別人**。

---

## B. 維護者：如何打包發行

1. 在本機把依賴裝好（**不含 Chromium**，因為改用系統 Chrome/Edge）：
   ```bash
   npm install --omit=dev   # 或 npm install
   ```
   Mac 上裝的 `node_modules` 可直接在 Windows 用（唯一原生檔 `fsevents` 是 macOS
   專用、本專案沒用到，打包時會自動移除）。
2. 下載 **Windows 可攜版 Node**（[nodejs.org](https://nodejs.org/en/download) 的 Windows Binary .zip），
   解壓後把裡面的 `node.exe` 放進專案根目錄。
3. 設定 Discord 通知：`cp config.example.js config.js`，在 `config.js` 填入你的 webhook 網址（見下）。
   `config.js` 已被 `.gitignore` 忽略，不會上傳（公開 repo 才不會洩漏網址）。
4. 雙擊 **`打包.command`**（或終端機 `./打包.command`）→ 產出 `dist/貓貓谷每日推文.zip`。
   腳本會自動帶入 `node_modules/`、`node.exe`、`config.js`，並**排除** `secrets.json`、
   `.env`、`logs/`、`screenshots/` 等；中文檔名以 UTF-8 打包，Windows 解壓不會亂碼。
5. 把產出的 zip **私下**傳給朋友（內含 webhook，勿上傳公開網路）。`dist/` 已被 `.gitignore` 忽略。

### 設定 Discord webhook

`webhook` 不是程式，只是一條 Discord 頻道給的網址：

1. Discord 建一個**專用監控伺服器**（或用版主給你的**私密**頻道）。
2. 頻道齒輪 → 整合 → Webhook → 新增 → 複製網址。
3. 貼到 `config.js` 的 `discordWebhookUrl`。

所有朋友共用你這一條網址，訊息會標上 `[遊戲ID]`，你就知道是誰。留空時通知會自動略過，不影響推文。

`config.js` 其他選項：

| 選項 | 說明 |
|------|------|
| `notifyOnSuccess` | 成功也通知（心跳），可看出「誰的電腦沒開」 |
| `maxNotifiesPerHour` | 每台機器每小時通知上限，避免壞掉狂送 |

安全：通知外送前會自動把帳號/密碼替換成 `***`（見 `notify.js` 的 `redact`）。

---

## C. 開發者本機執行

```bash
npm install
npx playwright install chromium   # 本機開發用；發行包不需要
```

憑證來源二選一：`secrets.json`（設定精靈產生，優先）或 `.env`（見 `.env.example`）。

| 指令 | 瀏覽器 | 送出 | 用途 |
|------|--------|------|------|
| `npm start` | 背景 | 會送出 | 正式 |
| `npm run watch` | 顯示視窗 | 會送出 | 觀看過程 |
| `npm run debug` | 顯示視窗 | 不送出 | 開發測試 |

排程（Windows 工作排程器，由設定精靈自動註冊）：一次性腳本，跑完自己結束；
也可手動：`powershell -ExecutionPolicy Bypass -File register-task.ps1 -Hour 9`

## 日誌

每次執行在 `logs/` 產生以日期命名的 log，每行帶時間戳。
