(function (root) {
  var manifest = {
  "version": "2.1.1",
  "publishedBy": "Dharmi Audio Editor Admin",
  "releasedAt": "2026-12-19",
  "title": "Dharmi Audio Editor v2.1.1",
  "notes": [
    "Added strict origin lock to the Windows local updater service",
    "Added HTTPS trusted-host, redirect, and SHA-256 package integrity checks",
    "Animated internet connection, security check, update search, and auto-flash flow"
  ],
  "htmlFile": "Dharmi-Audio-Editor.html",
  "installerFile": "Dharmi-Audio-Editor-Setup.exe",
  "sha256": "6118b9ac631283bd523fffa43d915c96d71eb1b3c484145587c6b70c559d88ad"
};
  if (typeof root.__dharmiVersionCallback === 'function') {
    root.__dharmiVersionCallback(manifest);
  }
})(typeof window !== 'undefined' ? window : globalThis);
