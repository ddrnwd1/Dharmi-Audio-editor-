/**
 * Electron + electron-builder configuration templates synced with the root
 * Windows packaging files for building a single offline Dharmi Edits Setup .exe.
 */

export const ELECTRON_MAIN_CJS = `const { app, BrowserWindow, shell } = require('electron');
const path = require('path');

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    title: 'Dharmi Audio Editor',
    icon: path.join(__dirname, '..', 'build', 'icon.ico'),
    backgroundColor: '#141518',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\\/\\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
`;

export const ELECTRON_PRELOAD_CJS = `const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('desktopApp', {
  isElectron: true,
  platform: process.platform,
});
`;

export const ELECTRON_BUILDER_JSON = JSON.stringify(
  {
    appId: 'com.dharmiaudioeditor.app',
    productName: 'Dharmi Audio Editor',
    extraMetadata: {
      name: 'dharmi-audio-editor',
      description: 'Offline multi-track audio cutter and merger desktop app',
      main: 'electron/main.cjs',
    },
    directories: {
      output: 'release',
      buildResources: 'build',
    },
    files: [
      'dist/**/*',
      'electron/**/*',
      'build/icon.ico',
      'build/icon.png',
      'package.json',
    ],
    win: {
      icon: 'build/icon.ico',
      target: [{ target: 'nsis', arch: ['x64'] }],
    },
    nsis: {
      artifactName: 'Dharmi-Audio-Editor-Setup-${version}-${arch}.${ext}',
      oneClick: false,
      perMachine: false,
      allowElevation: true,
      allowToChangeInstallationDirectory: true,
      createDesktopShortcut: true,
      createStartMenuShortcut: true,
      shortcutName: 'Dharmi Audio Editor',
      deleteAppDataOnUninstall: false,
      runAfterFinish: true,
      installerIcon: 'build/icon.ico',
      uninstallerIcon: 'build/icon.ico',
    },
  },
  null,
  2,
);

export const WINDOWS_BUILD_BAT = `@echo off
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
set ELECTRON_BUILD=1
call npx vite build --base=./
if errorlevel 1 goto err
call npx electron-builder --config electron-builder.json --win
if errorlevel 1 goto err

echo.
echo ===================================================
echo   BUILD COMPLETE!
echo   Your single offline Windows Setup is ready inside "release":
echo     Dharmi-Audio-Editor-Setup-2.1.1-x64.exe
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
`;

export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
