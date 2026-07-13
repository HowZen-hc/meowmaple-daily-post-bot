@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "NODE=node"
if exist "%~dp0node.exe" set "NODE=%~dp0node.exe"
echo 檢查帳密中：實際登入貓貓谷與論壇驗證（不會發文）...
echo.
"%NODE%" check-credentials.js
echo.
pause
