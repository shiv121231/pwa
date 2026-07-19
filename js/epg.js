/**
 * epg.js
 * Fetches and parses XMLTV-format Electronic Program Guide data for a
 * playlist's assigned EPG link, and indexes programmes by XMLTV channel id
 * (matched against each channel's tvg-id from its #EXTINF line).
 *
 * XMLTV programme times look like "20260720120000 +0000" (YYYYMMDDHHMMSS,
 * optional UTC offset) -- parseXmltvTime() below converts that to a Date.
 */
var Epg = (function () {

    var cache = {}; // playlistId -> { <tvgId>: [{start, stop, title, desc}, ...] }

    function fetchForPlaylist(playlistId, url, onSuccess, onError) {
        if (cache[playlistId]) {
            onSuccess(cache[playlistId]);
            return;
        }
        var xhr = new XMLHttpRequest();
        xhr.open('GET', url, true);
        xhr.onload = function () {
            if (xhr.status !== 200 && xhr.status !== 0) {
                onError && onError(new Error('HTTP ' + xhr.status));
                return;
            }
            var byChannel;
            try {
                byChannel = parseXmltv(xhr.responseText);
            } catch (e) {
                onError && onError(e);
                return;
            }
            cache[playlistId] = byChannel;
            onSuccess(byChannel);
        };
        xhr.onerror = function () {
            onError && onError(new Error('Network request failed'));
        };
        xhr.send();
    }

    function parseXmltv(text) {
        var byChannel = {};
        var parser = new DOMParser();
        var xml = parser.parseFromString(text, 'text/xml');
        var nodes = xml.getElementsByTagName('programme');

        for (var i = 0; i < nodes.length; i++) {
            var node = nodes[i];
            var chId = node.getAttribute('channel');
            if (!chId) continue;

            var titleNode = node.getElementsByTagName('title')[0];
            var descNode = node.getElementsByTagName('desc')[0];

            var entry = {
                start: parseXmltvTime(node.getAttribute('start')),
                stop: parseXmltvTime(node.getAttribute('stop')),
                title: titleNode ? titleNode.textContent : 'Untitled',
                desc: descNode ? descNode.textContent : ''
            };

            if (!byChannel[chId]) byChannel[chId] = [];
            byChannel[chId].push(entry);
        }

        for (var key in byChannel) {
            byChannel[key].sort(function (a, b) {
                var at = a.start ? a.start.getTime() : 0;
                var bt = b.start ? b.start.getTime() : 0;
                return at - bt;
            });
        }
        return byChannel;
    }

    // "20260720120000 +0100" / "20260720120000+0100" / "20260720120000" (assume UTC)
    function parseXmltvTime(str) {
        if (!str) return null;
        var m = str.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})\s*([+-]\d{4})?/);
        if (!m) return null;

        var utcMillis = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
        if (m[7]) {
            var sign = m[7].charAt(0) === '-' ? -1 : 1;
            var offH = parseInt(m[7].substring(1, 3), 10);
            var offM = parseInt(m[7].substring(3, 5), 10);
            utcMillis -= sign * (offH * 60 + offM) * 60000;
        }
        return new Date(utcMillis);
    }

    // Returns the sorted programme list for a channel, or [] if nothing is
    // cached yet for that playlist (call fetchForPlaylist first).
    function getProgrammes(playlistId, tvgId) {
        var forPlaylist = cache[playlistId];
        if (!forPlaylist || !tvgId) return [];
        return forPlaylist[tvgId] || [];
    }

    // Cache-only lookup of what's airing right now, or null. Used for the
    // channel-info popup, which shouldn't trigger a network fetch of its own.
    function getNowPlaying(playlistId, tvgId) {
        var entries = getProgrammes(playlistId, tvgId);
        var now = new Date();
        for (var i = 0; i < entries.length; i++) {
            var e = entries[i];
            if (e.start && e.stop && now >= e.start && now < e.stop) return e;
        }
        return null;
    }

    function clearCache(playlistId) {
        if (playlistId) delete cache[playlistId];
        else cache = {};
    }

    return {
        fetchForPlaylist: fetchForPlaylist,
        getProgrammes: getProgrammes,
        getNowPlaying: getNowPlaying,
        clearCache: clearCache
    };

})();
