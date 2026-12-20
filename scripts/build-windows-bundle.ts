import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  WINDOWS_BUNDLE_FILENAME,
  WINDOWS_EXE_FILENAME,
  WINDOWS_HIDDEN_LAUNCHER_VBS,
  WINDOWS_OFFLINE_HTML_FILENAME,
  WINDOWS_UPDATER_PS1,
  generateNsisScript,
  inlineViteBundleToHtml,
  toCrLf,
} from '../src/audio/windowsBundle';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const BUILD_DIR = path.join(ROOT_DIR, 'build');
const OFFLINE_DIST_DIR = path.join(ROOT_DIR, 'dist-offline');

function hasMakensis(): boolean {
  try {
    execFileSync('makensis', ['-VERSION'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function main() {
  // Remove legacy installer files if present so public/ stays focused on Dharmi-Audio-Editor-Setup.exe
  for (const legacyName of [WINDOWS_BUNDLE_FILENAME, 'Dharmi-Edits-Setup.exe']) {
    const legacyPath = path.join(PUBLIC_DIR, legacyName);
    if (fs.existsSync(legacyPath)) {
      fs.rmSync(legacyPath, { force: true });
    }
  }

  // Ensure build icons stay synced from public/
  fs.mkdirSync(BUILD_DIR, { recursive: true });
  const icoSrc = path.join(PUBLIC_DIR, 'favicon.ico');
  const pngSrc = path.join(PUBLIC_DIR, 'pwa-512x512.png');
  const svgSrc = path.join(PUBLIC_DIR, 'icon.svg');

  if (fs.existsSync(icoSrc)) {
    fs.copyFileSync(icoSrc, path.join(BUILD_DIR, 'icon.ico'));
  }
  if (fs.existsSync(pngSrc)) {
    fs.copyFileSync(pngSrc, path.join(BUILD_DIR, 'icon.png'));
  }

  // Keep JSONP version.js in sync with public/version.json for CORS-free file:/// update checks
  const versionJsonPath = path.join(PUBLIC_DIR, 'version.json');
  const versionJsPath = path.join(PUBLIC_DIR, 'version.js');
  if (fs.existsSync(versionJsonPath)) {
    const rawManifest = fs.readFileSync(versionJsonPath, 'utf8').trim();
    const jsonpScript =
      `(function (root) {\n` +
      `  var manifest = ${rawManifest};\n` +
      `  if (typeof root.__dharmiVersionCallback === 'function') {\n` +
      `    root.__dharmiVersionCallback(manifest);\n` +
      `  }\n` +
      `})(typeof window !== 'undefined' ? window : globalThis);\n`;
    fs.writeFileSync(versionJsPath, jsonpScript, 'utf8');
  }

  const outExePath = path.join(PUBLIC_DIR, WINDOWS_EXE_FILENAME);

  // Build self-contained bundle with PWA disabled so no workbox/SW calls appear offline
  fs.rmSync(OFFLINE_DIST_DIR, { recursive: true, force: true });
  execFileSync('npx', ['vite', 'build', '--base=./', '--outDir', 'dist-offline'], {
    cwd: ROOT_DIR,
    stdio: 'inherit',
    env: {
      ...process.env,
      ELECTRON_BUILD: '1',
    },
  });

  const indexHtmlPath = path.join(OFFLINE_DIST_DIR, 'index.html');
  const indexHtml = fs.readFileSync(indexHtmlPath, 'utf8');

  const assetsDir = path.join(OFFLINE_DIST_DIR, 'assets');
  const assets: Record<string, string> = {};
  if (fs.existsSync(assetsDir)) {
    for (const file of fs.readdirSync(assetsDir)) {
      const full = path.join(assetsDir, file);
      if (fs.statSync(full).isFile() && /\.(js|css)$/i.test(file)) {
        assets[`assets/${file}`] = fs.readFileSync(full, 'utf8');
      }
    }
  }

  const icoBytes = fs.existsSync(icoSrc) ? fs.readFileSync(icoSrc) : null;
  const svgBytes = fs.existsSync(svgSrc) ? fs.readFileSync(svgSrc) : null;

  const standaloneHtml = inlineViteBundleToHtml({
    indexHtml,
    assets,
    icoDataUrl: icoBytes ? `data:image/x-icon;base64,${icoBytes.toString('base64')}` : undefined,
    svgDataUrl: svgBytes ? `data:image/svg+xml;base64,${svgBytes.toString('base64')}` : undefined,
  });

  const stagedHtmlPath = path.join(OFFLINE_DIST_DIR, WINDOWS_OFFLINE_HTML_FILENAME);
  const stagedPs1Path = path.join(OFFLINE_DIST_DIR, 'DharmiUpdater.ps1');
  const stagedVbsPath = path.join(OFFLINE_DIST_DIR, 'Launch-Dharmi.vbs');
  const stagedNsiPath = path.join(OFFLINE_DIST_DIR, 'installer.nsi');

  fs.writeFileSync(stagedHtmlPath, standaloneHtml, 'utf8');
  // Publish offline HTML bundle alongside Setup.exe so existing Windows installs can direct-flash over the internet
  const publishedHtmlPath = path.join(PUBLIC_DIR, WINDOWS_OFFLINE_HTML_FILENAME);
  fs.writeFileSync(publishedHtmlPath, standaloneHtml, 'utf8');

  // Stamp real SHA-256 integrity hash into version.json & JSONP version.js
  const htmlSha256 = createHash('sha256').update(standaloneHtml, 'utf8').digest('hex');
  if (fs.existsSync(versionJsonPath)) {
    const manifestObj = JSON.parse(fs.readFileSync(versionJsonPath, 'utf8')) as Record<string, unknown>;
    manifestObj.sha256 = htmlSha256;
    const updatedJson = `${JSON.stringify(manifestObj, null, 2)}\n`;
    fs.writeFileSync(versionJsonPath, updatedJson, 'utf8');
    const jsonpScript =
      `(function (root) {\n` +
      `  var manifest = ${updatedJson.trim()};\n` +
      `  if (typeof root.__dharmiVersionCallback === 'function') {\n` +
      `    root.__dharmiVersionCallback(manifest);\n` +
      `  }\n` +
      `})(typeof window !== 'undefined' ? window : globalThis);\n`;
    fs.writeFileSync(versionJsPath, jsonpScript, 'utf8');
  }

  if (!hasMakensis()) {
    fs.rmSync(OFFLINE_DIST_DIR, { recursive: true, force: true });
    console.log(
      `makensis not found in this environment; updated ${publishedHtmlPath} and ${versionJsonPath} (sha256: ${htmlSha256.slice(0, 12)}…)`,
    );
    return;
  }

  fs.writeFileSync(stagedPs1Path, toCrLf(WINDOWS_UPDATER_PS1), 'utf8');
  fs.writeFileSync(stagedVbsPath, toCrLf(WINDOWS_HIDDEN_LAUNCHER_VBS), 'utf8');

  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8')) as {
    version?: string;
  };
  const baseVersion = pkg.version?.trim() || '2.1.1';
  const nsisVersion = /^\d+\.\d+\.\d+$/.test(baseVersion) ? `${baseVersion}.0` : '2.1.1.0';

  const nsiScript = generateNsisScript({
    outFile: outExePath,
    htmlFile: stagedHtmlPath,
    icoFile: icoSrc,
    updaterPs1File: stagedPs1Path,
    launcherVbsFile: stagedVbsPath,
    version: nsisVersion,
  });
  fs.writeFileSync(stagedNsiPath, nsiScript, 'utf8');

  execFileSync('makensis', ['-V2', stagedNsiPath], {
    cwd: ROOT_DIR,
    stdio: 'inherit',
  });

  fs.rmSync(OFFLINE_DIST_DIR, { recursive: true, force: true });

  const kb = (fs.statSync(outExePath).size / 1024).toFixed(1);
  console.log(`Built Windows Offline Setup (.exe): ${outExePath} (${kb} KB)`);
}

main();
