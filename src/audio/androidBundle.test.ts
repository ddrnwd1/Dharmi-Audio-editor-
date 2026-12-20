import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ANDROID_APK_FILENAME,
  ANDROID_APP_ID,
  ANDROID_APP_NAME,
  getVersionedApkFilename,
  semverToAndroidVersionCode,
  syncGradleVersionText,
  uint8ArrayToBase64,
} from './androidBundle';

test('semverToAndroidVersionCode converts semver strings into monotonic Android integer codes', () => {
  assert.equal(semverToAndroidVersionCode('2.1.1'), 20101);
  assert.equal(semverToAndroidVersionCode('v2.1.2'), 20102);
  assert.equal(semverToAndroidVersionCode('3.0.0'), 30000);
  assert.equal(semverToAndroidVersionCode('1.0.0'), 10000);
  assert.equal(getVersionedApkFilename('2.1.1'), 'Dharmi-Audio-Editor-v2.1.1.apk');
  assert.equal(ANDROID_APK_FILENAME, 'Dharmi-Audio-Editor.apk');
});

test('uint8ArrayToBase64 encodes binary payloads cleanly without stack overflow', () => {
  const bytes = new TextEncoder().encode('Dharmi Audio Editor APK');
  const b64 = uint8ArrayToBase64(bytes);
  assert.equal(Buffer.from(b64, 'base64').toString('utf8'), 'Dharmi Audio Editor APK');

  // Verify large multi-chunk conversion (> 64KB)
  const large = new Uint8Array(70000).fill(65);
  const largeB64 = uint8ArrayToBase64(large);
  assert.equal(Buffer.from(largeB64, 'base64').length, 70000);
});

test('syncGradleVersionText updates versionCode and versionName while preserving surrounding gradle settings', () => {
  const sample = `defaultConfig {\n  applicationId "${ANDROID_APP_ID}"\n  versionCode 1\n  versionName "1.0"\n}`;
  const updated = syncGradleVersionText(sample, '2.1.1');
  assert.ok(updated.includes('versionCode 20101'));
  assert.ok(updated.includes('versionName "2.1.1"'));
  assert.ok(updated.includes(`applicationId "${ANDROID_APP_ID}"`));
});

test('Capacitor Android project, icons, workflow, and Gradle version match package.json', () => {
  const root = path.resolve(import.meta.dirname, '../..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
    version: string;
  };
  const capConfig = fs.readFileSync(path.join(root, 'capacitor.config.ts'), 'utf8');
  const gradle = fs.readFileSync(path.join(root, 'android/app/build.gradle'), 'utf8');
  const stringsXml = fs.readFileSync(
    path.join(root, 'android/app/src/main/res/values/strings.xml'),
    'utf8',
  );
  const workflow = fs.readFileSync(
    path.join(root, '.github/workflows/build-android-apk.yml'),
    'utf8',
  );

  assert.ok(capConfig.includes(ANDROID_APP_ID));
  assert.ok(capConfig.includes(ANDROID_APP_NAME));
  assert.ok(capConfig.includes("webDir: 'dist'"));
  assert.ok(stringsXml.includes(ANDROID_APP_NAME));
  assert.ok(gradle.includes(`versionName "${pkg.version}"`));
  assert.ok(gradle.includes(`versionCode ${semverToAndroidVersionCode(pkg.version)}`));
  assert.ok(workflow.includes('./gradlew assembleDebug'));
  assert.ok(workflow.includes('Dharmi-Audio-Editor.apk'));
  assert.ok(workflow.includes('android-actions/setup-android@v4'));
  assert.ok(!workflow.includes('android-actions/setup-android@v3'));
  assert.ok(workflow.includes("packages: 'platform-tools platforms;android-36 build-tools;36.0.0'"));
  assert.ok(!/^\s*packages:\s*\|/m.test(workflow));
  assert.ok(workflow.includes('npm run build:android'));
  assert.ok(fs.existsSync(path.join(root, 'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png')));
});
