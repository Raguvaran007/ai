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
define(['./workbox-43e44e5a'], (function (workbox) { 'use strict';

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
    "revision": "25e1579a9a9f1bf711b61a00c8722d24"
  }, {
    "url": "favicon.ico",
    "revision": "1eb0e56801042cecb95162dd12b37c80"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "118245abedb34b753aba88bedab59b3d"
  }, {
    "url": "assets/workbox-window.prod.es5-Bd17z0YL.js",
    "revision": null
  }, {
    "url": "assets/web-lxZbwunZ.js",
    "revision": null
  }, {
    "url": "assets/web-lxVQKCRE.js",
    "revision": null
  }, {
    "url": "assets/web-DvwE_Ppw.js",
    "revision": null
  }, {
    "url": "assets/web-DpzFKL6o.js",
    "revision": null
  }, {
    "url": "assets/web-DL89FXHs.js",
    "revision": null
  }, {
    "url": "assets/web-C1my_cD7.js",
    "revision": null
  }, {
    "url": "assets/web-BnNpNntK.js",
    "revision": null
  }, {
    "url": "assets/web-BOQYPAWA.js",
    "revision": null
  }, {
    "url": "assets/index-DKrq8JHP.css",
    "revision": null
  }, {
    "url": "assets/index-BlaD1cbV.js",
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
    "revision": "75f956cf2c2a3035517cc241b6f93619"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("/index.html"), {
    denylist: [/^\/api(\/|$)/, /^\/auth\/mobile(\/|$)/, /^\/downloads(\/|$)/]
  }));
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
