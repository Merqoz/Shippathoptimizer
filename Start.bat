@echo off
title Sail Route Planner
cd /d "%~dp0"
if not exist "%~dp0app\index.html" (
  echo.
  echo   The app folder is missing.
  echo   Right-click the zip file, choose "Extract all", then run Start.bat from the new folder.
  echo.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0app\start.ps1"
if errorlevel 1 start "" "%~dp0app\index.html"
