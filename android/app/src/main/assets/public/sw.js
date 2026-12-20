/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "version.js",
    "revision": "b0cf63173dd190acebe743168175e67d"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "6600db0a2563f58c7d81df05cb32ccb4"
  }, {
    "url": "pwa-512x512.png",
    "revision": "cb8da36c5f86237362ade102063644f1"
  }, {
    "url": "pwa-192x192.png",
    "revision": "95aa51e8a16d8766fcaa4d99906734a5"
  }, {
    "url": "index.html",
    "revision": "116b84be34d17a815c021f60aa024a7d"
  }, {
    "url": "icon.svg",
    "revision": "e95af0d3e3c35c7ba36739d8bd9e0b20"
  }, {
    "url": "favicon.ico",
    "revision": "b546b2a76f284c1ec54763a7f87f6a2f"
  }, {
    "url": "brand-logo-mark.png",
    "revision": "f5bcc716b59bcdd551215f9caa8a2adb"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "9313ddde6ae4d8fc789014388ab4fcc5"
  }, {
    "url": "Dharmi-Audio-Editor.html",
    "revision": "40c080012872d36c6aac7d49ca9850a3"
  }, {
    "url": "src/assets/brand-logo-mark.png",
    "revision": "f5bcc716b59bcdd551215f9caa8a2adb"
  }, {
    "url": "assets/workbox-window.prod.es5-Bd17z0YL.js",
    "revision": null
  }, {
    "url": "assets/web-q1NJjBet.js",
    "revision": null
  }, {
    "url": "assets/web-BmJX5Qej.js",
    "revision": null
  }, {
    "url": "assets/index-W4NJoEb1.js",
    "revision": null
  }, {
    "url": "assets/index-BaS2BybR.css",
    "revision": null
  }, {
    "url": "assets/brand-logo-mark-8_V6ISDO.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Gemini_Generated_Image_74329895d13d325c_2367665e.png",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "9313ddde6ae4d8fc789014388ab4fcc5"
  }, {
    "url": "favicon.ico",
    "revision": "b546b2a76f284c1ec54763a7f87f6a2f"
  }, {
    "url": "icon.svg",
    "revision": "e95af0d3e3c35c7ba36739d8bd9e0b20"
  }, {
    "url": "pwa-192x192.png",
    "revision": "95aa51e8a16d8766fcaa4d99906734a5"
  }, {
    "url": "pwa-512x512.png",
    "revision": "cb8da36c5f86237362ade102063644f1"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "6600db0a2563f58c7d81df05cb32ccb4"
  }, {
    "url": "manifest.webmanifest",
    "revision": "9d639befb4d2a5349076bac9f0cfdb8b"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html")));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
