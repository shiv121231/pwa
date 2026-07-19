# VLC-like Player — PWA build

Converted from the Tizen TV widget (`TizenVlcTv_v90.wgt`) to an installable
Progressive Web App for Android (and any other modern browser).

## What changed

| Area | Tizen build | PWA build |
|---|---|---|
| Video playback | `webapis.avplay` (Samsung hardware AVPlay) | HTML5 `<video>` + [hls.js](https://github.com/video-dev/hls.js) for `.m3u8`/HLS sources |
| App data (playlists, favourites) | `tizen.filesystem` (`wgt-private` root) | `localStorage`, same async read/write API |
| Local playlist import | `tizen.filesystem.resolve(path)` | Native `<input type="file">` + `FileReader` |
| "Browse Local/USB" | Tizen's `listStorages`/`listFiles` folder tree | Native OS file picker (one tap, no in-app folder browsing — the browser can't enumerate a device's storage) |
| Remote-control keys | `tizen.tvinputdevice.registerKey` | Removed (no-op guarded in `remote.js`); touch tap-to-activate added to list rows in `ui.js` |
| App exit | `tizen.application.getCurrentApplication().exit()` | Removed (web apps can't self-close); guarded no-op left in place |
| Layout | Fixed 1920×1080 canvas | Same 1920×1080 canvas, uniformly scaled + centered to fit any screen via `js/scale.js` (see below) |
| Manifest | `config.xml` | `manifest.webmanifest` + `service-worker.js` for installability/offline shell |

### Why the layout is "scaled," not rewritten
The original CSS is hand-tuned in fixed pixels for a 1920×1080 TV screen,
and `ui.js`'s D-pad/EPG-grid navigation measures real element positions.
Rewriting ~350 lines of that into fluid mobile CSS risked subtly breaking
the grid navigation logic. Instead, `#app-stage` keeps the original layout
completely intact, and `js/scale.js` uniformly scales + centers it to fit
the real device viewport — the same technique many kiosk/TV-style web apps
use to target multiple screen sizes from one layout. It's designed for
landscape use (the manifest requests landscape orientation), and will
letterbox with black bars on a portrait phone.

## Known limitations (browser sandbox, not fixable from JS)

- **Custom stream HTTP headers** (`#EXTVLCOPT` User-Agent/Referrer/Origin
  overrides some IPTV providers require) can't be attached to a `<video>`
  request from JavaScript — only AVPlay's native layer could do that. Any
  channel that *requires* a spoofed header to authorize will fail to play
  here even though it worked on the TV. The only fix is routing playback
  through a small proxy server you control that injects the headers
  server-side.
- **RTSP** streams aren't supported by any browser's `<video>` element —
  only HTTP(S)-delivered HLS/DASH or progressive MP4/WebM will play.
- **No persistent local-file paths.** Picking a local video/playlist file
  uses the OS file picker each time; there's no saved path to silently
  re-open later the way `tizen.filesystem` allowed.

## Running it

Any static file server works — service workers require either `https://`
or `http://localhost`.

```bash
cd pwa
python3 -m http.server 8080
# then open http://localhost:8080 on the Android device (or use adb reverse
# for a device plugged in over USB), or deploy the folder to any static host
# (GitHub Pages, Netlify, Cloudflare Pages, etc.) and open the https:// URL.
```

On Android Chrome, open the URL, then use the **⋮ menu → "Install app"**
(or the automatic install banner) to add it to the home screen as a
standalone app.

## Icons

`icon.png` (512×512) from the original package was reused for
`icons/icon-192.png` and `icons/icon-512.png`. Padded "maskable" variants
(`icons/icon-*-maskable.png`) were generated so Android's adaptive-icon
mask (circle/squircle/rounded-square) doesn't crop the artwork.
