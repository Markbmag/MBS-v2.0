@echo off
rem Rebuilds both MBS and embedded Ncode pages after a source update.
cd /d "%~dp0"
call npm install --prefix client --no-audit --no-fund
if errorlevel 1 (echo Client dependency installation failed. & pause & exit /b 1)
call npm --prefix client run prod:build
if errorlevel 1 (echo Build failed. & pause & exit /b 1)
echo MBS and embedded Ncode pages rebuilt.
