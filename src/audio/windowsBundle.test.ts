import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  WINDOWS_DIRECT_INSTALL_BAT,
  WINDOWS_DIRECT_UNINSTALL_BAT,
  WINDOWS_EXE_FILENAME,
  WINDOWS_HIDDEN_LAUNCHER_VBS,
  WINDOWS_UPDATER_PS1,
  crc32,
  createZipArchive,
  generateNsisScript,
  inlineViteBundleToHtml,
} from './windowsBundle';

test('crc32 produces standard IEEE 802.3 checksums', () => {
  const bytes = new TextEncoder().encode('123456789');
  assert.equal(crc32(bytes), 0xcbf43926);
});

test('createZipArchive emits valid PKZIP structure with STORE and DEFLATE entries', () => {
  const encoder = new TextEncoder();
  const payloadA = encoder.encode('Hello Dharmi Edits offline installer! '.repeat(20));
  const compressedA = zlib.deflateRawSync(payloadA);
  const payloadB = encoder.encode('Short text');

  const zip = createZipArchive([
    { name: 'folder/app.html', data: payloadA, compressedData: compressedA },
    { name: 'folder/readme.txt', data: payloadB },
  ]);

  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  // Local file header signature PK\x03\x04
  assert.equal(view.getUint32(0, true), 0x04034b50);
  // Compression method 8 (deflate) on entry 0
  assert.equal(view.getUint16(8, true), 8);
  // End of Central Directory signature PK\x05\x06 at tail
  assert.equal(view.getUint32(zip.length - 22, true), 0x06054b50);
  // Entry counts in EOCD match 2
  assert.equal(view.getUint16(zip.length - 22 + 8, true), 2);
  assert.equal(view.getUint16(zip.length - 22 + 10, true), 2);
});

test('inlineViteBundleToHtml inlines CSS, JS, and icons and strips offline-unsafe external links', () => {
  const sampleHtml = `<!doctype html>
<html>
  <head>
    <link rel="icon" href="/favicon.ico" sizes="any" />
    <link rel="icon" type="image/svg+xml" href="/icon.svg" />
    <link rel="manifest" href="/manifest.webmanifest" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link href="https://fonts.googleapis.com/css2?family=Manrope&display=swap" rel="stylesheet" />
    <link rel="stylesheet" crossorigin href="./assets/index-abc.css">
    <script type="module" crossorigin src="./assets/index-abc.js"></script>
  </head>
  <body><div id="root"></div></body>
</html>`;

  const result = inlineViteBundleToHtml({
    indexHtml: sampleHtml,
    assets: {
      'assets/index-abc.css': 'body{color:#fff;}',
      'assets/index-abc.js': 'const tag = "</script>"; console.log(tag);',
    },
    icoDataUrl: 'data:image/x-icon;base64,AAAB',
    svgDataUrl: 'data:image/svg+xml;base64,PHN2Zz4=',
  });

  assert.ok(result.includes('<style>body{color:#fff;}</style>'));
  assert.ok(result.includes('<script type="module">'));
  assert.ok(result.includes('\\x3C/script>'));
  assert.ok(!result.includes('fonts.googleapis.com'));
  assert.ok(!result.includes('manifest.webmanifest'));
  assert.ok(result.includes('data:image/x-icon;base64,AAAB'));
  assert.ok(result.includes('data:image/svg+xml;base64,PHN2Zz4='));
});

test('Windows batch scripts use CRLF line endings and verify extracted files cleanly', () => {
  assert.ok(WINDOWS_DIRECT_INSTALL_BAT.includes('\r\n'));
  assert.ok(WINDOWS_DIRECT_UNINSTALL_BAT.includes('\r\n'));
  assert.ok(WINDOWS_DIRECT_INSTALL_BAT.includes('Dharmi-Edits.html'));
  assert.ok(WINDOWS_DIRECT_INSTALL_BAT.includes('Extract All'));
  assert.ok(WINDOWS_DIRECT_UNINSTALL_BAT.includes('DharmiEdits'));
});

