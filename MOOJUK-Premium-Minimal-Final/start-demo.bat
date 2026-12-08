@echo off
setlocal
cd /d "%~dp0"

where npm >nul 2>nul
if errorlevel 1 (
  echo Node.js and npm are required. Install Node.js 20 or newer, then run this file again.
  pause
  exit /b 1
)

echo Checking npm dependencies...
call npm install --no-audit --no-fund
if errorlevel 1 (
  echo Dependency installation failed.
  pause
  exit /b 1
)

set VITE_DEMO_MODE=true
echo Starting MOOJUK in demo mode...
call npm run dev -- --host

endlocal
