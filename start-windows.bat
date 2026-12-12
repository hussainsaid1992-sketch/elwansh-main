@echo off
title elwansh sandbox server
cd /d "%~dp0"

rem If a portable Node.js folder sits next to this file, use it (no install needed).
if exist "%~dp0node\node.exe" set "PATH=%~dp0node;%PATH%"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo Node.js was not found on this computer.
  echo Install the LTS version from https://nodejs.org/en/download
  echo then double-click this file again.
  echo.
  pause
  exit /b 1
)

node server.js
echo.
echo The server has stopped. Press any key to close this window.
pause >nul
