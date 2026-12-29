@echo off
chcp 65001 >nul
title Price Atlas
cd /d "%~dp0"
:menu
cls
echo.
echo   PRICE ATLAS
echo.
echo   1  SHOW      live site and offline copy, both open
echo   2  OFFLINE   only the recorded copy, no internet needed
echo   3  TEST      ask the running live site for 10 products (1 must be running)
echo   4  MORNING   ask for 60 products and take a new copy (about 10 minutes)
echo   5  Close
echo.
choice /c 12345 /n /m "  Press 1, 2, 3, 4 or 5: "
if errorlevel 5 exit /b
if errorlevel 4 ( node scripts\exhibition.mjs morning & pause & goto menu )
if errorlevel 3 ( node scripts\exhibition.mjs test & pause & goto menu )
if errorlevel 2 ( node scripts\exhibition.mjs offline & pause & goto menu )
if errorlevel 1 ( node scripts\exhibition.mjs show & pause & goto menu )
