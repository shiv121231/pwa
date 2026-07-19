/**
 * storage.js (PWA / Android version)
 *
 * Original Tizen build stored JSON files under the 'wgt-private' virtual
 * filesystem root. That API doesn't exist in a browser. This rewrite uses
 * localStorage instead, which -- unlike on old Tizen TV firmware -- has
 * solid, well-documented persistence guarantees on Android/Chrome and
 * survives app restarts and reinstalled-from-homescreen PWA launches
 * (it's cleared only if the user clears site data/storage).
 *
 * Callback signatures are kept identical to the old storage.js (still
 * async-style, even though localStorage itself is synchronous) so nothing
 * in playlists.js has to change.
 */
var Storage = (function () {

    var PREFIX = 'vlctv:';

    function available() {
        try {
            var testKey = PREFIX + '__test__';
            localStorage.setItem(testKey, '1');
            localStorage.removeItem(testKey);
            return true;
        } catch (e) {
            return false;
        }
    }

    function readJSON(filename, onSuccess, onError) {
        if (!available()) {
            onError && onError(new Error('localStorage unavailable'));
            return;
        }
        try {
            var raw = localStorage.getItem(PREFIX + filename);
            if (raw === null) {
                onSuccess(null); // key simply doesn't exist yet -- expected on first run
                return;
            }
            var parsed = null;
            try { parsed = JSON.parse(raw); } catch (e) { parsed = null; }
            onSuccess(parsed);
        } catch (e) {
            console.log('[Storage] readJSON(' + filename + ') failed: ' + e.message);
            onError && onError(e);
        }
    }

    function writeJSON(filename, data, onSuccess, onError) {
        if (!available()) {
            onError && onError(new Error('localStorage unavailable'));
            return;
        }
        try {
            localStorage.setItem(PREFIX + filename, JSON.stringify(data));
            onSuccess && onSuccess();
        } catch (e) {
            // Most likely QuotaExceededError -- localStorage is typically
            // capped around 5-10MB per origin on Android/Chrome.
            console.log('[Storage] writeJSON(' + filename + ') failed: ' + e.message);
            onError && onError(e);
        }
    }

    function remove(filename, onSuccess, onError) {
        try {
            localStorage.removeItem(PREFIX + filename);
            onSuccess && onSuccess();
        } catch (e) {
            console.log('[Storage] remove(' + filename + ') failed: ' + e.message);
            onError && onError(e);
        }
    }

    return { readJSON: readJSON, writeJSON: writeJSON, remove: remove };

})();
