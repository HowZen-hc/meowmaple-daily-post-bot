@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "NODE=node"
if exist "%~dp0node.exe" set "NODE=%~dp0node.exe"
echo 測試連線中：登入貓貓谷檢查狀態 + 發 Discord 測試訊息（不會發文）...
echo.
"%NODE%" test-connection.js
echo.
pause
