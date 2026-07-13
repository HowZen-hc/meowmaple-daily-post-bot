@echo off
chcp 65001 >nul
cd /d "%~dp0"
set HEADLESS=false
set "NODE=node"
if exist "%~dp0node.exe" set "NODE=%~dp0node.exe"
"%NODE%" daily-post.js
if errorlevel 1 (pause) else (timeout /t 5 >nul)
