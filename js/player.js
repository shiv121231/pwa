/**
 * player.js (PWA / Android version)
 *
 * Original Tizen build used Samsung's webapis.avplay (hardware AVPlay).
 * That API does not exist outside Tizen TVs, so this is a full rewrite
 * on top of a plain HTML5 <video> element, using hls.js for .m3u8/HLS
 * sources (Android's WebView/Chrome has no native HLS support -- only
 * Safari/iOS does). Direct progressive files (mp4, mkv-in-browser-limits,
 * etc.) play through the native <video> element with no extra library.
 *
 * The public API (open/play/pause/stop/close/seekRelative/getState/
 * getDuration/setStateChangeListener) is kept identical to the old
 * player.js so ui.js/app.js/remote.js did not need to change.
 *
 * KNOWN LIMITATIONS vs the Tizen build (browser sandbox restrictions,
 * not fixable from JS):
 *  - Custom per-channel HTTP headers (#EXTVLCOPT User-Agent / Referrer /
 *    Origin) cannot be attached to a <video> request. AVPlay could set
 *    these natively; browsers never expose that for media loads. Streams
 *    that *require* a spoofed User-Agent or Referer to authorize will
 *    fail here even though they worked on the TV. The only browser-side
 *    fix is routing playback through a small proxy server you control
 *    that injects the headers server-side -- there's no client-only fix.
 *  - RTSP is not supported by any browser's <video> element. Only
 *    HTTP(S)-delivered HLS, DASH-via-hls.js's limited support, or
 *    progressive MP4/WebM streams will play.
 */
var Player = (function () {

    var video = null;
    var hls = null;
    var state = 'IDLE'; // IDLE | OPENING | READY | PLAYING | PAUSED | BUFFERING | ERROR | ENDED
    var durationSec = 0;
    var onStateChange = null; // callback(state, extra)
    var timeUpdateRaf = null;

    function log(msg) {
        console.log('[Player] ' + msg);
    }

    function ensureVideoEl() {
        if (video) return video;
        video = document.getElementById('av-player');
        if (!video) return null;

        video.addEventListener('waiting', function () { setState('BUFFERING'); });
        video.addEventListener('playing', function () {
            state = 'PLAYING';
            setState('PLAYING');
        });
        video.addEventListener('pause', function () {
            if (state !== 'IDLE' && state !== 'ENDED') {
                state = 'PAUSED';
                setState('PAUSED');
            }
        });
        video.addEventListener('ended', function () {
            state = 'ENDED';
            setState('ENDED');
        });
        video.addEventListener('error', function () {
            var err = video.error;
            var msg = err ? ('code ' + err.code) : 'unknown media error';
            log('video element error: ' + msg);
            setState('ERROR', msg);
        });
        video.addEventListener('loadedmetadata', function () {
            durationSec = isFinite(video.duration) ? video.duration : 0;
        });
        video.addEventListener('timeupdate', function () {
            setState('TIME_UPDATE', { current: video.currentTime, duration: durationSec });
        });

        return video;
    }

    function isHlsUrl(url) {
        return /\.m3u8($|\?)/i.test(url);
    }

    function open(url, channelMeta) {
        close();

        var el = ensureVideoEl();
        if (!el) {
            setState('ERROR', 'no <video> element found');
            return;
        }

        if (channelMeta && (channelMeta.userAgent || channelMeta.referrer)) {
            log('note: this stream requests custom headers (User-Agent/Referer) ' +
                'which browsers cannot attach to media requests -- playback may ' +
                'fail with a 403 if the source enforces them.');
        }

        state = 'OPENING';
        setState('OPENING');

        try {
            if (isHlsUrl(url) && window.Hls && window.Hls.isSupported()) {
                hls = new window.Hls({
                    // Mirrors the old AVPlay fast-start tuning: start low,
                    // ramp up once bandwidth is known, keep buffers modest
                    // so the first frame appears quickly.
                    maxBufferLength: 15,
                    startLevel: 0,
                    abrEwmaDefaultEstimate: 500000
                });
                hls.on(window.Hls.Events.ERROR, function (event, data) {
                    if (data.fatal) {
                        log('hls fatal error: ' + data.type + ' / ' + data.details);
                        setState('ERROR', data.details);
                    }
                });
                hls.on(window.Hls.Events.MANIFEST_PARSED, function () {
                    state = 'READY';
                    play();
                });
                hls.loadSource(url);
                hls.attachMedia(el);
            } else if (isHlsUrl(url) && el.canPlayType('application/vnd.apple.mpegurl')) {
                // Safari / iOS-based WebViews play HLS natively; hls.js is
                // unnecessary (and unsupported) there.
                el.src = url;
                el.addEventListener('loadedmetadata', function onReady() {
                    el.removeEventListener('loadedmetadata', onReady);
                    state = 'READY';
                    play();
                });
            } else {
                // Progressive / direct file (mp4, webm, local blob: URL, etc.)
                el.src = url;
                el.addEventListener('loadedmetadata', function onReady() {
                    el.removeEventListener('loadedmetadata', onReady);
                    state = 'READY';
                    play();
                });
            }
        } catch (e) {
            log('open() threw: ' + e.message);
            setState('ERROR', e.message);
        }
    }

    function play() {
        var el = ensureVideoEl();
        if (!el) return;
        var p = el.play();
        if (p && typeof p.catch === 'function') {
            p.catch(function (e) {
                // Most common cause on mobile: autoplay-with-sound block.
                // Surface it as an error state so the UI can show a "tap to
                // play" affordance instead of silently doing nothing.
                log('play() rejected: ' + e.message);
                setState('ERROR', 'Tap to start playback: ' + e.message);
            });
        }
        state = 'PLAYING';
        setState('PLAYING');
    }

    function pause() {
        var el = ensureVideoEl();
        if (!el) return;
        el.pause();
        state = 'PAUSED';
        setState('PAUSED');
    }

    function togglePause() {
        if (state === 'PLAYING') pause();
        else if (state === 'PAUSED') play();
    }

    function stop() {
        var el = ensureVideoEl();
        if (el) {
            try { el.pause(); } catch (e) { /* ignore */ }
        }
        state = 'IDLE';
    }

    function close() {
        var el = ensureVideoEl();
        if (hls) {
            try { hls.destroy(); } catch (e) { /* ignore */ }
            hls = null;
        }
        if (el) {
            try {
                el.pause();
                el.removeAttribute('src');
                el.load();
            } catch (e) { /* nothing was open */ }
        }
        state = 'IDLE';
        durationSec = 0;
    }

    // jumpSec: positive seeks forward, negative seeks backward
    function seekRelative(jumpSec) {
        var el = ensureVideoEl();
        if (!el) return;
        try {
            var target = el.currentTime + jumpSec;
            if (target < 0) target = 0;
            el.currentTime = target;
        } catch (e) {
            log('seek failed: ' + e.message);
        }
    }

    function getState() { return state; }
    function getDuration() { return durationSec; }

    function setState(s, extra) {
        if (typeof onStateChange === 'function') onStateChange(s, extra);
    }

    function setStateChangeListener(cb) {
        onStateChange = cb;
    }

    return {
        open: open,
        play: play,
        pause: pause,
        togglePause: togglePause,
        stop: stop,
        close: close,
        seekRelative: seekRelative,
        getState: getState,
        getDuration: getDuration,
        setStateChangeListener: setStateChangeListener
    };

})();
