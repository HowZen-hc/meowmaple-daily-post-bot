@echo off
chcp 65001 >nul
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0unregister-task.ps1"
if errorlevel 1 (pause) else (timeout /t 5 >nul)
