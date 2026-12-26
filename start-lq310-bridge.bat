@echo off
cd /d "%~dp0"
title KONVEKSI LQ-310 Print Bridge (127.0.0.1:9191)
echo Menyalakan Epson LQ-310 Print Bridge untuk Docker / Cloud...
node scripts\lq310-bridge.mjs
pause
