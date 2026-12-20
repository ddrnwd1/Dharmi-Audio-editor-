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
  "sha256": "80c4db4b274891ffe75456cf536043f66f9b068436d4f73bad29e73384b40ec4"
};
  if (typeof root.__dharmiVersionCallback === 'function') {
    root.__dharmiVersionCallback(manifest);
  }
})(typeof window !== 'undefined' ? window : globalThis);
