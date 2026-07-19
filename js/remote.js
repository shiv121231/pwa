/**
 * remote.js
 * Registers and dispatches Samsung TV remote keys.
 *
 * Changes applied:
 *  - Return key: first press focuses the Back button in the current view;
 *    second press (while Back is focused) navigates away / exits.
 *  - Playlist-jump <select> stays open after a selection (handled in app.js);
 *    key handling mirrors the type-filter select pattern.
 *  - Search input: OK while focused unlocks the keyboard (readonly removed);
 *    the input itself stays locked until then.
 */
var Remote = (function () {

    var KEYS_TO_REGISTER = [
        'MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop',
        'MediaRewind', 'MediaFastForward', 'MediaTrackPrevious', 'MediaTrackNext',
        'ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue'
    ];

    function registerKeys() {
        if (typeof tizen === 'undefined' || !tizen.tvinputdevice) return;
        KEYS_TO_REGISTER.forEach(function (key) {
            try {
                tizen.tvinputdevice.registerKey(key);
            } catch (e) {
                console.log('[Remote] could not register key ' + key + ': ' + e.message);
            }
        });
    }

    var typeDropdownOpen = false;
    var playlistDropdownOpen = false;

    function init() {
        registerKeys();
        document.addEventListener('keydown', handleKeyDown);

        var typeSelect = document.getElementById('type-filter-select');
        if (typeSelect) {
            typeSelect.addEventListener('change', function () { typeDropdownOpen = false; });
            typeSelect.addEventListener('blur', function () { typeDropdownOpen = false; });
        }

        var playlistJumpSelect = document.getElementById('playlist-jump-select');
        if (playlistJumpSelect) {
            playlistJumpSelect.addEventListener('change', function () { playlistDropdownOpen = false; });
            playlistJumpSelect.addEventListener('blur', function () { playlistDropdownOpen = false; });
        }
    }

    function isFocusedOnChannelRow() {
        var active = document.activeElement;
        return active && active.classList.contains('channel-row');
    }

    function handleKeyDown(e) {
        var view = UI.getCurrentView();
        var active = document.activeElement;
        var isTypeSelectFocused = active && active.id === 'type-filter-select';
        var isPlaylistJumpFocused = active && active.id === 'playlist-jump-select';
        var isSearchFocused = active && active.id === 'search-input';
        var searchUnlocked = isSearchFocused && !active.readOnly;

        // --- Type filter select key handling ---
        if (isTypeSelectFocused) {
            if (typeDropdownOpen) {
                if ([37, 38, 39, 40, 13, 10009].indexOf(e.keyCode) !== -1) {
                    if (e.keyCode === 13 || e.keyCode === 10009) typeDropdownOpen = false;
                    return;
                }
            } else if (e.keyCode === 13) {
                typeDropdownOpen = true;
                return;
            }
        }

        // --- Playlist jump select key handling ---
        if (isPlaylistJumpFocused) {
            if (playlistDropdownOpen) {
                if ([37, 38, 39, 40, 13, 10009].indexOf(e.keyCode) !== -1) {
                    if (e.keyCode === 13 || e.keyCode === 10009) playlistDropdownOpen = false;
                    return;
                }
            } else if (e.keyCode === 13) {
                playlistDropdownOpen = true;
                return;
            }
        }

        // --- Search input: when unlocked, let the OS keyboard handle input ---
        // Only intercept navigation keys that should still work.
        if (searchUnlocked) {
            if (e.keyCode === 10009) {
                // Return while typing: re-lock and go back to active tab
                e.preventDefault();
                active.setAttribute('readonly', '');
                active.classList.remove('unlocked');
                active.blur();
                UI.focusActiveTab();
                return;
            }
            // All other keys pass through to OS keyboard
            return;
        }

        // URL input: Return while typing just blurs (doesn't navigate)
        var isUrlInput = active && active.id === 'url-display' && !active.readOnly;
        if (isUrlInput) {
            if (e.keyCode === 10009) { e.preventDefault(); active.blur(); return; }
            return;
        }

        if ([37, 38, 39, 40, 13].indexOf(e.keyCode) !== -1) {
            e.preventDefault();
        }

        switch (e.keyCode) {
            case 37: // Left
                if (view === 'player') { App.zapChannel(-1); }
                else if (view === 'channels' && isFocusedOnChannelRow()) { App.unfavouriteFocused(); }
                else { UI.moveFocusGrid('left'); }
                break;
            case 39: // Right
                if (view === 'player') { App.zapChannel(1); }
                else if (view === 'channels' && isFocusedOnChannelRow()) { App.favouriteFocused(); }
                else { UI.moveFocusGrid('right'); }
                break;
            case 38: // Up
                UI.moveFocusGrid('up');
                break;
            case 40: // Down
                UI.moveFocusGrid('down');
                break;
            case 13: // Enter / OK
                if (view === 'player') { App.showChannelInfo(); }
                else { UI.activateFocused(); }
                break;
            case 10009: // Return / Back
                handleReturn(view);
                break;

            // --- Media transport ---
            case 10252: // MediaPlayPause
                if (view === 'player') { Player.togglePause(); UI.resetOsdTimer(); }
                else if (view === 'channels') { UI.focusSearchInput(); }
                break;
            case 415: // MediaPlay
                if (view === 'player') { Player.play(); UI.resetOsdTimer(); }
                break;
            case 19: // MediaPause
                if (view === 'player') { Player.pause(); UI.resetOsdTimer(); }
                break;
            case 413: // MediaStop
                if (view === 'player') { App.stopPlayback(); }
                break;
            case 417: // MediaFastForward
                if (view === 'player') { Player.seekRelative(10); UI.resetOsdTimer(); }
                break;
            case 412: // MediaRewind
                if (view === 'player') { Player.seekRelative(-10); UI.resetOsdTimer(); }
                break;

            default:
                if (view === 'player') UI.resetOsdTimer();
                break;
        }
    }

    function handleReturn(view) {
        if (view === 'player') {
            App.exitPlayer();
            return;
        }
        if (view === 'home') {
            try { tizen.application.getCurrentApplication().exit(); }
            catch (e) { /* not running under Tizen */ }
            return;
        }
        if (view === 'epg') {
            UI.showView('channels');
            return;
        }
        if (view === 'playlists') {
            if (UI.getPlaylistsMode() !== 'normal') {
                // First Return while picking/marking playlists: just cancel
                // back to the normal list instead of leaving the screen.
                UI.setPlaylistsMode('normal');
                return;
            }
            UI.showView('home');
            return;
        }
        if (view === 'channels') {
            var activeEl = document.activeElement;
            var isOnTab = activeEl && (activeEl.id === 'tab-all' || activeEl.id === 'tab-fav');
            if (isOnTab) {
                // Already focused on a tab → go home
                UI.showView('home');
            } else {
                // First Return: focus the active tab
                UI.focusActiveTab();
            }
            return;
        }
        // All other views: Return goes home directly
        UI.showView('home');
    }

    return { init: init };

})();
