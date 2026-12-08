@echo off
setlocal
cd /d "%~dp0"
git submodule update --init --recursive
if errorlevel 1 (echo Failed to initialize Ncode submodule. & exit /b 1)
node scripts\prepare-ncode.mjs
if errorlevel 1 (echo Failed to prepare Ncode. & exit /b 1)
if not exist "services\ncode\frontend\node_modules" call npm --prefix services\ncode\frontend ci
if errorlevel 1 (echo Ncode frontend dependencies installation failed. & exit /b 1)
set VITE_API_URL=/ncode-api
call npm --prefix services\ncode\frontend run build -- --base=/ncode/
if errorlevel 1 (echo Ncode build failed. & exit /b 1)
echo Ncode frontend built into services\ncode\frontend\dist.
