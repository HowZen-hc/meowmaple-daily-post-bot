@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "NODE=node"
if exist "%~dp0node.exe" set "NODE=%~dp0node.exe"
echo 正在開啟設定介面，請在跳出的瀏覽器中填寫...
echo.
"%NODE%" setup.js
echo.
echo 設定流程結束，可關閉此視窗。
pause
