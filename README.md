# daily-post

每日推文自動化工具 — 自動在 168 論壇留言並提交到貓貓谷推文系統。

## 流程

```mermaid
sequenceDiagram
    participant S as Script
    participant M as 貓貓谷
    participant F as 168 論壇

    S->>M: 登入
    M-->>S: 登入成功
    S->>M: 檢查今日推文狀態
    alt 已推文
        M-->>S: 已提交過
        Note over S: 跳過，結束
    else 未推文
        M-->>S: 尚未提交
        S->>F: 登入
        F-->>S: 登入成功
        S->>F: 留言 MM/DD 貓貓谷推廣領獎勵 x3
        F-->>S: 留言成功
        S->>F: 載入最後一頁，截圖留言
        F-->>S: 截圖完成
        S->>M: 上傳截圖，提交推文
        M-->>S: 提交成功
    end
```

## 安裝

```bash
npm install
npx playwright install chromium
```

## 設定

建立 `.env` 檔案：

```
FORUM_USERNAME=你的168帳號
FORUM_PASSWORD=你的168密碼
MEOW_USERNAME=你的貓貓谷帳號
MEOW_PASSWORD=你的貓貓谷密碼
```

## 執行

| 指令 | 瀏覽器 | 送出 | 用途 |
|------|--------|------|------|
| `npm start` | 背景執行 | 會送出 | 正式自動化 |
| `npm run watch` | 顯示視窗 | 會送出 | 觀看執行過程 |
| `npm run debug` | 顯示視窗 | 不送出 | 開發測試 |

## 排程自動執行（Cron Job）

使用 crontab 設定每日自動執行：

```bash
crontab -e
```

加入以下內容（每天早上 9:00 執行）：

```
0 9 * * * cd /path/to/daily-post && npm start > /dev/null 2>&1
```

- 將 `/path/to/daily-post` 換成你的專案路徑
- 時間格式：`分 時 日 月 星期`，可依需求調整
- 已推文過會自動跳過，不會重複留言

## 日誌

每次執行會在 `logs/` 下產生以日期命名的 log 檔（如 `2026-04-07.log`），每行帶時間戳，同一天多次執行會 append 在同一個檔案。

## 檔案結構

```
daily-post.js    # 主程式
.env             # 帳號密碼（不要上傳）
screenshots/     # 截圖暫存
logs/            # 執行日誌
```
