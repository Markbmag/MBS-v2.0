@echo off
cd /d "%~dp0"
node client\build-ncode.js
exit /b %errorlevel%
