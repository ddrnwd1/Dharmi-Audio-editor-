# Dharmi Audio Editor — Android APK Setup Guide

The repository includes a full Capacitor Android project (`/android`, package ID `com.dharmi.audioeditor`) and an automated GitHub Actions builder (`.github/workflows/build-android-apk.yml`).

## Option 1: Automatic APK Build on GitHub (No Android Studio Needed)
1. Push this repository to **GitHub**.
2. Open the **Actions** tab → **Build Android APK** → download the **`Dharmi-Audio-Editor-APK`** artifact (`Dharmi-Audio-Editor.apk`).
3. Transfer `Dharmi-Audio-Editor.apk` to your Android phone and tap it to install (allow **Install unknown apps** if Android prompts once).

## Option 2: Build Locally with Android Studio / Gradle
Requires **Node.js 22+**, **JDK 21**, and the **Android SDK** (`ANDROID_HOME`).
```bash
npm install
npm run build:android
cd android && ./gradlew assembleDebug
```
The compiled APK will be generated at:
`android/app/build/outputs/apk/debug/app-debug.apk`

## Option 3: Instant Offline Android App via Chrome (No APK File Needed)
1. Open the live **Dharmi Audio Editor** URL in **Chrome** on Android.
2. Tap **Install App** (or Chrome menu `⋮` → **Add to Home screen** → **Install**).
