# M3U8 Plus

A macOS app that downloads HLS (M3U8) video — on-demand videos and live
streams — and saves it as MP4, without re-encoding.

Paste a stream's link, pick a file name, and M3U8 Plus does the rest: it picks
the quality, fetches the segments in parallel, decrypts them, and joins them
into one MP4 with the bundled FFmpeg.

- **Handles what real streams use**: AES-128 encryption, multi-quality master
  playlists, fMP4 / CMAF segments, byte-range playlists, and audio in a
  separate track
- **Never starts over**: pause, quit, resume; a failed segment is retried; an
  expired link can be swapped for a new one and the segments already
  downloaded are kept
- **Private**: no analytics, no telemetry; besides the streams you give it,
  the app only checks its own GitHub Releases for updates, which you can turn
  off

![The download list: finished, stopped, downloading and live downloads, with the selected one's details below](docs/images/downloads.png)

<table>
  <tr>
    <td width="50%">
      <img src="docs/images/new-download.png" alt="New Download dialog"><br>
      <sub><b>New Download</b> — paste a link with ⌘V, name the file, press Enter</sub>
    </td>
    <td width="50%">
      <img src="docs/images/batch.png" alt="Batch Download tab"><br>
      <sub><b>Batch downloads</b> — a list or a CSV file, a file name per video</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/images/settings.png" alt="Settings"><br>
      <sub><b>Settings</b> — quality, queue, connections, timeouts, proxy</sub>
    </td>
    <td width="50%">
      <img src="docs/images/dark.png" alt="The download list in the dark theme, a finished download selected"><br>
      <sub><b>Dark theme</b> — and five languages: English, 繁體中文, 简体中文, 日本語, Deutsch</sub>
    </td>
  </tr>
</table>

## Install

Download `M3U8-Plus-mac_universal-x.y.z.dmg` from
[Releases](https://github.com/BossaGroove/M3U8Plus/releases/latest), open it,
and drag **M3U8 Plus** into Applications.

Requires **macOS 13 (Ventura) or later**. The app is universal: it runs
natively on Apple Silicon and Intel Macs. It's signed with a Developer ID and
notarized by Apple, so it opens like any other app, and it keeps itself up to
date (Settings → Software Update). FFmpeg comes with the app.

**Windows (x64):** `M3U8-Plus-win_x64-x.y.z.exe` (installer) and a `.zip` are
on the same page, provided as is: they're built with each release but never
tested, and they aren't signed, so Windows may warn before running the
installer. Only the installed app updates itself.

## Features

- **On-demand videos**: segments are fetched in parallel (Connections per
  Download, 10 by default) and joined into an MP4 without re-encoding. A queue
  runs as many downloads at once as you choose; the rest wait their turn.
- **Live streams**: recorded straight into an MP4 while they air, until you
  stop them or the stream ends.
- **Quality**: for a playlist with several qualities, Settings → Default
  Quality picks one (Always highest, 2160p, 1080p, 720p or 480p). A quality
  that isn't there falls to the next better one, never a worse one.
- **Stream formats**: MPEG-TS and fMP4 / CMAF segments, playlists whose
  segments are byte ranges of one file, and audio in a separate playlist (the
  default track is downloaded and joined in).
- **Encryption**: AES-128 with the playlist's keys (several keys in one stream
  included), or your own key and IV. DRM-protected streams (Widevine,
  FairPlay, PlayReady) and SAMPLE-AES are refused with a message saying so.
- **Requests like a browser**: a Chrome user agent, the cookies a site sets
  kept for the whole download, your own headers (Origin and Referer filled in
  from the link unless you set them), an HTTP proxy. HTTPS certificates are
  checked; Settings → Allow Invalid Certificates lets a broken host through.
- **Reliable**: a segment that stalls is abandoned after Segment Timeout (30 s)
  and retried (Retries per Segment, 10); a half-downloaded segment is never
  used. A server that says "too many requests" (HTTP 429) slows the download
  down instead of failing it: it waits as long as the server asks and uses
  fewer connections.
- **Stop, start, retry**: a stopped download goes on from the segments it
  already has, also after quitting the app (downloads cut off by quitting come
  back stopped; queued ones stay queued). **Edit** a stopped download to give
  it a new link when the old one expired: the segments it has are kept, and a
  link to a different video is refused.
- **The download list**: progress, status, speed and time left in columns;
  select several to Start, Stop, Retry or Delete them together; a details
  panel shows the selected download's segment map, size, quality, encryption
  and the request it came from. Right-click a download for its menu: Start,
  Stop, Retry, Edit, Open Download Folder, Copy Link, Delete, and for a
  finished one **Play** (in your default player) and **Show in Finder**.
- **Batch downloads**: paste a list, or import a CSV file, with a file name
  per video; every line is checked before anything starts.
- **Software Update** (Settings): checks for a new version at launch and once
  a day, or on demand (also M3U8 Plus → Check for Updates…), and shows what's
  new. Updates can download in the background and install when you quit;
  beta versions are optional.
- **Local M3U8 files**, with a URL prefix for files whose segments are online.
  **Merge Segments** joins TS files you already have (fast, or a slower repair
  merge that re-encodes).
- **Start Downloads Immediately** (on by default): turn it off to collect
  downloads first and start them when you choose.
- **Light and dark themes**, and English, 繁體中文, 简体中文, 日本語 and
  Deutsch (the system's language, or one chosen in Settings), with Noto Sans
  bundled for every language.

## Finding a stream's M3U8 link

Open the video page in Chrome and press ⌥⌘I (F12 on Windows) to open
DevTools. In the **Network** tab, type `m3u8` into the filter box and reload
the page. If the video is an HLS stream, its playlist shows up: right-click it
and choose **Copy → Copy link address**. Then, in M3U8 Plus, press **⌘V** on
the Downloads tab: New Download opens with the link filled in and the cursor
in File Name.

If the site needs them, copy its cookies or other headers from the same
request (**Headers** tab in DevTools) into New Download's Headers box, one
`Name: value` per line.

## Batch downloads

On the **Batch Download** tab, write one video per line: the link, then a
comma and the file name (optional). It's standard CSV, so a name that
contains a comma or a quote goes in double quotes, with quotes doubled:

```csv
https://example.com/videos/1/index.m3u8,First video
https://example.com/videos/2/index.m3u8,"Part 2, the ""finale"""
https://example.com/videos/3/index.m3u8
```

**Import CSV…** reads a file with a header row, `url` and an optional
`filename` column (commas, or semicolons as Excel saves them in many
countries), and adds its rows to the list. **Download All** checks
every line first — links, file names the Mac can't store, names already used
— and adds nothing until they're all right.

## Keyboard shortcuts

| Keys | Where | Does |
| :-- | :-- | :-- |
| ⌘V | Downloads tab | New Download with the copied link |
| Enter | New Download (Source, File Name) | OK |
| Esc | New Download | Close |
| Click, ⌘-click, ⇧-click | Download list | Select one, add or remove one, select a range |
| ⌘A, Esc | Download list | Select all, select none |
| ↑ ↓, ⇧↑ ⇧↓ | Download list | Move the selection, extend it |
| ⌫ | Download list | Delete the selected downloads |
| Right-click | Download list | The download's menu (several selected: for all of them) |

## Known limits

- **HLS only.** DASH (`.mpd`) streams and plain video links aren't supported.
- **AES-128 only.** DRM-protected streams (FairPlay, Widevine, PlayReady) and
  SAMPLE-AES are refused; M3U8 Plus doesn't get around DRM.
- **One audio track.** When a stream offers several (languages, commentary),
  the default one is downloaded. Live streams whose audio comes in a separate
  playlist are recorded without sound.
- **No subtitles.** Subtitle tracks aren't downloaded.
- **macOS first.** The Windows build is provided as is (built, never run or
  tested); there's no Linux build.

## Privacy

M3U8 Plus has no analytics, telemetry or crash reporting. It connects to the
stream links you give it and, for Software Update, to this project's GitHub
Releases, both through your proxy if you set one. An update check sends
nothing about you or your downloads (GitHub sees an IP address, as with any
download), and Settings → Software Update → Check for Updates Automatically
turns it off. Its log files (Settings → Open Log Folder) never contain
cookies, header values, keys, or the tokens in a link's query string.

## Building from source

Requires Node.js 22.12 or later and Yarn 1 (`npm install -g yarn`).

```bash
git clone https://github.com/BossaGroove/M3U8Plus.git
cd M3U8Plus
yarn            # dependencies, plus the FFmpeg binaries (SHA-256 checked)
yarn dev        # run with live reload of the UI
yarn typecheck  # TypeScript (main, preload, shared) and vue-tsc (UI)
yarn pack-mac   # the universal DMG in dist/ (Apple Silicon and Intel)
```

`yarn` downloads the static FFmpeg builds published by
[ffmpeg-static](https://github.com/eugeneware/ffmpeg-static), each checked
against its SHA-256, into `vendor/ffmpeg/<platform>-<arch>/` (`yarn
fetch-ffmpeg` fetches them again). Electron itself is downloaded the first time
`yarn dev` runs. Windows packaging (`yarn pack-win`) isn't maintained or
tested at the moment.

| Path | Contents |
| :-- | :-- |
| `src/main/` | Main process: windows, downloading, decryption, merging with FFmpeg, playback |
| `src/preload/` | The bridge that gives the sandboxed UI its `window.api` |
| `src/renderer/` | UI: Vue 3 + Element Plus (`index.html` main window, `player.html` player) |
| `src/shared/` | Types and the IPC contract shared by the main process and the UI |
| `src/locale/` | Translations: `en.json` (base language), `zh-HK`, `zh-CN`, `ja`, `de` |
| `resource/icon/` | App icon: `AppIcon.icon` (Icon Composer source) and the files `yarn icons` makes from it |
| `scripts/` | FFmpeg download, icon build, locale checks, the development app bundle |

**Translations**: all text the app shows is in `src/locale/`. Edit `en.json`
first, then the same keys in the other files; `yarn typecheck` reports
missing keys and mismatched `{placeholders}`. Messages use vue-i18n syntax, so
`|` and `@` can't appear as plain text.

## Third-party licenses

- **FFmpeg** is a separate, GPL-licensed program. Its license and build notes
  ship with the app (`Contents/Resources/ffmpeg.LICENSE` and `ffmpeg.README`).
- **Noto Sans** (Latin, JP, SC, HK; via [Fontsource](https://fontsource.org))
  is licensed under the SIL Open Font License 1.1; the license texts ship with
  the app (`Contents/Resources/licenses/`).

## Credits

M3U8 Plus is a ground-up rewrite (TypeScript, Electron, Vue 3), with
practically none of the original code left, but it started from, and owes its
idea to, **[M3U8-Downloader](https://github.com/HeiSir2014/M3U8-Downloader)**
by [HeiSir2014](https://github.com/HeiSir2014), with
[its contributors](https://github.com/HeiSir2014/M3U8-Downloader/graphs/contributors).
Thank you.

## License

MIT
