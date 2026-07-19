/**
 * service-worker.js
 * Caches the app shell (HTML/CSS/JS/icons) so the app installs cleanly and
 * still opens offline. Deliberately does NOT cache IPTV streams, playlist
 * URLs, or EPG/XMLTV fetches -- those are always live network requests,
 * same as the original Tizen build, since caching video/playlist data
 * would just serve stale channel lists.
 */
var CACHE_NAME = 'vlctv-shell-v1';

var SHELL_FILES = [
    './',
    './index.html',
    './manifest.webmanifest',
    './css/style.css',
    './js/scale.js',
    './js/storage.js',
    './js/m3u-parser.js',
    './js/playlists.js',
    './js/epg.js',
    './js/favourites.js',
    './js/player.js',
    './js/ui.js',
    './js/remote.js',
    './js/app.js',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './icons/apple-touch-icon.png'
];

self.addEventListener('install', function (event) {
    event.waitUntil(
        caches.open(CACHE_NAME).then(function (cache) {
            return cache.addAll(SHELL_FILES);
        })
    );
    self.skipWaiting();
});

self.addEventListener('activate', function (event) {
    event.waitUntil(
        caches.keys().then(function (names) {
            return Promise.all(
                names.filter(function (n) { return n !== CACHE_NAME; })
                     .map(function (n) { return caches.delete(n); })
            );
        })
    );
    self.clients.claim();
});

self.addEventListener('fetch', function (event) {
    var req = event.request;

    // Only handle same-origin GETs for the app shell itself. Everything
    // else (IPTV streams, playlist/M3U URLs, XMLTV/EPG fetches, the hls.js
    // CDN script) goes straight to the network untouched.
    if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) {
        return;
    }

    event.respondWith(
        caches.match(req).then(function (cached) {
            var networkFetch = fetch(req).then(function (response) {
                if (response && response.ok) {
                    var copy = response.clone();
                    caches.open(CACHE_NAME).then(function (cache) { cache.put(req, copy); });
                }
                return response;
            }).catch(function () { return cached; });

            // Cache-first for instant loads, but still refresh the cache
            // in the background so updates propagate.
            return cached || networkFetch;
        })
    );
});
