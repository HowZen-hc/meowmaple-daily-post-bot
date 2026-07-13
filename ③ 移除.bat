@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在移除「每日推文」排程...
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0unregister-task.ps1"
echo.
echo 排程已移除。若要完全清除，把整個資料夾丟到垃圾桶即可。
pause
