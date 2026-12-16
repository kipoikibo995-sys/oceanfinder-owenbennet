@echo off
REM Double-click to install and open OceanFinder. The setup window opens by itself: no black console stays on screen.
start "" conhost.exe --headless powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0bin\start.ps1"
exit
