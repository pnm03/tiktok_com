@echo off
chcp 65001 >nul
title TikTok Studio Pro - Auto Poster ^& Account Manager
cd /d "%~dp0"

echo ==================================================
echo   TikTok Studio Pro - Dang khoi dong he thong...
echo ==================================================

where node >nul 2>nul
if errorlevel 1 (
    echo [LOI] May tinh nay chua cai Node.js!
    echo Vui long tai va cai Node.js 22 LTS tu https://nodejs.org roi mo lai start.bat.
    echo.
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo Dang cai dat thu vien lan dau (npm install)...
    call npm install
)

if not exist "client\dist\index.html" (
    echo Dang build giao dien lan dau...
    call npm run build
)

start "" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:3456"

:RUN_LOOP
node server/index.js
if %ERRORLEVEL% EQU 42 (
    echo.
    echo ==================================================
    echo   Da cap nhat ban moi! Dang tu khoi dong lai...
    echo ==================================================
    timeout /t 2 /nobreak >nul
    goto RUN_LOOP
)
pause
