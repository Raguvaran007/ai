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
define(['./workbox-b6aaf91b'], (function (workbox) { 'use strict';

  workbox.setCacheNameDetails({
    prefix: "vektor-ai-v2"
  });
  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "vektor-icon.png",
    "revision": "07b59b64ca04a3dd89f47ecab2a8b084"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "042e609119b80f3eaa0a3c2bbd2aacb6"
  }, {
    "url": "pwa-512x512.png",
    "revision": "3f3406a9431c53228bcec2496aeda043"
  }, {
    "url": "pwa-192x192.png",
    "revision": "bd2dcf879cf952e2da0e1a37cace69e7"
  }, {
    "url": "index.html",
    "revision": "55606964b1c2a1254c2d7f05d87631a5"
  }, {
    "url": "favicon.ico",
    "revision": "1eb0e56801042cecb95162dd12b37c80"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "118245abedb34b753aba88bedab59b3d"
  }, {
    "url": "assets/web-p7cjozPm.js",
    "revision": null
  }, {
    "url": "assets/web-lmMJJSh-.js",
    "revision": null
  }, {
    "url": "assets/web-jlNIR1sT.js",
    "revision": null
  }, {
    "url": "assets/web-DjaYg-Dd.js",
    "revision": null
  }, {
    "url": "assets/web-DiG35rgb.js",
    "revision": null
  }, {
    "url": "assets/web-DhhT0ZRP.js",
    "revision": null
  }, {
    "url": "assets/web-D3saruyJ.js",
    "revision": null
  }, {
    "url": "assets/web-CbDoRlil.js",
    "revision": null
  }, {
    "url": "assets/web-BbdLq0Xj.js",
    "revision": null
  }, {
    "url": "assets/index-Bf9kSkr5.js",
    "revision": null
  }, {
    "url": "assets/index-B0Q5vGX0.css",
    "revision": null
  }, {
    "url": "assets/esm-Ctx_7Ece.js",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "118245abedb34b753aba88bedab59b3d"
  }, {
    "url": "favicon.ico",
    "revision": "1eb0e56801042cecb95162dd12b37c80"
  }, {
    "url": "pwa-192x192.png",
    "revision": "bd2dcf879cf952e2da0e1a37cace69e7"
  }, {
    "url": "pwa-512x512.png",
    "revision": "3f3406a9431c53228bcec2496aeda043"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "042e609119b80f3eaa0a3c2bbd2aacb6"
  }, {
    "url": "vektor-icon.png",
    "revision": "07b59b64ca04a3dd89f47ecab2a8b084"
  }, {
    "url": "manifest.webmanifest",
    "revision": "2b82fa709e8ac9d5d2ab60666b65d04f"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(({
    request,
    url
  }) => request.mode === "navigate" && !/^\/(api|auth\/mobile|downloads|assets)(\/|$)/.test(url.pathname) && !/\.(css|js|mjs|map|png|jpe?g|svg|ico|webp|woff2?|json|webmanifest)$/i.test(url.pathname), new workbox.NetworkFirst({
    "cacheName": "vektor-html-v2",
    "networkTimeoutSeconds": 5,
    plugins: [new workbox.CacheableResponsePlugin({
      statuses: [200]
    }), {
      handlerDidError: async () => (await caches.match("/index.html", {
        ignoreSearch: true
      })) || Response.error()
    }]
  }), 'GET');
  workbox.registerRoute(/\/api(\/|$)/i, new workbox.NetworkOnly(), 'GET');
  workbox.registerRoute(/^https:\/\/(identitytoolkit|securetoken|accounts)\.googleapis\.com\/.*/i, new workbox.NetworkOnly(), 'GET');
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
