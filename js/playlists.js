/**
 * playlists.js
 * Manages multiple M3U/IPTV playlists: a manifest of {id, name, sourceType,
 * source, enabled, channelCount, epgUrl} entries, and one cached parsed-channel
 * file per playlist. Any number of playlists can be "enabled" at once --
 * Live TV merges channels from all of them, rather than there being a
 * single active playlist. epgUrl is an optional XMLTV link used by the EPG
 * screen to show programme data for that playlist's channels.
 */
var Playlists = (function () {

    var MANIFEST_FILE = 'playlists_manifest.json';

    var manifest = [];      // [{id, name, sourceType, source, enabled, channelCount}]
    var channelCache = {};  // id -> channels array, populated on demand

    function init(onReady) {
        Storage.readJSON(MANIFEST_FILE, function (data) {
            manifest = data || [];
            // Backward-compat with the earlier single-active-playlist model:
            // any entry saved before this version has no 'enabled' field.
            manifest.forEach(function (p) {
                if (typeof p.enabled === 'undefined') p.enabled = true;
            });
            onReady(manifest);
        }, function () { onReady(manifest); });
    }

    function saveManifest(cb) {
        Storage.writeJSON(MANIFEST_FILE, manifest, cb, cb);
    }

    function makeId() {
        return 'pl_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
    }

    function addFromUrl(url, displayName, onSuccess, onError) {
        var xhr = new XMLHttpRequest();
        xhr.open('GET', url, true);
        xhr.onload = function () {
            if (xhr.status !== 200 && xhr.status !== 0) {
                onError && onError(new Error('HTTP ' + xhr.status));
                return;
            }
            var channels = M3UParser.parse(xhr.responseText);
            if (channels.length === 0) {
                onError && onError(new Error('No channels found in playlist'));
                return;
            }
            finishAdd(displayName || hostNameFromUrl(url), 'url', url, channels, onSuccess, onError);
        };
        xhr.onerror = function () {
            onError && onError(new Error('Network request failed'));
        };
        xhr.send();
    }

    // fileObj is a browser File (from an <input type="file"> picker) --
    // there is no filesystem path to store, since web apps cannot resolve
    // arbitrary paths, so the source we persist is just the file's name
    // (informational only; the playlist itself is fully cached via
    // finishAdd/channelCache, so re-opening the file is never required
    // after the initial import).
    function addFromLocalFile(fileObj, displayName, onSuccess, onError) {
        if (!fileObj) {
            onError && onError(new Error('No file given'));
            return;
        }
        var reader = new FileReader();
        reader.onload = function () {
            var channels = M3UParser.parse(reader.result);
            if (channels.length === 0) {
                onError && onError(new Error('No channels found in playlist'));
                return;
            }
            var name = displayName || fileObj.name.replace(/\.(m3u8?|M3U8?)$/, '');
            finishAdd(name, 'file', fileObj.name, channels, onSuccess, onError);
        };
        reader.onerror = function () {
            onError && onError(new Error('Could not read file'));
        };
        reader.readAsText(fileObj);
    }

    function finishAdd(name, sourceType, source, channels, onSuccess, onError) {
        var id = makeId();
        channelCache[id] = channels;
        Storage.writeJSON('channels_' + id + '.json', channels, function () {
            manifest.push({
                id: id,
                name: name,
                sourceType: sourceType,
                source: source,
                enabled: true, // newly added playlists show up in Live TV immediately
                channelCount: channels.length
            });
            saveManifest(function () { onSuccess && onSuccess(id); });
        }, function (err) { onError && onError(err); });
    }

    function deletePlaylist(id, onSuccess) {
        manifest = manifest.filter(function (p) { return p.id !== id; });
        delete channelCache[id];
        Storage.remove('channels_' + id + '.json', function () {
            saveManifest(function () { onSuccess && onSuccess(); });
        }, function () {
            saveManifest(function () { onSuccess && onSuccess(); });
        });
    }

    function toggleEnabled(id, onSuccess) {
        var p = findById(id);
        if (!p) return;
        p.enabled = !p.enabled;
        saveManifest(function () { onSuccess && onSuccess(p.enabled); });
    }

    function rename(id, newName, onSuccess) {
        var p = findById(id);
        if (!p || !newName) return;
        p.name = newName;
        saveManifest(function () { onSuccess && onSuccess(); });
    }

    function setEpgUrl(id, url, onSuccess) {
        var p = findById(id);
        if (!p) return;
        p.epgUrl = url;
        saveManifest(function () { onSuccess && onSuccess(); });
    }

    function findById(id) {
        return manifest.filter(function (p) { return p.id === id; })[0] || null;
    }

    function getChannels(id, onSuccess) {
        if (channelCache[id]) {
            onSuccess(channelCache[id]);
            return;
        }
        Storage.readJSON('channels_' + id + '.json', function (data) {
            channelCache[id] = data || [];
            onSuccess(channelCache[id]);
        }, function () { onSuccess([]); });
    }

    // Merges channels from every enabled playlist, tagging each channel
    // with its source playlist so favourites and grouping can tell them
    // apart when more than one playlist is enabled at once.
    function getEnabledChannels(onSuccess) {
        var enabled = manifest.filter(function (p) { return p.enabled; });
        if (enabled.length === 0) { onSuccess([]); return; }

        var results = [];
        var remaining = enabled.length;
        enabled.forEach(function (p) {
            getChannels(p.id, function (channels) {
                for (var i = 0; i < channels.length; i++) {
                    var tagged = {};
                    for (var k in channels[i]) tagged[k] = channels[i][k];
                    tagged.playlistId = p.id;
                    tagged.playlistName = p.name;
                    results.push(tagged);
                }
                remaining--;
                if (remaining === 0) onSuccess(results);
            });
        });
    }

    function enabledCount() {
        return manifest.filter(function (p) { return p.enabled; }).length;
    }

    function list() { return manifest; }

    function hostNameFromUrl(url) {
        var m = url.match(/^[a-z]+:\/\/([^\/]+)/i);
        return m ? m[1] : 'Playlist';
    }

    return {
        init: init,
        addFromUrl: addFromUrl,
        addFromLocalFile: addFromLocalFile,
        deletePlaylist: deletePlaylist,
        toggleEnabled: toggleEnabled,
        rename: rename,
        setEpgUrl: setEpgUrl,
        getChannels: getChannels,
        getEnabledChannels: getEnabledChannels,
        enabledCount: enabledCount,
        list: list
    };

})();
