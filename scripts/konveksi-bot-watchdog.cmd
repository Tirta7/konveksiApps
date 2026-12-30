@echo off
title Konveksi Telegram Bot Watchdog
set KONVEKSI_WATCHDOG=1
cd /d "%~dp0"
:loop
node "%~dp0telegram-print-bot.mjs"
timeout /t 3 /nobreak >nul
goto loop
