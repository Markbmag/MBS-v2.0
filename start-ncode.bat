@echo off
setlocal
cd /d "%~dp0"
git submodule update --init --recursive
if errorlevel 1 (echo Failed to initialize Ncode submodule. & pause & exit /b 1)
if not exist "services\ncode\.venv\Scripts\python.exe" (
  py -3 -m venv services\ncode\.venv
  if errorlevel 1 (echo Python 3 is required. & pause & exit /b 1)
  services\ncode\.venv\Scripts\python.exe -m pip install -r services\ncode\backend\requirements.txt
  if errorlevel 1 (echo Ncode Python dependencies installation failed. & pause & exit /b 1)
)
set NCODE_HOST=127.0.0.1
set NCODE_PORT=4082
set NCODE_APP_DB=%CD%\server\data\ncode\ncode.sqlite
cd /d "%~dp0services\ncode\backend"
..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 4082
