@echo off
chcp 65001 >nul
cd /d "%~dp0"
set HEADLESS=false
set "NODE=node"
if exist "%~dp0node.exe" set "NODE=%~dp0node.exe"
echo 立即執行一次（會顯示瀏覽器視窗讓你確認）...
echo.
"%NODE%" daily-post.js
if errorlevel 1 (
  echo.
  echo [失敗] 請看上面的錯誤訊息，截圖回報給提供工具的人。
  echo 按任意鍵即可關閉此視窗...
  pause >nul
) else (
  echo.
  echo [成功] 執行完成，結果已通知。此視窗將於 5 秒後自動關閉...
  timeout /t 5 >nul
)
