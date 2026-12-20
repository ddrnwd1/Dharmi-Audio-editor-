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
  "sha256": "f43b73ee3384c298e0d959028000f16c8bc0013ee7e26f807ffdd2f9d36767ba"
};
  if (typeof root.__dharmiVersionCallback === 'function') {
    root.__dharmiVersionCallback(manifest);
  }
})(typeof window !== 'undefined' ? window : globalThis);
