@echo off
setlocal
echo ===================================================
echo   Dharmi Audio Editor - Single Offline Windows Setup
echo ===================================================
echo.
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js LTS is required to build the Windows Setup.
  echo Download it from https://nodejs.org and run this file again.
  pause
  exit /b 1
)

echo [1/3] Installing app dependencies...
call npm install
if errorlevel 1 goto err

echo [2/3] Installing Electron and Windows Setup builder...
call npm install -D electron electron-builder
if errorlevel 1 goto err

echo [3/3] Building offline desktop bundle and single Setup (.exe)...
if not exist "build" mkdir "build"
if not exist "build\icon.ico" copy /Y "public\favicon.ico" "build\icon.ico" >nul
if not exist "build\icon.png" copy /Y "public\pwa-512x512.png" "build\icon.png" >nul
set ELECTRON_BUILD=1
call npx vite build --base=./
if errorlevel 1 goto err
call npx electron-builder --config electron-builder.json --win --publish never
if errorlevel 1 goto err

echo.
echo ===================================================
echo   BUILD COMPLETE!
echo   Your single offline Windows Setup is ready inside "release":
echo     Dharmi-Audio-Editor-Setup-1.0.0-x64.exe
echo ===================================================
echo.
if exist "release" start "" "release"
pause
exit /b 0

:err
echo.
echo Build failed. Check the error message above.
pause
exit /b 1
