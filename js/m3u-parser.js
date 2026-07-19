/**
 * m3u-parser.js
 * Parses M3U/M3U8 IPTV playlists, including extended EXTINF attributes and
 * #EXTVLCOPT directives for custom HTTP headers (referrer, origin, user-agent).
 * These headers are passed to AVPlay via setStreamingProperty so streams that
 * require specific headers (common with sports/live IPTV) work the same way
 * VLC handles them.
 */
var M3UParser = (function () {

    function parse(text) {
        var lines = text.split(/\r?\n/);
        var channels = [];
        var pending = null;
        var pendingOpts = {};

        for (var i = 0; i < lines.length; i++) {
            var line = lines[i].trim();
            if (!line) continue;

            if (line.indexOf('#EXTINF') === 0) {
                pending = parseExtinf(line);
                pendingOpts = {};
            } else if (line.indexOf('#EXTVLCOPT:') === 0) {
                // Parse http-referrer, http-origin, http-user-agent
                var opt = line.substring('#EXTVLCOPT:'.length);
                var eqIdx = opt.indexOf('=');
                if (eqIdx !== -1) {
                    var key = opt.substring(0, eqIdx).trim().toLowerCase();
                    var val = opt.substring(eqIdx + 1).trim();
                    if (key === 'http-referrer') pendingOpts.referrer = val;
                    else if (key === 'http-origin') pendingOpts.origin = val;
                    else if (key === 'http-user-agent') pendingOpts.userAgent = val;
                }
            } else if (line.indexOf('#') === 0) {
                continue;
            } else {
                var channel = pending || { name: line, logo: '', group: 'Uncategorized', tvgId: '' };
                channel.url = line;
                // Attach any parsed VLC options as HTTP header hints
                if (pendingOpts.referrer) channel.referrer = pendingOpts.referrer;
                if (pendingOpts.origin) channel.origin = pendingOpts.origin;
                if (pendingOpts.userAgent) channel.userAgent = pendingOpts.userAgent;
                channels.push(channel);
                pending = null;
                pendingOpts = {};
            }
        }
        return channels;
    }

    function parseExtinf(line) {
        var lastComma = line.lastIndexOf(',');
        var attrPart = lastComma !== -1 ? line.substring(0, lastComma) : line;
        var namePart = lastComma !== -1 ? line.substring(lastComma + 1).trim() : '';

        var attrs = {};
        var attrRegex = /([\w-]+)="([^"]*)"/g;
        var m;
        while ((m = attrRegex.exec(attrPart)) !== null) {
            attrs[m[1]] = m[2];
        }

        return {
            name: namePart || attrs['tvg-name'] || 'Unnamed Channel',
            logo: attrs['tvg-logo'] || '',
            group: attrs['group-title'] || 'Uncategorized',
            tvgId: attrs['tvg-id'] || ''
        };
    }

    return { parse: parse };

})();
