(function (root) {
  var manifest = {
  "version": "2.0.0",
  "publishedBy": "Dharmi Audio Editor Admin",
  "releasedAt": "2026-12-19",
  "title": "Dharmi Audio Editor v2.0.0",
  "notes": [
    "Simplified Windows offline updater by removing the Admin Update Feed URL option",
    "Direct flash updates connect automatically to the built-in release channel",
    "Offline multi-track audio cutter, clip-level FX editor, and MP3/WAV merger"
  ],
  "htmlFile": "Dharmi-Audio-Editor.html",
  "installerFile": "Dharmi-Audio-Editor-Setup.exe"
};
  if (typeof root.__dharmiVersionCallback === 'function') {
    root.__dharmiVersionCallback(manifest);
  }
})(typeof window !== 'undefined' ? window : globalThis);
