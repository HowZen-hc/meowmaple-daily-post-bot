@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "NODE=node"
if exist "%~dp0node.exe" set "NODE=%~dp0node.exe"
echo 正在開啟設定介面，請在跳出的瀏覽器中填寫...
echo 設定完成後，這個視窗會自動關閉。
echo.
"%NODE%" setup.js
if errorlevel 1 (
  echo.
  echo 發生問題，請把上面的訊息截圖回報。
  pause
)
