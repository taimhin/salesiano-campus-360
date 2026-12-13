@echo off
cd /d "%~dp0"
where.exe node.exe >nul 2>nul
if errorlevel 1 (
  echo Install Node.js to start the local campus tour.
  pause
  exit /b 1
)
node.exe server.mjs --open
