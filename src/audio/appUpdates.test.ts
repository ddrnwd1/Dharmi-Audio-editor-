import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  compareSemver,
  evaluateUpdateStatus,
  mapResultToFlowPhase,
  parseAdminUpdateManifest,
  resolveAssetUrlFromManifest,
  resolveInstallerDownloadUrl,
  resolveJsonpScriptUrl,
  resolveManifestBaseUrl,
} from './appUpdates';

test('compareSemver accurately compares major, minor, and patch versions', () => {
  assert.equal(compareSemver('2.1.1', '2.1.1'), 0);
  assert.equal(compareSemver('v2.1.2', '2.1.1'), 1);
  assert.equal(compareSemver('2.10.0', '2.2.0'), 1);
  assert.equal(compareSemver('2.1.1', '2.0.0'), 1);
  assert.equal(compareSemver('2.1.1', '2.2.0'), -1);
});

test('parseAdminUpdateManifest validates payload, normalizes defaults, and checks sha256', () => {
  assert.equal(parseAdminUpdateManifest(null), null);
  assert.equal(parseAdminUpdateManifest({ version: 'not-a-version' }), null);

  const validHash = 'a'.repeat(64);
  const parsed = parseAdminUpdateManifest({
    version: 'v2.1.1',
    publishedBy: 'Admin Team',
    releasedAt: '2026-12-19',
    title: 'Dharmi Audio Editor v2.1.1',
    notes: ['Security check enabled', 'Direct flash updates enabled', 42],
    htmlFile: 'Dharmi-Audio-Editor.html',
    installerFile: 'Dharmi-Audio-Editor-Setup.exe',
    sha256: validHash.toUpperCase(),
  });

  assert.ok(parsed);
  assert.equal(parsed.version, '2.1.1');
  assert.equal(parsed.publishedBy, 'Admin Team');
  assert.equal(parsed.htmlFile, 'Dharmi-Audio-Editor.html');
  assert.equal(parsed.sha256, validHash);
  assert.deepEqual(parsed.notes, [
    'Security check enabled',
    'Direct flash updates enabled',
  ]);

  const badHash = parseAdminUpdateManifest({
    version: '2.1.1',
    sha256: 'not-a-sha256',
  });
  assert.ok(badHash);
  assert.equal(badHash.sha256, undefined);
});

test('evaluateUpdateStatus handles up-to-date, Windows direct flash update-available, 404 not published, and offline states', () => {
  const sameManifest = parseAdminUpdateManifest({
    version: '2.0.0',
    publishedBy: 'Dharmi Audio Editor Admin',
    releasedAt: '2026-12-19',
    title: 'Dharmi Audio Editor v2.0.0',
    notes: ['Simplified Windows updater'],
  });

  const upToDate = evaluateUpdateStatus({
    currentVersion: '2.0.0',
    manifest: sameManifest,
    checkedAt: '2026-12-19T12:00:00Z',
  });
  assert.equal(upToDate.status, 'up-to-date');
  assert.equal(upToDate.hasNewVersion, false);

  const newerManifest = parseAdminUpdateManifest({
    version: '2.1.0',
    publishedBy: 'Dharmi Audio Editor Admin',
    releasedAt: '2026-12-21',
    title: 'Direct Flash Release',
    notes: ['Added noise reduction filter'],
    htmlFile: 'Dharmi-Audio-Editor.html',
    installerFile: 'Dharmi-Audio-Editor-Setup.exe',
  });

  const hasFlashUpdate = evaluateUpdateStatus({
    currentVersion: '2.0.0',
    manifest: newerManifest,
    isDesktopOfflineApp: true,
    supportsDirectFlash: true,
    manifestSourceUrl: 'https://updates.dharmi.app/version.json',
    protocol: 'http:',
  });
  assert.equal(hasFlashUpdate.status, 'update-available');
  assert.equal(hasFlashUpdate.hasNewVersion, true);
  assert.equal(hasFlashUpdate.supportsDirectFlash, true);
  assert.equal(hasFlashUpdate.htmlDownloadUrl, 'https://updates.dharmi.app/Dharmi-Audio-Editor.html');
  assert.equal(
    hasFlashUpdate.installerDownloadUrl,
    'https://updates.dharmi.app/Dharmi-Audio-Editor-Setup.exe',
  );

  const notPublished = evaluateUpdateStatus({
    currentVersion: '2.0.0',
    manifest: null,
    bundledManifest: sameManifest!,
    isDesktopOfflineApp: true,
    supportsDirectFlash: true,
    connectedToInternet: true,
    httpStatus: 404,
  });
  assert.equal(notPublished.status, 'error');
  assert.equal(notPublished.connectedToInternet, true);
  assert.match(notPublished.errorMessage ?? '', /404|publish/i);
  assert.doesNotMatch(notPublished.errorMessage ?? '', /update url below/i);

  const offline = evaluateUpdateStatus({
    currentVersion: '2.0.0',
    manifest: null,
    isDesktopOfflineApp: true,
    supportsDirectFlash: true,
    connectedToInternet: false,
  });
  assert.equal(offline.status, 'offline');
  assert.equal(offline.connectedToInternet, false);
  assert.doesNotMatch(offline.errorMessage ?? '', /failed to fetch/i);

  assert.equal(mapResultToFlowPhase(upToDate), 'no-update');
  assert.equal(mapResultToFlowPhase(hasFlashUpdate), 'update-found');
  assert.equal(mapResultToFlowPhase(notPublished), 'error');
  assert.equal(mapResultToFlowPhase(offline), 'offline');
});

