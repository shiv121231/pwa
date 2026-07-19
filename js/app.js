/**
 * app.js
 * Top-level glue. Owns the "mode" for the reused generic views (url entry,
 * file browse) and wires Playlists / Favourites / Player into what the UI
 * renders.
 *
 * Changes applied:
 *  - zapChannel uses lastRenderedChannels order (preserves category order),
 *    so Left/Right while watching stays within the same category sequence
 *    rather than jumping to the next alphabetical channel in a different one.
 *  - Playlist jump dropdown: wires playlist-jump-select; after jump, refocuses
 *    dropdown so it stays usable without getting stuck.
 *  - Active playlist badge moved to bottom-right (CSS change); text kept same.
 */
var App = (function () {

    var urlMode = 'play';
    var browseMode = 'media';
    var currentUrlText = '';
    var searchQuery = '';
    var renameTargetId = null;
    var epgTargetId = null;

    var lastRenderedChannels = [];
    var currentChannelIndex = -1;
    var playbackReturnView = 'home';
    var typeFilter = 'all';
    var availableTypes = [];

    function init() {
        UI.init();
        Remote.init();

        var fileInput = document.getElementById('local-file-input');
        if (fileInput) {
            fileInput.addEventListener('change', function (e) {
                onLocalFilePicked(e.target.files && e.target.files[0]);
            });
        }

        Playlists.init(function () {
            Favourites.init(function () {
                refreshActivePlaylistBadge();
            });
        });

        Player.setStateChangeListener(function (state, extra) {
            switch (state) {
                case 'PLAYING': UI.setOsdState('Playing'); break;
                case 'PAUSED': UI.setOsdState('Paused'); break;
                case 'BUFFERING':
                    UI.setOsdState('Buffering' + (typeof extra === 'number' ? ' ' + extra + '%' : ''));
                    break;
                case 'TIME_UPDATE': UI.updateOsdProgress(extra.current, extra.duration); break;
                case 'ENDED': UI.setOsdState('Ended'); UI.showView('home'); break;
                case 'ERROR': UI.setOsdState('Error: ' + extra); break;
                default: break;
            }
        });

        document.getElementById('url-display').addEventListener('input', function (e) {
            currentUrlText = e.target.value;
        });

        document.getElementById('search-input').addEventListener('input', function (e) {
            searchQuery = e.target.value;
            renderChannelList();
        });

        document.getElementById('type-filter-select').addEventListener('change', function (e) {
            setTypeFilter(e.target.value);
        });

        // Playlist jump dropdown: jump to first channel in that playlist's
        // section, then reset value back to placeholder so it stays re-usable.
        var playlistJumpSelect = document.getElementById('playlist-jump-select');
        if (playlistJumpSelect) {
            playlistJumpSelect.addEventListener('change', function (e) {
                var targetId = e.target.value;
                if (!targetId) return;

                // Scroll the channel list to the first channel in that playlist
                // WITHOUT moving D-pad focus away from the dropdown.
                UI.scrollToPlaylist(targetId);

                // Reset value back to placeholder so the dropdown stays re-usable,
                // then immediately refocus it so the user can pick again.
                e.target.value = '';
                e.target.classList.add('focused');
                e.target.focus();
            });
        }

        document.addEventListener('visibilitychange', function () {
            if (document.hidden && Player.getState() === 'PLAYING') Player.pause();
        });
    }

    // --- Navigation entry points ---

    function enterChannels() {
        UI.showView('channels');
        refreshActivePlaylistBadge();
        renderChannelList();
    }

    function enterPlaylists() {
        UI.showView('playlists');
        UI.setPlaylistsMode('normal');
        UI.renderPlaylists(Playlists.list());
    }

    function enterUrlEntry(mode) {
        urlMode = mode;
        currentUrlText = '';
        document.getElementById('url-display').value = '';
        UI.setUrlViewTitle(mode === 'add-playlist' ? 'Enter Playlist (.m3u) URL' : 'Enter Stream URL');
        UI.showView('url');
    }

    function enterRenamePlaylist(id, currentName) {
        urlMode = 'rename-playlist';
        renameTargetId = id;
        currentUrlText = currentName;
        document.getElementById('url-display').value = currentName;
        UI.setUrlViewTitle('Rename Playlist');
        UI.showView('url');
    }

    function enterSetEpgUrl(id, playlistName, currentEpgUrl) {
        urlMode = 'set-epg-url';
        epgTargetId = id;
        currentUrlText = currentEpgUrl || '';
        document.getElementById('url-display').value = currentEpgUrl || '';
        UI.setUrlViewTitle('EPG (XMLTV) Link for "' + playlistName + '"');
        UI.showView('url');
    }

    function enterBrowse(mode) {
        browseMode = mode;
        var input = getFilePickerInput();
        input.value = ''; // reset so picking the same file twice still fires 'change'
        input.click();
    }

    // --- Channels (Live TV) ---

    function renderChannelList(onRendered) {
        Playlists.getEnabledChannels(function (channels) {
            var typesSeen = {};
            channels.forEach(function (ch) { if (ch.group) typesSeen[ch.group] = true; });
            availableTypes = Object.keys(typesSeen).sort();
            if (typeFilter !== 'all' && availableTypes.indexOf(typeFilter) === -1) {
                typeFilter = 'all';
            }
            UI.setTypeFilterOptions(availableTypes, typeFilter);

            // Update playlist jump dropdown with enabled playlists
            var enabledPlaylists = Playlists.list().filter(function (p) { return p.enabled; });
            UI.setPlaylistJumpOptions(enabledPlaylists);

            var tab = UI.getChannelsTab();
            var filtered = channels.filter(function (ch) {
                if (typeFilter !== 'all' && ch.group !== typeFilter) return false;
                if (searchQuery && ch.name.toLowerCase().indexOf(searchQuery.toLowerCase()) === -1) return false;
                if (tab === 'fav' && !Favourites.isFavourite(ch.playlistId, ch.url)) return false;
                return true;
            });

            // In alpha mode, reorder filtered list to match the flat-alpha display order
            // so zapChannel follows the same order the user sees on screen.
            if (UI.getAlphaMode()) {
                var multiSource = filtered.some(function (ch) {
                    return filtered[0] && filtered[0].playlistId !== ch.playlistId;
                });
                if (multiSource) {
                    // Group by playlist, sort each group, then flatten
                    var plGroups = {};
                    var plOrder = [];
                    filtered.forEach(function (ch) {
                        if (!plGroups[ch.playlistId]) { plGroups[ch.playlistId] = []; plOrder.push(ch.playlistId); }
                        plGroups[ch.playlistId].push(ch);
                    });
                    var reordered = [];
                    plOrder.forEach(function (plId) {
                        plGroups[plId].sort(function (a, b) { return a.name.localeCompare(b.name); });
                        plGroups[plId].forEach(function (ch) { reordered.push(ch); });
                    });
                    filtered = reordered;
                } else {
                    filtered = filtered.slice().sort(function (a, b) { return a.name.localeCompare(b.name); });
                }
            }

            lastRenderedChannels = filtered;
            UI.renderChannels(filtered, function (playlistId, url) { return Favourites.isFavourite(playlistId, url); });
            if (typeof onRendered === 'function') onRendered();
        });
    }

    function setTypeFilter(value) {
        if ((value || 'all') === typeFilter) return; // no change, nothing to do
        typeFilter = value || 'all';
        UI.resetLastFocusedChannel();
        renderChannelList();
    }

    function favouriteFocused() {
        setFavouriteOnFocused(true);
    }

    function unfavouriteFocused() {
        setFavouriteOnFocused(false);
    }

    function setFavouriteOnFocused(shouldFavourite) {
        var focused = document.querySelector('#view-channels .channel-row.focused');
        if (!focused) return;
        var url = focused.dataset.url;
        var playlistId = focused.dataset.playlistId;
        var alreadyFav = Favourites.isFavourite(playlistId, url);
        if (shouldFavourite === alreadyFav) return;

        // Update the heart icon on this row immediately -- no re-render needed
        // for the visual feedback, since the in-memory state is already updated
        // synchronously by Favourites.toggle before its callback fires.
        var heart = focused.querySelector('.fav-heart');
        if (heart) heart.classList.toggle('active', shouldFavourite);

        Favourites.toggle(playlistId, url, function () {
            // If we're on the Favourites tab a full re-render is needed to
            // remove the unfavourited row from the list. Otherwise skip it
            // to avoid any visible flicker or focus reset.
            if (UI.getChannelsTab() === 'fav') {
                renderChannelList();
            }
        });
    }

    function playChannel(url, name, playlistId) {
        var idx = findChannelIndex(url, playlistId);
        if (idx === -1) {
            currentChannelIndex = -1;
            playbackReturnView = 'home';
            startPlayback(url, name);
            return;
        }
        playChannelAtIndex(idx);
    }

    // zapChannel stays within the same category (group + playlistId) as the
    // currently playing channel. It wraps around within that category only.
    // In alpha mode (no category separation) it wraps across the whole list.
    function zapChannel(direction) {
        if (currentChannelIndex === -1 || lastRenderedChannels.length === 0) return;

        if (UI.getAlphaMode()) {
            // Alpha mode: no category concept, wrap across everything
            var next = (currentChannelIndex + direction + lastRenderedChannels.length) % lastRenderedChannels.length;
            playChannelAtIndex(next);
            return;
        }

        // Category mode: collect indices of channels in the same group+playlist
        var current = lastRenderedChannels[currentChannelIndex];
        var currentGroup = current.group || '';
        var currentPlaylistId = current.playlistId;

        var categoryIndices = [];
        for (var i = 0; i < lastRenderedChannels.length; i++) {
            var ch = lastRenderedChannels[i];
            if ((ch.group || '') === currentGroup && ch.playlistId === currentPlaylistId) {
                categoryIndices.push(i);
            }
        }

        if (categoryIndices.length === 0) return;

        // Find position of currentChannelIndex within the category slice
        var posInCategory = categoryIndices.indexOf(currentChannelIndex);
        if (posInCategory === -1) posInCategory = 0;

        var nextPos = (posInCategory + direction + categoryIndices.length) % categoryIndices.length;
        playChannelAtIndex(categoryIndices[nextPos]);
    }

    function playChannelAtIndex(idx) {
        if (idx < 0 || idx >= lastRenderedChannels.length) return;
        currentChannelIndex = idx;
        playbackReturnView = 'channels';
        UI.hideChannelInfo();
        var ch = lastRenderedChannels[idx];
        var title = ch.name + '  (' + (idx + 1) + '/' + lastRenderedChannels.length + ')';
        startPlayback(ch.url, title, ch);
    }

    function findChannelIndex(url, playlistId) {
        for (var i = 0; i < lastRenderedChannels.length; i++) {
            if (lastRenderedChannels[i].url === url && lastRenderedChannels[i].playlistId === playlistId) return i;
        }
        return -1;
    }

    function refreshActivePlaylistBadge() {
        var count = Playlists.enabledCount();
        UI.setActivePlaylistBadge(count === 0 ? 'No playlists enabled' : count + ' playlist' + (count === 1 ? '' : 's') + ' active');
    }

    // --- Playlists manager ---

    function togglePlaylistEnabled(id) {
        Playlists.toggleEnabled(id, function () {
            UI.renderPlaylists(Playlists.list());
            refreshActivePlaylistBadge();
        });
    }

    function selectPlaylistForRename(id) {
        var meta = Playlists.list().filter(function (p) { return p.id === id; })[0];
        if (!meta) return;
        UI.setPlaylistsMode('normal');
        enterRenamePlaylist(meta.id, meta.name);
    }

    function selectPlaylistForEpg(id) {
        var meta = Playlists.list().filter(function (p) { return p.id === id; })[0];
        if (!meta) return;
        UI.setPlaylistsMode('normal');
        enterSetEpgUrl(meta.id, meta.name, meta.epgUrl);
    }

    function confirmDeleteSelectedPlaylists(ids) {
        if (!ids || ids.length === 0) { UI.setPlaylistsMode('normal'); return; }
        var remaining = ids.length;
        ids.forEach(function (id) {
            Epg.clearCache(id);
            Playlists.deletePlaylist(id, function () {
                remaining--;
                if (remaining === 0) {
                    UI.setPlaylistsMode('normal');
                    UI.renderPlaylists(Playlists.list());
                    refreshActivePlaylistBadge();
                }
            });
        });
    }

    // --- URL entry submit ---

    function handleUrlSubmit() {
        if (!currentUrlText) return;

        if (urlMode === 'add-playlist') {
            Playlists.addFromUrl(currentUrlText, null, function () {
                UI.showView('playlists');
                UI.renderPlaylists(Playlists.list());
                refreshActivePlaylistBadge();
            }, function (err) {
                console.log('[App] addFromUrl failed: ' + err.message);
                UI.setUrlDisplay(currentUrlText + '  (failed: ' + err.message + ')');
            });
        } else if (urlMode === 'rename-playlist') {
            Playlists.rename(renameTargetId, currentUrlText, function () {
                UI.showView('playlists');
                UI.renderPlaylists(Playlists.list());
            });
        } else if (urlMode === 'set-epg-url') {
            Epg.clearCache(epgTargetId);
            Playlists.setEpgUrl(epgTargetId, currentUrlText, function () {
                UI.showView('playlists');
                UI.renderPlaylists(Playlists.list());
            });
        } else {
            playbackReturnView = 'home';
            startPlayback(currentUrlText, currentUrlText);
        }
    }

    // --- File browse ---

    // Browsing an arbitrary filesystem/USB tree (tizen.filesystem.listStorages
    // + resolve + listFiles) has no browser equivalent -- web pages cannot
    // enumerate a device's storage. The practical web replacement is the
    // OS's own native file picker (<input type="file">): the user still
    // sees "Internal Storage" / any mounted USB drive that Android surfaces
    // through its Files/document-picker UI, they just pick a file directly
    // instead of the app drawing its own folder tree. There is no directory
    // drilling to manage (browseStack is gone) -- one picker call, one file.
    function getFilePickerInput() {
        var input = document.getElementById('local-file-input');
        input.accept = (browseMode === 'playlist-file')
            ? '.m3u,.m3u8,audio/x-mpegurl,application/vnd.apple.mpegurl,text/plain'
            : 'video/*,audio/*';
        return input;
    }

    function onLocalFilePicked(fileObj) {
        if (!fileObj) return; // user cancelled the picker

        if (browseMode === 'playlist-file') {
            Playlists.addFromLocalFile(fileObj, null, function () {
                UI.showView('playlists');
                UI.renderPlaylists(Playlists.list());
                refreshActivePlaylistBadge();
            }, function (err) {
                console.log('[App] addFromLocalFile failed: ' + err.message);
            });
        } else {
            // Object URLs are scoped to this page/session -- fine for
            // immediate local playback, but they can't be persisted for
            // "resume later" the way a real file path could.
            var objectUrl = URL.createObjectURL(fileObj);
            playbackReturnView = 'home';
            startPlayback(objectUrl, fileObj.name);
        }
    }

    // --- Player: channel info popup ---

    function showChannelInfo() {
        var ch = (currentChannelIndex !== -1) ? lastRenderedChannels[currentChannelIndex] : null;

        if (!ch) {
            // Not playing from the channel list (manual URL / local file) --
            // show whatever we know.
            UI.showChannelInfo({ name: 'Now Playing', meta: Player.getState() });
            return;
        }

        var parts = [];
        parts.push('Ch ' + (currentChannelIndex + 1) + ' / ' + lastRenderedChannels.length);
        if (ch.group) parts.push(ch.group);
        if (ch.playlistName) parts.push(ch.playlistName);
        parts.push(Player.getState());

        var nowPlaying = ch.tvgId ? Epg.getNowPlaying(ch.playlistId, ch.tvgId) : null;
        if (nowPlaying) parts.push('Now: ' + nowPlaying.title);

        UI.showChannelInfo({ name: ch.name, meta: parts.join('   •   ') });
    }

    // --- Electronic Program Guide ---

    function enterEpg() {
        UI.showView('epg');

        var enabledPlaylists = Playlists.list().filter(function (p) { return p.enabled && p.epgUrl; });
        if (enabledPlaylists.length === 0) {
            UI.renderEpg({ channels: [], message: 'No EPG link assigned. Go to Playlists and press "Set EPG Link" for at least one enabled playlist.' });
            return;
        }

        // Find the focused/playing channel to use as the title hint
        var focusedRow = document.querySelector('#view-channels .channel-row.focused');
        var focusedCh = null;
        if (focusedRow) {
            focusedCh = lastRenderedChannels.filter(function (c) {
                return c.url === focusedRow.dataset.url && String(c.playlistId) === String(focusedRow.dataset.playlistId);
            })[0] || null;
        }

        // Build channel list from all enabled, EPG-linked playlists, fetching data as needed
        var now = new Date();
        var remaining = enabledPlaylists.length;
        var allChannelData = [];

        enabledPlaylists.forEach(function (pl) {
            Epg.fetchForPlaylist(pl.id, pl.epgUrl, function () {
                // Get channels for this playlist
                Playlists.getChannels(pl.id, function (channels) {
                    channels.forEach(function (ch) {
                        var programmes = ch.tvgId ? Epg.getProgrammes(pl.id, ch.tvgId) : [];
                        if (programmes.length === 0) return; // skip channels with no EPG data
                        var withNow = programmes.map(function (p) {
                            return {
                                start: p.start, stop: p.stop, title: p.title, desc: p.desc,
                                isNow: p.start && p.stop && now >= p.start && now < p.stop
                            };
                        });
                        allChannelData.push({
                            name: ch.name,
                            url: ch.url,
                            playlistId: pl.id,
                            programmes: withNow
                        });
                    });
                    remaining--;
                    if (remaining === 0) {
                        allChannelData.sort(function (a, b) { return a.name.localeCompare(b.name); });
                        UI.renderEpg({
                            channelName: focusedCh ? focusedCh.name : null,
                            channels: allChannelData,
                            message: allChannelData.length === 0
                                ? 'No EPG programme data found. Check your EPG URL or tvg-id fields in the playlist.'
                                : null
                        });
                    }
                });
            }, function (err) {
                remaining--;
                if (remaining === 0) {
                    UI.renderEpg({ channels: allChannelData, message: allChannelData.length === 0 ? 'Failed to load EPG: ' + err.message : null });
                }
            });
        });
    }

    // --- Playback ---

    function startPlayback(uri, title, channelMeta) {
        UI.showView('player');
        UI.showOsd(title);
        Player.open(uri, channelMeta || null);
    }

    function stopPlayback() {
        Player.stop();
        Player.close();
        currentChannelIndex = -1;
        UI.hideChannelInfo();
    }

    function exitPlayer() {
        var returningTo = playbackReturnView;
        var nowPlaying = (returningTo === 'channels' && currentChannelIndex !== -1)
            ? lastRenderedChannels[currentChannelIndex]
            : null;
        stopPlayback();
        UI.showView(returningTo);
        if (nowPlaying) UI.focusChannelRow(nowPlaying.url, nowPlaying.playlistId);
    }

    return {
        init: init,
        enterChannels: enterChannels,
        enterPlaylists: enterPlaylists,
        enterUrlEntry: enterUrlEntry,
        enterBrowse: enterBrowse,
        renderChannelList: renderChannelList,
        favouriteFocused: favouriteFocused,
        unfavouriteFocused: unfavouriteFocused,
        playChannel: playChannel,
        zapChannel: zapChannel,
        showChannelInfo: showChannelInfo,
        enterEpg: enterEpg,
        togglePlaylistEnabled: togglePlaylistEnabled,
        selectPlaylistForRename: selectPlaylistForRename,
        selectPlaylistForEpg: selectPlaylistForEpg,
        confirmDeleteSelectedPlaylists: confirmDeleteSelectedPlaylists,
        handleUrlSubmit: handleUrlSubmit,
        stopPlayback: stopPlayback,
        exitPlayer: exitPlayer
    };

})();

window.onload = function () {
    App.init();
};
