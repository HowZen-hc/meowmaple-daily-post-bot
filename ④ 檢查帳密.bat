@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "NODE=node"
if exist "%~dp0node.exe" set "NODE=%~dp0node.exe"
echo 檢查帳密中：實際登入貓貓谷與論壇驗證（不會發文）...
echo.
"%NODE%" check-credentials.js
if errorlevel 1 (
  echo.
  echo [失敗] 請看上面哪一項打叉，截圖回報給提供工具的人。
  echo 按任意鍵即可關閉此視窗...
  pause >nul
) else (
  echo.
  echo [成功] 帳密檢查通過（通知結果見上方）。此視窗將於 5 秒後自動關閉...
  timeout /t 5 >nul
)