test('Windows local internet flash updater script enforces loopback binding, origin lock, host allowlist, SHA-256 verification, and HTML validation', () => {
  assert.ok(WINDOWS_UPDATER_PS1.includes('http://127.0.0.1:$candidatePort/'));
  assert.ok(WINDOWS_UPDATER_PS1.includes("Access-Control-Allow-Origin', \"http://127.0.0.1:$boundPort\""));
  assert.ok(!WINDOWS_UPDATER_PS1.includes("Access-Control-Allow-Origin', '*'"));
  assert.ok(WINDOWS_UPDATER_PS1.includes('X-Content-Type-Options'));
  assert.ok(WINDOWS_UPDATER_PS1.includes('Test-IsSameOriginRequest'));
  assert.ok(WINDOWS_UPDATER_PS1.includes('$TrustedReleaseHost'));
  assert.ok(WINDOWS_UPDATER_PS1.includes('Get-BytesSha256Hex'));
  assert.ok(WINDOWS_UPDATER_PS1.includes('$MaxBundleBytes'));
  assert.ok(WINDOWS_UPDATER_PS1.includes('/api/local/ping'));
  assert.ok(WINDOWS_UPDATER_PS1.includes('/api/local/check-internet'));
  assert.ok(WINDOWS_UPDATER_PS1.includes('/api/local/check-update'));
  assert.ok(WINDOWS_UPDATER_PS1.includes('/api/local/flash-update'));
  assert.ok(WINDOWS_UPDATER_PS1.includes('Expect100Continue = $false'));
  assert.ok(WINDOWS_UPDATER_PS1.includes('Strip-Utf8Bom'));
  assert.ok(WINDOWS_UPDATER_PS1.includes("if ($req.HttpMethod -eq 'OPTIONS')"));
  assert.ok(WINDOWS_UPDATER_PS1.includes("updaterVersion = '2.1.1'"));
  assert.ok(WINDOWS_UPDATER_PS1.includes('DharmiAudioEditor-Updater/2.1.1'));
  assert.ok(WINDOWS_UPDATER_PS1.includes('Move-Item -Path $stagingPath -Destination $HtmlPath -Force'));
  assert.ok(WINDOWS_HIDDEN_LAUNCHER_VBS.includes('DharmiUpdater.ps1'));
  assert.ok(WINDOWS_HIDDEN_LAUNCHER_VBS.includes('On Error Resume Next'));
});

test('generateNsisScript produces valid Windows NSIS installer script with shortcuts, updater, and uninstaller', () => {
  const nsi = generateNsisScript({
    outFile: `/tmp/${WINDOWS_EXE_FILENAME}`,
    htmlFile: '/tmp/Dharmi-Audio-Editor.html',
    icoFile: '/tmp/favicon.ico',
    updaterPs1File: '/tmp/DharmiUpdater.ps1',
    launcherVbsFile: '/tmp/Launch-Dharmi.vbs',
  });
  assert.ok(nsi.includes('Unicode True'));
  assert.ok(nsi.includes('SetCompressor /SOLID lzma'));
  assert.ok(nsi.includes('OutFile "/tmp/Dharmi-Audio-Editor-Setup.exe"'));
  assert.ok(nsi.includes('File "/oname=DharmiUpdater.ps1" "/tmp/DharmiUpdater.ps1"'));
  assert.ok(nsi.includes('File "/oname=Launch-Dharmi.vbs" "/tmp/Launch-Dharmi.vbs"'));
  assert.ok(nsi.includes('WriteUninstaller "$INSTDIR\\Uninstall.exe"'));
  assert.ok(nsi.includes('CreateShortCut "$DESKTOP\\Dharmi Audio Editor.lnk"'));
  assert.ok(nsi.includes('Section "Uninstall"'));
});

test('electron-builder Windows icon resources exist and are not ignored by git', () => {
  const root = path.resolve(import.meta.dirname, '../..');
  const icoPath = path.join(root, 'build/icon.ico');
  const pngPath = path.join(root, 'build/icon.png');
  const gitignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
  const workflowYml = fs.readFileSync(
    path.join(root, '.github/workflows/build-windows-exe.yml'),
    'utf8',
  );
  const builderConfig = JSON.parse(
    fs.readFileSync(path.join(root, 'electron-builder.json'), 'utf8'),
  ) as {
    win?: { icon?: string };
    nsis?: { installerIcon?: string; uninstallerIcon?: string };
  };

  assert.ok(fs.existsSync(icoPath), 'build/icon.ico must exist');
  assert.ok(fs.existsSync(pngPath), 'build/icon.png must exist');
  assert.ok(fs.statSync(icoPath).size > 1000, 'build/icon.ico must be a valid non-empty ICO file');
  assert.equal(builderConfig.win?.icon, 'build/icon.ico');
  assert.equal(builderConfig.nsis?.installerIcon, 'build/icon.ico');
  assert.equal(builderConfig.nsis?.uninstallerIcon, 'build/icon.ico');
  assert.ok(
    !/^\s*build(?:\/\*?|\/)?\s*$/m.test(gitignore),
    '.gitignore must not ignore the build/ directory',
  );
  assert.ok(workflowYml.includes('build/icon.ico'));
  assert.ok(workflowYml.includes('public/favicon.ico'));
  assert.ok(workflowYml.includes('--publish never'));
  assert.ok(workflowYml.includes('actions/checkout@v6'));
  assert.ok(workflowYml.includes('actions/setup-node@v6'));
  assert.ok(workflowYml.includes('actions/upload-artifact@v6'));
  assert.ok(!workflowYml.includes('actions/checkout@v4'));
  assert.ok(!workflowYml.includes('actions/setup-node@v4'));
  assert.ok(!workflowYml.includes('actions/upload-artifact@v4'));
});
