@echo off
chcp 65001 >nul
echo BDS Poster - tao ban release bds-v^<phien ban^> tu nhanh dang mo (bds-nhadathd)
set /p MSG=Ghi chu thay doi (Enter de bo qua):
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0release.ps1" "%MSG%"
pause