test('URL resolution helpers build safe HTTPS URLs and reject unsafe schemes', () => {
  assert.equal(resolveManifestBaseUrl({ protocol: 'https:' }), '/version.json');
  assert.match(
    resolveManifestBaseUrl({ protocol: 'http:', supportsDirectFlash: true }),
    /^https:\/\/.+\/version\.json$/,
  );
  assert.match(
    resolveManifestBaseUrl({ protocol: 'https:', isNativeApp: true }),
    /^https:\/\/.+\/version\.json$/,
  );
  assert.equal(
    resolveAssetUrlFromManifest('https://cdn.example.com/app/version.json', 'Dharmi-Audio-Editor.html'),
    'https://cdn.example.com/app/Dharmi-Audio-Editor.html',
  );
  assert.match(
    resolveAssetUrlFromManifest('https://cdn.example.com/version.json', 'javascript:alert(1)'),
    /^https:\/\//,
  );
  assert.match(
    resolveAssetUrlFromManifest('https://cdn.example.com/version.json', 'http://evil.example/app.html'),
    /^https:\/\/ais-pre-/,
  );
  assert.equal(
    resolveJsonpScriptUrl('https://cdn.example.com/version.json'),
    'https://cdn.example.com/version.js',
  );
  assert.equal(resolveInstallerDownloadUrl('https:'), '/Dharmi-Audio-Editor-Setup.exe');
});

test('public/version.json matches package.json version 2.1.1 with valid sha256 and public/version.js embeds it', () => {
  const root = path.resolve(import.meta.dirname, '../..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
    version: string;
  };
  const rawJson = fs.readFileSync(path.join(root, 'public/version.json'), 'utf8');
  const parsed = parseAdminUpdateManifest(JSON.parse(rawJson) as unknown);
  const rawJs = fs.readFileSync(path.join(root, 'public/version.js'), 'utf8');

  assert.ok(parsed);
  assert.equal(pkg.version, '2.1.1');
  assert.equal(parsed.version, pkg.version);
  assert.equal(parsed.htmlFile, 'Dharmi-Audio-Editor.html');
  assert.match(parsed.sha256 ?? '', /^[a-f0-9]{64}$/);
  assert.match(rawJs, /__dharmiVersionCallback/);
  assert.match(rawJs, new RegExp(`"version"\\s*:\\s*"${pkg.version}"`));
});
