@echo off
chcp 65001 >nul
set /p MSG=Ghi chu thay doi (Enter de bo qua):
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0release.ps1" "%MSG%"
pause
