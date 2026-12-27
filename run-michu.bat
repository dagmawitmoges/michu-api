@echo off
cd /d "%~dp0"
rem Stop any older copy of Michu that is still running, so you always get the newest files.
taskkill /F /IM node.exe >nul 2>&1
timeout /t 1 >nul
start "" cmd /c "timeout /t 4 >nul & start http://localhost:5180/?v=%RANDOM%"
node server.js
pause
