/**
 * favourites.js
 * Tracks favourited channel URLs per playlist (a channel's stream URL is
 * used as its identity, since IPTV lists don't reliably provide a stable
 * unique ID otherwise). Persisted as { playlistId: [url, url, ...] }.
 */
var Favourites = (function () {

    var FILE = 'favourites.json';
    var data = {}; // playlistId -> [url, ...]
    var loaded = false;

    function ensureLoaded(cb) {
        if (loaded) { cb(); return; }
        Storage.readJSON(FILE, function (result) {
            data = result || {};
            loaded = true;
            cb();
        }, function () {
            data = {};
            loaded = true;
            cb();
        });
    }

    function save(cb) {
        Storage.writeJSON(FILE, data, cb, cb);
    }

    function isFavourite(playlistId, url) {
        var list = data[playlistId];
        return !!(list && list.indexOf(url) !== -1);
    }

    function toggle(playlistId, url, cb) {
        ensureLoaded(function () {
            if (!data[playlistId]) data[playlistId] = [];
            var idx = data[playlistId].indexOf(url);
            if (idx === -1) {
                data[playlistId].push(url);
            } else {
                data[playlistId].splice(idx, 1);
            }
            // Call back immediately with the new in-memory state so the UI
            // can update without waiting for the filesystem write to complete.
            cb && cb(isFavourite(playlistId, url));
            // Persist in the background — if this fails the state is still
            // correct for the rest of the session; it just won't survive a restart.
            save(function () {});
        });
    }

    function getFavouriteUrls(playlistId) {
        return data[playlistId] || [];
    }

    function init(cb) {
        ensureLoaded(function () { cb && cb(); });
    }

    return {
        init: init,
        isFavourite: isFavourite,
        toggle: toggle,
        getFavouriteUrls: getFavouriteUrls
    };

})();
