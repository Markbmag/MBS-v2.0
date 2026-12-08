@echo off
rem One MBS startup: API server on 40000, client pages on 30000.
rem Ncode starts inside the MBS API process tree; it does not open another port.
cd /d "%~dp0"

node -e "const [major,minor]=process.versions.node.split('.').map(Number);process.exit((major===20&&minor>=19)||(major>=22&&(major>22||minor>=12))?0:1)"
if errorlevel 1 (
  echo MBS requires Node.js 20.19+ or 22.12+. Update Node.js and run this file again.
  pause
  exit /b 1
)

if not exist "node_modules\xlsx-js-style\package.json" (
  echo Installing shared MBS Node dependencies...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo Shared MBS dependency installation failed.
    pause
    exit /b 1
  )
)

if not exist "server\node_modules\express\package.json" if not exist "node_modules\express\package.json" (
  echo Installing MBS API dependencies...
  call npm install --prefix server --no-audit --no-fund
  if errorlevel 1 (
    echo MBS API dependency installation failed.
    pause
    exit /b 1
  )
)

if exist "client\dist\index.html" if exist ".mbs-build\frontend\dist\index.html" goto START

if not exist "client\node_modules\.bin\vite.cmd" (
  echo Installing MBS client dependencies...
  call npm install --prefix client --no-audit --no-fund
  if errorlevel 1 (
    echo MBS client dependency installation failed.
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
