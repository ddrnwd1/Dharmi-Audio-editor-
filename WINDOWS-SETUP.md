# Dharmi Audio Editor — Offline Windows Setup Guide

You can install **Dharmi Audio Editor** for **100% offline Windows 10 / 11 use** using any of the options below:

## Option 1: Direct Windows Setup Installer (`Dharmi-Audio-Editor-Setup.exe`)
1. Click **Desktop .exe** in the top bar of Dharmi Audio Editor and click **Download Setup (.exe)**.
2. Run **`Dharmi-Audio-Editor-Setup.exe`** on Windows 10 or Windows 11 (no Node.js, batch files, admin rights, or internet required).
3. Follow the installer wizard—it installs the self-contained offline app locally, adds **Desktop**, **Start Menu**, and **Windows Settings → Installed Apps** entries with a native uninstaller, and opens Dharmi Audio Editor in a standalone desktop window.

## Option 2: Instant Browser Desktop App (Edge / Chrome)
1. Open Dharmi Audio Editor in **Microsoft Edge** or **Google Chrome**.
2. Click **Install App** in the top bar (or open the browser menu `⋮` → **Apps** → **Install Dharmi Audio Editor**).

## Option 3: Developer Electron Setup (`Dharmi-Audio-Editor-Setup-1.0.0-x64.exe`)
1. Install **Node.js LTS** from https://nodejs.org.
2. Double-click **`build-windows-exe.bat`** (or run `npm run build:windows-bundle` to rebuild `public/Dharmi-Audio-Editor-Setup.exe`).
