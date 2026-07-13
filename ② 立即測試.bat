@echo off
chcp 65001 >nul
cd /d "%~dp0"
set HEADLESS=false
set "NODE=node"
if exist "%~dp0node.exe" set "NODE=%~dp0node.exe"
echo 立即執行一次（會顯示瀏覽器視窗讓你確認）...
echo.
"%NODE%" daily-post.js
echo.
pause
