@echo off
rem Starts MBS Quality: API server (port 40000) and pages (port 30000).
rem Each runs under a watchdog that restarts it if it stops. Logs: logs\
cd /d "%~dp0"

if exist "client\dist\index.html" if exist ".mbs-build\frontend\dist\index.html" goto START

if not exist "client\node_modules\.bin\vite.cmd" (
  echo Installing MBS client dependencies...
  call npm install --prefix client --no-audit --no-fund
  if errorlevel 1 (
    echo Dependency installation failed. See the messages above.
    pause
    exit /b 1
  )
)

echo Building MBS and embedded Ncode pages...
call npm --prefix client run prod:build
if errorlevel 1 (
  echo Build failed. See the messages above.
  pause
  exit /b 1
)

:START
start "MBS server" /min node run\supervise.js server
start "MBS client" /min node run\supervise.js client
echo MBS Quality started. Pages: http://localhost:30000   Health: http://localhost:40000/api/health
echo Logs: %~dp0logs
