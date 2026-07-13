@echo off
chcp 65001 >nul
cd /d "%~dp0"
set HEADLESS=false
echo 立即執行一次（會顯示瀏覽器視窗讓你確認）...
echo.
if exist "%~dp0node.exe" (
  "%~dp0node.exe" daily-post.js
) else (
  node daily-post.js
)
echo.
pause
