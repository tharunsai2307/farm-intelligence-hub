@echo off
setlocal enabledelayedexpansion
title AgriTwin OS - Farm Intelligence Hub

:: Change to script directory
cd /d "%~dp0"

:: If inside outer repository folder, navigate to project subdirectory
if exist "farm-intelligence-hub-main\package.json" (
    cd "farm-intelligence-hub-main"
)

echo ======================================================================
echo                AgriTwin OS - Farm Intelligence Hub                    
echo ======================================================================
echo.

:: Verify Node.js is installed
where node >nul 2>nul
if %ERRORLEVEL% neq 0 (
    echo [ERROR] Node.js was not found in your system PATH.
    echo Please install Node.js from https://nodejs.org/ and try again.
    echo.
    pause
    exit /b 1
)

:: Detect package manager (bun or npm)
set "PKG_MGR=npm"
where bun >nul 2>nul
if %ERRORLEVEL% equ 0 (
    set "PKG_MGR=bun"
)

:: Check if dependencies are installed
if not exist "node_modules\" (
    echo [INFO] Dependencies not found. Installing packages with %PKG_MGR%...
    call %PKG_MGR% install
    if %ERRORLEVEL% neq 0 (
        echo.
        echo [ERROR] Package installation failed.
        pause
        exit /b 1
    )
)

echo [INFO] Starting development server with %PKG_MGR%...
echo [INFO] Local URL: http://localhost:8080
echo.
echo Opening browser in 3 seconds...
echo (Keep this window open while using the app. Press Ctrl+C to stop.)
echo ======================================================================
echo.

:: Open default browser after giving Vite a moment to start
start "" cmd /c "timeout /t 3 /nobreak >nul & start http://localhost:8080"

:: Start the application
call %PKG_MGR% run dev

if %ERRORLEVEL% neq 0 (
    echo.
    echo [ERROR] Server stopped with error code %ERRORLEVEL%.
    pause
)

