@echo off
rem Double-click launcher for Windows. Runs from the folder where this file lies.
cd /d "%~dp0"
title First Step - local server

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js not found. Install the LTS version from https://nodejs.org and run this file again.
  start "" https://nodejs.org
  pause
  exit /b 1
)

node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a==22&&b>=13)?0:1)"
if errorlevel 1 (
  echo Node.js is too old. Version 22.13 or newer is required. Install the LTS from https://nodejs.org
  start "" https://nodejs.org
  pause
  exit /b 1
)

if not exist node_modules\.package-lock.json (
  echo [1/3] Installing dependencies, this takes a few minutes the first time...
  call npm install
  if errorlevel 1 goto fail
)

rem Demo build for the jury: adds [TEST] records and a test organizer link (README, section 6).
echo [2/3] Building the site (demo mode for the jury)...
call npm run build:demo
if errorlevel 1 goto fail

echo [3/3] Starting server. Opening http://localhost:8787 in your browser.
echo Close this window or press Ctrl+C to stop the server.
start "" cmd /c "timeout /t 4 >nul & start http://localhost:8787"
call npm run start:demo
pause
exit /b 0

:fail
echo.
echo Something failed. Copy the red text above and send it to me.
pause
exit /b 1
