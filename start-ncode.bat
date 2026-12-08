@echo off
setlocal
cd /d "%~dp0"
echo Ncode is now hosted by the MBS backend through IPC.
echo It does not open a separate TCP port.
echo Starting the shared MBS backend on port 40000...
call npm --prefix server run dev
