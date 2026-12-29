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
echo   3  MORNING   check the show products and take a new copy (about 10 minutes)
echo   4  Close
echo.
choice /c 1234 /n /m "  Press 1, 2, 3 or 4: "
if errorlevel 4 exit /b
if errorlevel 3 ( node scripts\exhibition.mjs morning & pause & goto menu )
if errorlevel 2 ( node scripts\exhibition.mjs offline & pause & goto menu )
if errorlevel 1 ( node scripts\exhibition.mjs show & pause & goto menu )
