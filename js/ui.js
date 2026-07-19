/**
 * ui.js
 * View switching + D-pad focus management, plus rendering for the two
 * data-driven list views: the Live TV channel list (grouped by category,
 * filterable by search + favourites tab) and the playlists manager.
 *
 * Changes applied:
 *  - Favourites tab uses a heart (♥) icon; channel rows show hearts not stars
 *  - A-Z toggle: when on, renders all channels flat alphabetical (no category headers)
 *    but still respects separate playlists (each playlist still groups separately)
 *    when multiple playlists are active
 *  - Playlist jump dropdown stays open (focus returns to it after selection)
 *  - Search only opens keyboard on OK press while focused; readonly otherwise
 *  - Active playlist badge moved to bottom-right corner
 */
var UI = (function () {

    var views = ['home', 'channels', 'playlists', 'url', 'player', 'epg'];
    var currentView = 'home';
    var focusIndex = {};
    var osdTimer = null;
    var channelsTab = 'all'; // 'all' | 'fav'
    var alphaMode = false;   // true = flat alphabetical, false = grouped by category
    var lastFocusedChannelIdx = -1; // tracks last focused channel row index so topbar nav can restore it
    var playlistsMode = 'normal'; // 'normal' | 'rename-select' | 'epg-select' | 'delete-select'
    var deleteSelection = {}; // playlist id -> true, while playlistsMode === 'delete-select'

    function init() {
        views.forEach(function (v) { focusIndex[v] = 0; });
        showView('home');

        document.body.addEventListener('click', function (e) {
            var actionEl = e.target.closest('[data-action]');
            if (actionEl) { handleAction(actionEl.dataset.action, actionEl); return; }

            // On the TV remote, list rows (channels, playlists) only ever
            // needed a keydown handler for the OK button -- D-pad focus
            // already told you which row was "selected". Touch has no
            // equivalent of D-pad focus, so a tap has to both focus AND
            // activate the row it lands on.
            var rowEl = e.target.closest('.focusable');
            if (!rowEl) return;
            var focusables = getFocusables(currentView);
            var idx = focusables.indexOf(rowEl);
            if (idx === -1) return;
            focusIndex[currentView] = idx;
            applyFocus();
            activateFocused();
        });

        // A-Z toggle interaction via click (also handled via OK key in remote.js)
        var toggleLabel = document.getElementById('alpha-toggle-label');
        if (toggleLabel) {
            toggleLabel.addEventListener('click', function () { toggleAlphaMode(); });
        }
    }

    function getFocusables(viewName) {
        var root = document.getElementById('view-' + viewName);
        var all = Array.prototype.slice.call(root.querySelectorAll('.focusable'));
        // Elements inside a "display: none" ancestor (e.g. the button-row
        // that isn't active for the current playlists select-mode) report
        // offsetParent === null -- skip those so D-pad nav can't land on
        // something invisible.
        return all.filter(function (el) { return el.offsetParent !== null; });
    }

    function showView(name) {
        views.forEach(function (v) {
            document.getElementById('view-' + v).classList.remove('active');
        });
        document.getElementById('view-' + name).classList.add('active');
        currentView = name;
        applyFocus();
    }

    function applyFocus() {
        var focusables = getFocusables(currentView);
        focusables.forEach(function (el) { el.classList.remove('focused'); });
        if (focusables.length === 0) return;

        if (focusIndex[currentView] >= focusables.length) focusIndex[currentView] = focusables.length - 1;
        if (focusIndex[currentView] < 0) focusIndex[currentView] = 0;

        var el = focusables[focusIndex[currentView]];
        el.classList.add('focused');
        el.focus();
        if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
        // Remember the last focused channel row so topbar->Down restores position
        if (currentView === 'channels' && el.classList.contains('channel-row')) {
            lastFocusedChannelIdx = focusIndex[currentView];
        }
    }

    function moveFocus(delta) {
        if (currentView === 'player') return;
        var focusables = getFocusables(currentView);
        var activeIdx = focusables.indexOf(document.activeElement);
        if (activeIdx !== -1) focusIndex[currentView] = activeIdx;
        focusIndex[currentView] += delta;
        applyFocus();
    }

    function getActiveTabEl() {
        return document.getElementById(channelsTab === 'fav' ? 'tab-fav' : 'tab-all');
    }

    function moveFocusGrid(direction) {
        if (currentView === 'player') return;
        if (currentView === 'home') {
            if (direction === 'left') moveFocus(-1);
            if (direction === 'right') moveFocus(1);
            return;
        }

        if (currentView === 'channels') {
            var focusables = getFocusables('channels');
            var activeEl = document.activeElement;
            var activeIdx = focusables.indexOf(activeEl);
            if (activeIdx !== -1) focusIndex['channels'] = activeIdx;

            // Find the boundary between topbar items and channel rows
            var firstRowIdx = -1;
            var lastTopbarIdx = -1;
            for (var i = 0; i < focusables.length; i++) {
                if (focusables[i].classList.contains('channel-row')) {
                    firstRowIdx = i;
                    lastTopbarIdx = i - 1;
                    break;
                }
            }
            var inTopbar = (firstRowIdx === -1) || (focusIndex['channels'] <= lastTopbarIdx);
            var onFirstChannel = (focusIndex['channels'] === firstRowIdx);
            var onLastTopbar = (focusIndex['channels'] === lastTopbarIdx);
            var onFirstTopbar = (focusIndex['channels'] === 0);

            // Find the last channel-row index, so Down/Up can wrap at the ends of the list
            var lastRowIdx = firstRowIdx;
            for (var r = focusables.length - 1; r >= 0; r--) {
                if (focusables[r].classList.contains('channel-row')) { lastRowIdx = r; break; }
            }
            var onLastChannel = (firstRowIdx !== -1 && focusIndex['channels'] === lastRowIdx);

            if (direction === 'down') {
                if (inTopbar) {
                    // Down from anywhere in topbar → restore last channel or first channel
                    var restoreIdx = (lastFocusedChannelIdx !== -1 && lastFocusedChannelIdx < focusables.length)
                        ? lastFocusedChannelIdx : firstRowIdx;
                    if (restoreIdx !== -1) { focusIndex['channels'] = restoreIdx; applyFocus(); }
                    return;
                }
                if (onLastChannel) {
                    // Wrap: Down from the last channel → jump to the first channel
                    focusIndex['channels'] = firstRowIdx;
                    applyFocus();
                    return;
                }
                // Normal down within channel list
                moveFocus(1);
                return;
            }

            if (direction === 'up') {
                if (inTopbar) {
                    // Up anywhere in topbar → jump to active tab
                    focusActiveTab();
                    return;
                }
                if (onFirstChannel) {
                    // Wrap: Up from the very first channel → jump to the last channel (reverse of Down's wrap)
                    focusIndex['channels'] = lastRowIdx;
                    applyFocus();
                    return;
                }
                moveFocus(-1);
                return;
            }

            if (direction === 'right') {
                if (inTopbar) {
                    if (onLastTopbar) {
                        // Wrap: right from last topbar item → first topbar item
                        focusIndex['channels'] = 0;
                        applyFocus();
                    } else {
                        moveFocus(1);
                    }
                    return;
                }
                // In channel list: right = favourite (handled in remote.js), nothing here
                return;
            }

            if (direction === 'left') {
                if (inTopbar) {
                    if (onFirstTopbar) {
                        // Wrap: left from first topbar item → last topbar item (search)
                        focusIndex['channels'] = lastTopbarIdx !== -1 ? lastTopbarIdx : 0;
                        applyFocus();
                    } else {
                        moveFocus(-1);
                    }
                    return;
                }
                // In channel list: left = unfavourite (handled in remote.js), nothing here
                return;
            }
            return;
        }

        // All other views: simple linear nav
        if (direction === 'up' || direction === 'left') moveFocus(-1);
        if (direction === 'down' || direction === 'right') moveFocus(1);
    }

    function focusActiveTab() {
        if (currentView !== 'channels') return;
        var tabEl = getActiveTabEl();
        if (!tabEl) return;
        var focusables = getFocusables('channels');
        var idx = focusables.indexOf(tabEl);
        if (idx !== -1) { focusIndex['channels'] = idx; applyFocus(); }
    }

    function activateFocused() {
        var focusables = getFocusables(currentView);
        var active = document.activeElement;
        var idx = focusables.indexOf(active);
        var el = (idx !== -1) ? active : focusables[focusIndex[currentView]];
        if (idx !== -1) focusIndex[currentView] = idx;
        if (!el) return;

        // A-Z toggle: OK activates it
        if (el.id === 'alpha-toggle-label') {
            toggleAlphaMode();
            return;
        }

        // Search: OK unlocks the keyboard
        if (el.id === 'search-input') {
            unlockSearch();
            return;
        }

        if (el.classList.contains('channel-row')) {
            App.playChannel(el.dataset.url, el.dataset.name, el.dataset.playlistId);
        } else if (el.classList.contains('playlist-row')) {
            if (playlistsMode === 'rename-select') {
                App.selectPlaylistForRename(el.dataset.id);
            } else if (playlistsMode === 'epg-select') {
                App.selectPlaylistForEpg(el.dataset.id);
            } else if (playlistsMode === 'delete-select') {
                togglePlaylistDeleteMark(el.dataset.id);
            } else {
                App.togglePlaylistEnabled(el.dataset.id);
            }
        } else if (el.dataset.action) {
            handleAction(el.dataset.action, el);
        }
    }

    function handleAction(action, el) {
        switch (action) {
            case 'go-home': showView('home'); break;
            case 'go-channels': App.enterChannels(); break;
            case 'go-channels-noreset': showView('channels'); break;
            case 'go-playlists': App.enterPlaylists(); break;
            case 'go-url-play': App.enterUrlEntry('play'); break;
            case 'go-browse-media': App.enterBrowse('media'); break;
            case 'go-epg': App.enterEpg(); break;
            case 'epg-time-prev': epgPanTime(-1); break;
            case 'epg-time-next': epgPanTime(1); break;
            case 'add-playlist-url': App.enterUrlEntry('add-playlist'); break;
            case 'add-playlist-file': App.enterBrowse('playlist-file'); break;
            case 'url-submit': App.handleUrlSubmit(); break;
            case 'channels-tab-all': setChannelsTab('all'); break;
            case 'channels-tab-fav': setChannelsTab('fav'); break;
            case 'rename-playlist-mode': setPlaylistsMode('rename-select'); break;
            case 'epg-playlist-mode': setPlaylistsMode('epg-select'); break;
            case 'delete-playlist-mode': setPlaylistsMode('delete-select'); break;
            case 'cancel-playlist-mode': setPlaylistsMode('normal'); break;
            case 'confirm-delete-playlists': App.confirmDeleteSelectedPlaylists(Object.keys(deleteSelection)); break;
            default: break;
        }
    }

    function setChannelsTab(tab) {
        var alreadyOnThisTab = (channelsTab === tab);
        channelsTab = tab;
        document.getElementById('tab-all').classList.toggle('active-tab', tab === 'all');
        document.getElementById('tab-fav').classList.toggle('active-tab', tab === 'fav');

        if (alreadyOnThisTab) {
            // Second click on the same tab: jump to first channel WITHOUT
            // going through applyFocus (which would land on the Back button).
            lastFocusedChannelIdx = -1;
            jumpToChannelListTop();
        } else {
            // Switching to a different tab: reset and re-render.
            lastFocusedChannelIdx = -1;
            App.renderChannelList();
        }
    }

    function getChannelsTab() { return channelsTab; }

    // --- A-Z toggle ---
    function toggleAlphaMode() {
        alphaMode = !alphaMode;
        lastFocusedChannelIdx = -1;
        var sw = document.getElementById('alpha-toggle-switch');
        if (sw) sw.classList.toggle('on', alphaMode);
        var toggleEl = document.getElementById('alpha-toggle-label');
        App.renderChannelList(function () {
            // Restore focus to the A-Z toggle, not the Back button
            if (toggleEl && currentView === 'channels') {
                var focusables = getFocusables('channels');
                var idx = focusables.indexOf(toggleEl);
                if (idx !== -1) {
                    focusIndex['channels'] = idx;
                    applyFocus();
                }
            }
        });
    }

    function getAlphaMode() { return alphaMode; }

    // --- Search unlock (only open keyboard on explicit OK press) ---
    function unlockSearch() {
        var input = document.getElementById('search-input');
        if (!input) return;
        input.removeAttribute('readonly');
        input.classList.add('unlocked');
        input.focus();
        // Re-lock when focus leaves the search input
        input.addEventListener('blur', function onBlur() {
            input.setAttribute('readonly', '');
            input.classList.remove('unlocked');
            input.removeEventListener('blur', onBlur);
        });
    }

    // --- Channel list rendering ---
    function renderChannels(channels, isFavFn) {
        var container = document.getElementById('channel-list');
        container.innerHTML = '';

        if (channels.length === 0) {
            var empty = document.createElement('div');
            empty.className = 'empty-state';
            empty.textContent = channelsTab === 'fav'
                ? 'No favourites yet -- press Right on a channel to add one.'
                : 'No channels match. Add or enable a playlist from the Playlists screen.';
            container.appendChild(empty);
            return;
        }

        if (alphaMode) {
            // Flat alphabetical — no category separation.
            // If multiple playlists are active we still keep them separated
            // (each playlist is its own block, sorted internally).
            var multiSource = channels.some(function (ch) {
                return channels[0].playlistId !== ch.playlistId;
            });

            if (multiSource) {
                // Group by playlist, then sort each group alphabetically
                var plGroups = {};
                var plOrder = [];
                channels.forEach(function (ch) {
                    if (!plGroups[ch.playlistId]) {
                        plGroups[ch.playlistId] = { name: ch.playlistName, items: [] };
                        plOrder.push(ch.playlistId);
                    }
                    plGroups[ch.playlistId].items.push(ch);
                });
                plOrder.forEach(function (plId) {
                    var group = plGroups[plId];
                    group.items.sort(function (a, b) { return a.name.localeCompare(b.name); });

                    var header = document.createElement('div');
                    header.className = 'channel-group-header';
                    header.textContent = group.name;
                    container.appendChild(header);

                    group.items.forEach(function (ch) { appendChannelRow(container, ch, isFavFn); });
                });
            } else {
                // Single playlist: pure alphabetical, no headers
                var sorted = channels.slice().sort(function (a, b) { return a.name.localeCompare(b.name); });
                sorted.forEach(function (ch) { appendChannelRow(container, ch, isFavFn); });
            }
        } else {
            // Grouped by category (original behaviour)
            var multiSrc = channels.some(function (ch) {
                return channels[0].playlistId !== ch.playlistId;
            });

            var groups = {};
            var order = [];
            channels.forEach(function (ch) {
                var category = ch.group || 'Uncategorized';
                var g = multiSrc ? (ch.playlistName + ' \u2022 ' + category) : category;
                if (!groups[g]) { groups[g] = []; order.push(g); }
                groups[g].push(ch);
            });

            order.forEach(function (groupName) {
                var header = document.createElement('div');
                header.className = 'channel-group-header';
                header.textContent = groupName;
                container.appendChild(header);
                groups[groupName].forEach(function (ch) { appendChannelRow(container, ch, isFavFn); });
            });
        }

        var active = document.activeElement;
        var searchHasFocus = active && active.id === 'search-input';
        var typeSelectHasFocus = active && active.id === 'type-filter-select';
        var playlistJumpFocus = active && active.id === 'playlist-jump-select';
        var alphaToggleFocus = active && active.id === 'alpha-toggle-label';

        if (searchHasFocus || typeSelectHasFocus || playlistJumpFocus || alphaToggleFocus) {
            // Keep focus exactly where it is; just update our tracked index.
            if (currentView === 'channels') {
                var stillFocusables = getFocusables('channels');
                var activeIdx = stillFocusables.indexOf(active);
                if (activeIdx !== -1) focusIndex['channels'] = activeIdx;
            }
        } else if (currentView === 'channels') {
            // Default: land on the first channel row, never the Back button.
            var focusables = getFocusables('channels');
            var firstRow = -1;
            for (var fi = 0; fi < focusables.length; fi++) {
                if (focusables[fi].classList.contains('channel-row')) { firstRow = fi; break; }
            }
            focusIndex['channels'] = firstRow !== -1 ? firstRow : 0;
            applyFocus();
        }
    }

    function appendChannelRow(container, ch, isFavFn) {
        var row = document.createElement('div');
        row.className = 'channel-row focusable';
        row.tabIndex = 0;
        row.dataset.url = ch.url;
        row.dataset.name = ch.name;
        row.dataset.playlistId = ch.playlistId;

        var logo = document.createElement('img');
        logo.className = 'channel-logo' + (ch.logo ? '' : ' no-logo');
        if (ch.logo) logo.src = ch.logo;
        row.appendChild(logo);

        var name = document.createElement('span');
        name.className = 'channel-name';
        name.textContent = ch.name;
        row.appendChild(name);

        // SVG heart icon — avoids font-renderer squishing of Unicode glyphs
        var heart = document.createElement('span');
        heart.className = 'fav-heart' + (isFavFn(ch.playlistId, ch.url) ? ' active' : '');
        heart.innerHTML = '<svg class="heart-svg" viewBox="0 0 32 29" xmlns="http://www.w3.org/2000/svg"><path d="M16 27 C16 27 2 17 2 8.5 C2 4.4 5.4 1 9.5 1 C12 1 14.3 2.3 16 4.3 C17.7 2.3 20 1 22.5 1 C26.6 1 30 4.4 30 8.5 C30 17 16 27 16 27Z" fill="none" stroke="currentColor" stroke-width="2.2"/></svg>';
        row.appendChild(heart);

        container.appendChild(row);
    }

    function setActivePlaylistBadge(text) {
        document.getElementById('active-playlist-name').textContent = text || '';
    }

    var lastTypeOptionsKey = null;

    function setTypeFilterOptions(types, currentValue) {
        var select = document.getElementById('type-filter-select');
        if (!select) return;
        var key = types.join('|');
        if (key !== lastTypeOptionsKey) {
            lastTypeOptionsKey = key;
            select.innerHTML = '';
            var allOpt = document.createElement('option');
            allOpt.value = 'all';
            allOpt.textContent = 'Type: All';
            select.appendChild(allOpt);
            types.forEach(function (t) {
                var opt = document.createElement('option');
                opt.value = t;
                opt.textContent = 'Type: ' + t;
                select.appendChild(opt);
            });
        }
        if (select.value !== currentValue) { /* reset handled externally */ }
        select.value = currentValue;
    }

    // --- Playlist jump dropdown ---
    // Stays open / refocusable: after user picks a playlist, focus returns
    // to the dropdown so they can keep selecting without getting stuck.
    var lastPlaylistOptionsKey = null;

    function setPlaylistJumpOptions(playlists) {
        var select = document.getElementById('playlist-jump-select');
        if (!select) return;

        var key = playlists.map(function (p) { return p.id; }).join('|');
        if (key === lastPlaylistOptionsKey) return;
        lastPlaylistOptionsKey = key;

        select.innerHTML = '';
        var headerOpt = document.createElement('option');
        headerOpt.value = '';
        headerOpt.textContent = 'Jump to playlist';
        select.appendChild(headerOpt);

        playlists.forEach(function (p) {
            var opt = document.createElement('option');
            opt.value = p.id;
            opt.textContent = p.name;
            select.appendChild(opt);
        });

        select.value = '';
    }

    // Scroll the channel list so the first row belonging to targetPlaylistId
    // is visible, but do NOT move D-pad focus away from wherever it currently is.
    function scrollToPlaylist(targetPlaylistId) {
        var container = document.getElementById('channel-list');
        var children = container ? Array.prototype.slice.call(container.children) : [];
        var focusables = getFocusables('channels');

        for (var i = 0; i < children.length; i++) {
            var child = children[i];
            // Find the first channel-row belonging to this playlist
            if (child.classList.contains('channel-row') &&
                String(child.dataset.playlistId) === String(targetPlaylistId)) {

                // Prefer scrolling to the group header immediately above this row
                var scrollTarget = child;
                if (i > 0 && children[i - 1].classList.contains('channel-group-header')) {
                    scrollTarget = children[i - 1];
                }
                scrollTarget.scrollIntoView({ block: 'start' });

                // Update saved index so Down from topbar lands on the first row
                var rowFocusIdx = focusables.indexOf(child);
                if (rowFocusIdx !== -1) lastFocusedChannelIdx = rowFocusIdx;
                break;
            }
        }
    }

    function focusSearchInput() {
        if (currentView !== 'channels') return;
        var focusables = getFocusables('channels');
        var input = document.getElementById('search-input');
        var idx = focusables.indexOf(input);
        if (idx === -1) return;
        focusIndex['channels'] = idx;
        applyFocus();
        if (input.select) input.select();
    }

    function focusTypeSelect() {
        if (currentView !== 'channels') return;
        var focusables = getFocusables('channels');
        var select = document.getElementById('type-filter-select');
        var idx = focusables.indexOf(select);
        if (idx === -1) return;
        focusIndex['channels'] = idx;
        applyFocus();
    }

    function focusChannelRow(url, playlistId) {
        if (currentView !== 'channels') return;
        var rows = document.querySelectorAll('#channel-list .channel-row');
        var target = null;
        for (var i = 0; i < rows.length; i++) {
            if (rows[i].dataset.url === url && String(rows[i].dataset.playlistId) === String(playlistId)) {
                target = rows[i];
                break;
            }
        }
        if (!target) return;
        var focusables = getFocusables('channels');
        var idx = focusables.indexOf(target);
        if (idx === -1) return;
        focusIndex['channels'] = idx;
        applyFocus();
    }

    function jumpToChannelListTop() {
        if (currentView !== 'channels') return;
        var container = document.getElementById('channel-list');
        if (container) container.scrollTop = 0;

        var focusables = getFocusables('channels');
        var firstRowIdx = -1;
        for (var i = 0; i < focusables.length; i++) {
            if (focusables[i].classList.contains('channel-row')) { firstRowIdx = i; break; }
        }
        if (firstRowIdx !== -1) {
            focusIndex['channels'] = firstRowIdx;
            applyFocus();
        }
    }

    // --- Playlists manager: rename / delete select-modes ---
    // 'normal'       -- OK on a row toggles it enabled/disabled (default)
    // 'rename-select'-- OK on a row jumps straight to the Rename screen for it
    // 'epg-select'   -- OK on a row jumps straight to the "Set EPG Link" screen
    // 'delete-select'-- OK on a row marks/unmarks it, then Confirm Delete removes all marked

    function setPlaylistsMode(mode) {
        playlistsMode = mode;
        deleteSelection = {};

        document.getElementById('playlists-button-row').classList.toggle('row-hidden', mode !== 'normal');
        document.getElementById('playlists-select-cancel-row').classList.toggle('row-hidden',
            mode !== 'rename-select' && mode !== 'epg-select');
        document.getElementById('playlists-delete-confirm-row').classList.toggle('row-hidden', mode !== 'delete-select');

        var confirmBtn = document.getElementById('btn-confirm-delete');
        if (confirmBtn) confirmBtn.textContent = 'Confirm Delete';

        var hint = document.getElementById('playlists-hint');
        if (hint) {
            if (mode === 'rename-select') {
                hint.textContent = 'Select a playlist to rename \u2022 Return = cancel';
            } else if (mode === 'epg-select') {
                hint.textContent = 'Select a playlist to assign an EPG link \u2022 Return = cancel';
            } else if (mode === 'delete-select') {
                hint.textContent = 'OK = select/deselect playlists to delete, then confirm \u2022 Return = cancel';
            } else {
                hint.textContent = 'OK = toggle in Live TV \u2022 Return = back';
            }
        }

        var rows = document.querySelectorAll('#playlist-list .playlist-row');
        for (var i = 0; i < rows.length; i++) rows[i].classList.remove('marked-delete');

        focusIndex['playlists'] = 0;
        if (currentView === 'playlists') applyFocus();
    }

    function getPlaylistsMode() { return playlistsMode; }

    function togglePlaylistDeleteMark(id) {
        if (deleteSelection[id]) { delete deleteSelection[id]; } else { deleteSelection[id] = true; }

        var row = document.querySelector('#playlist-list .playlist-row[data-id="' + id + '"]');
        if (row) row.classList.toggle('marked-delete', !!deleteSelection[id]);

        var count = Object.keys(deleteSelection).length;
        var confirmBtn = document.getElementById('btn-confirm-delete');
        if (confirmBtn) confirmBtn.textContent = count > 0 ? ('Confirm Delete (' + count + ')') : 'Confirm Delete';
    }

    // --- Playlist manager rendering ---
    function renderPlaylists(manifest) {
        var list = document.getElementById('playlist-list');
        list.innerHTML = '';

        if (manifest.length === 0) {
            var empty = document.createElement('div');
            empty.className = 'empty-state';
            empty.textContent = 'No playlists yet. Add one from a URL or a USB .m3u file.';
            list.appendChild(empty);
            return;
        }

        manifest.forEach(function (pl) {
            var li = document.createElement('li');
            li.className = 'playlist-row focusable';
            li.tabIndex = 0;
            li.dataset.id = pl.id;

            var check = document.createElement('span');
            check.className = 'playlist-checkbox' + (pl.enabled ? ' checked' : '');
            check.textContent = pl.enabled ? '\u2611' : '\u2610';
            li.appendChild(check);

            var name = document.createElement('span');
            name.className = 'playlist-name-text';
            name.textContent = pl.name;
            li.appendChild(name);

            var meta = document.createElement('span');
            meta.className = 'playlist-meta';
            meta.textContent = pl.channelCount + ' channels' + (pl.epgUrl ? ' \u2022 EPG linked' : '');
            li.appendChild(meta);

            list.appendChild(li);
        });

        focusIndex['playlists'] = 0;
        if (currentView === 'playlists') applyFocus();
    }

    function setUrlDisplay(text) {
        document.getElementById('url-display').value = text || '';
    }

    function setUrlViewTitle(text) {
        document.getElementById('url-view-title').textContent = text;
    }

    // --- Electronic Program Guide ---
    // --- EPG grid state ---
    var epgWindowStart = null;  // Date: left edge of the visible time window
    var epgWindowMins = 120;    // how many minutes the grid shows at once
    var epgData = null;         // last data passed to renderEpg, for re-rendering on pan
    var PX_PER_MIN = 8;         // pixels per minute -- controls block widths

    function renderEpg(data) {
        epgData = data;
        if (!epgWindowStart) {
            // Default: start 30 mins before now so current programmes are visible
            var now = new Date();
            epgWindowStart = new Date(now.getTime() - 30 * 60000);
            epgWindowStart.setSeconds(0, 0);
            // Round down to nearest 30 min
            epgWindowStart.setMinutes(Math.floor(epgWindowStart.getMinutes() / 30) * 30);
        }

        var msg = document.getElementById('epg-message');
        if (data.message) {
            msg.textContent = data.message;
            msg.classList.remove('hidden');
        } else {
            msg.classList.add('hidden');
        }

        document.getElementById('epg-topbar-title').textContent =
            data.channelName ? ('EPG  \u2014  ' + data.channelName) : 'EPG';

        var sidebar = document.getElementById('epg-sidebar');
        var timeHeader = document.getElementById('epg-time-header');
        var grid = document.getElementById('epg-grid');

        sidebar.innerHTML = '';
        timeHeader.innerHTML = '';
        grid.innerHTML = '';

        var windowEnd = new Date(epgWindowStart.getTime() + epgWindowMins * 60000);
        var totalPx = epgWindowMins * PX_PER_MIN;

        // --- Sidebar header spacer ---
        var sbHeader = document.createElement('div');
        sbHeader.className = 'epg-sidebar-header';
        sidebar.appendChild(sbHeader);

        // --- Time header: one slot per 30 mins ---
        timeHeader.style.width = totalPx + 'px';
        for (var t = new Date(epgWindowStart); t < windowEnd; t = new Date(t.getTime() + 30 * 60000)) {
            var slot = document.createElement('div');
            slot.className = 'epg-time-slot';
            slot.style.width = (30 * PX_PER_MIN) + 'px';
            slot.textContent = formatEpgTime(t);
            timeHeader.appendChild(slot);
        }

        // --- Now line ---
        var nowDate = new Date();
        if (nowDate >= epgWindowStart && nowDate < windowEnd) {
            var nowLine = document.createElement('div');
            nowLine.className = 'epg-now-line';
            var nowOffset = (nowDate - epgWindowStart) / 60000 * PX_PER_MIN;
            nowLine.style.left = nowOffset + 'px';
            nowLine.style.top = '0';
            grid.appendChild(nowLine);
        }

        // --- Channels ---
        var channels = data.channels || [];
        channels.forEach(function (ch) {
            // Sidebar label
            var sbCh = document.createElement('div');
            sbCh.className = 'epg-sidebar-channel';
            sbCh.title = ch.name;
            sbCh.textContent = ch.name;
            sidebar.appendChild(sbCh);

            // Programme row
            var row = document.createElement('div');
            row.className = 'epg-channel-row';
            row.style.width = totalPx + 'px';

            var cursor = epgWindowStart.getTime();

            (ch.programmes || []).forEach(function (prog) {
                if (!prog.start || !prog.stop) return;
                var pStart = prog.start.getTime();
                var pStop = prog.stop.getTime();

                // Skip programmes entirely outside the window
                if (pStop <= epgWindowStart.getTime() || pStart >= windowEnd.getTime()) return;

                // Clamp to window
                var clampedStart = Math.max(pStart, epgWindowStart.getTime());
                var clampedStop = Math.min(pStop, windowEnd.getTime());

                // Fill any gap before this block
                if (clampedStart > cursor) {
                    var gap = document.createElement('div');
                    gap.className = 'epg-block-gap';
                    gap.style.width = ((clampedStart - cursor) / 60000 * PX_PER_MIN) + 'px';
                    row.appendChild(gap);
                }

                var blockW = (clampedStop - clampedStart) / 60000 * PX_PER_MIN;
                var block = document.createElement('div');
                block.className = 'epg-block focusable' + (prog.isNow ? ' epg-block-now' : '');
                block.tabIndex = 0;
                block.style.width = blockW + 'px';
                block.dataset.channelUrl = ch.url;
                block.dataset.channelPlaylistId = ch.playlistId;

                var titleEl = document.createElement('div');
                titleEl.className = 'epg-block-title';
                titleEl.textContent = prog.title;
                block.appendChild(titleEl);

                var timeEl = document.createElement('div');
                timeEl.className = 'epg-block-time';
                timeEl.textContent = formatEpgTime(prog.start) + ' - ' + formatEpgTime(prog.stop);
                block.appendChild(timeEl);

                row.appendChild(block);
                cursor = clampedStop;
            });

            // Fill trailing gap
            if (cursor < windowEnd.getTime()) {
                var trailGap = document.createElement('div');
                trailGap.className = 'epg-block-gap';
                trailGap.style.width = ((windowEnd.getTime() - cursor) / 60000 * PX_PER_MIN) + 'px';
                row.appendChild(trailGap);
            }

            grid.appendChild(row);
        });

        // Sync sidebar vertical scroll with grid scroll
        var scrollArea = document.getElementById('epg-scroll-area');
        scrollArea.onscroll = function () {
            sidebar.scrollTop = scrollArea.scrollTop;
        };

        // Scroll now-line into view horizontally (centre it)
        if (nowDate >= epgWindowStart && nowDate < windowEnd) {
            var nowPx = (nowDate - epgWindowStart) / 60000 * PX_PER_MIN;
            scrollArea.scrollLeft = Math.max(0, nowPx - (1920 - 220) / 2);
        }

        // Focus first block
        var firstBlock = grid.querySelector('.epg-block');
        if (firstBlock) {
            focusIndex['epg'] = 0;
            if (currentView === 'epg') {
                firstBlock.classList.add('focused');
                firstBlock.focus();
            }
        }
    }

    function epgPanTime(direction) {
        // direction: -1 = earlier, +1 = later; pans by 1 hour
        if (!epgWindowStart) return;
        epgWindowStart = new Date(epgWindowStart.getTime() + direction * 60 * 60000);
        if (epgData) renderEpg(epgData);
    }

    function formatEpgTime(d) {
        if (!d) return '--:--';
        var hh = d.getHours();
        var mm = d.getMinutes();
        return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
    }

    // --- Player: channel info popup (OK press) ---
    var channelInfoTimer = null;

    function showChannelInfo(data) {
        var box = document.getElementById('channel-info');
        if (!box) return;
        document.getElementById('channel-info-name').textContent = (data && data.name) || '';
        document.getElementById('channel-info-meta').textContent = (data && data.meta) || '';
        box.classList.add('visible');
        clearTimeout(channelInfoTimer);
        channelInfoTimer = setTimeout(function () {
            box.classList.remove('visible');
        }, 5000);
    }

    function hideChannelInfo() {
        clearTimeout(channelInfoTimer);
        var box = document.getElementById('channel-info');
        if (box) box.classList.remove('visible');
    }

    // --- Player OSD ---
    function showOsd(title) {
        var osd = document.getElementById('osd');
        document.getElementById('osd-title').textContent = title || '';
        osd.classList.remove('hidden');
        resetOsdTimer();
    }

    function updateOsdProgress(currentSec, durationSec) {
        var fill = document.getElementById('osd-progress-fill');
        var time = document.getElementById('osd-time');
        var pct = durationSec > 0 ? (currentSec / durationSec) * 100 : 0;
        fill.style.width = pct + '%';
        time.textContent = formatTime(currentSec) + ' / ' + formatTime(durationSec);
    }

    function setOsdState(text) {
        document.getElementById('osd-state').textContent = text || '';
    }

    function resetOsdTimer() {
        clearTimeout(osdTimer);
        osdTimer = setTimeout(function () {
            document.getElementById('osd').classList.add('hidden');
        }, 4000);
    }

    function formatTime(sec) {
        sec = Math.max(0, Math.floor(sec || 0));
        var m = Math.floor(sec / 60);
        var s = sec % 60;
        return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
    }

    return {
        init: init,
        showView: showView,
        getCurrentView: function () { return currentView; },
        moveFocusGrid: moveFocusGrid,
        activateFocused: activateFocused,
        renderChannels: renderChannels,
        getChannelsTab: getChannelsTab,
        getAlphaMode: getAlphaMode,
        resetLastFocusedChannel: function () { lastFocusedChannelIdx = -1; },
        setActivePlaylistBadge: setActivePlaylistBadge,
        setTypeFilterOptions: setTypeFilterOptions,
        setPlaylistJumpOptions: setPlaylistJumpOptions,
        scrollToPlaylist: scrollToPlaylist,
        focusSearchInput: focusSearchInput,
        focusTypeSelect: focusTypeSelect,
        focusActiveTab: focusActiveTab,
        focusChannelRow: focusChannelRow,
        jumpToChannelListTop: jumpToChannelListTop,
        renderPlaylists: renderPlaylists,
        setPlaylistsMode: setPlaylistsMode,
        getPlaylistsMode: getPlaylistsMode,
        setUrlDisplay: setUrlDisplay,
        setUrlViewTitle: setUrlViewTitle,
        renderEpg: renderEpg,
        epgPanTime: epgPanTime,
        showOsd: showOsd,
        updateOsdProgress: updateOsdProgress,
        setOsdState: setOsdState,
        resetOsdTimer: resetOsdTimer,
        showChannelInfo: showChannelInfo,
        hideChannelInfo: hideChannelInfo
    };

})();
