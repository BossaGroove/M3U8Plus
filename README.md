# M3U8 Plus

M3U8 Plus is an HLS (M3U8) downloader for macOS. It saves on-demand videos and
live streams as MP4, without re-encoding.

- **Supported streams:** AES-128 encryption, master playlists with multiple
  qualities, fMP4/CMAF segments, byte-range playlists, separate audio tracks
- **Resumable downloads:** stopped and failed downloads resume from the
  downloaded segments; expired links can be replaced
- **Privacy:** no analytics or telemetry; the only network access besides your
  streams is the update check (optional)

![The download list: finished, stopped, downloading and live downloads, with the selected one's details below](docs/images/downloads.png)

<table>
  <tr>
    <td width="50%">
      <img src="docs/images/new-download.png" alt="New Download dialog"><br>
      <sub><b>New Download</b> — ⌘V on the Downloads tab pastes the copied link</sub>
    </td>
    <td width="50%">
      <img src="docs/images/batch.png" alt="Batch Download tab"><br>
      <sub><b>Batch downloads</b> — from a list or a CSV file</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/images/settings.png" alt="Settings"><br>
      <sub><b>Settings</b> — quality, queue, connections, timeouts, proxy</sub>
    </td>
    <td width="50%">
      <img src="docs/images/dark.png" alt="The download list in the dark theme, a finished download selected"><br>
      <sub><b>Dark theme</b> — English, 繁體中文, 简体中文, 日本語, Deutsch</sub>
    </td>
  </tr>
</table>

## Install

### macOS

Download `M3U8-Plus-mac_universal-<version>.dmg` from
[Releases](https://github.com/BossaGroove/M3U8Plus/releases/latest), open it,
and drag **M3U8 Plus** to Applications.

- macOS 13 Ventura or later
- Universal binary: Apple Silicon and Intel
- Developer ID-signed and notarized
- Automatic updates: Settings → Software Update
- FFmpeg included

### Windows

`M3U8-Plus-win_x64-<version>.exe` (installer) and `.zip` are published with
each release, untested and unsigned. Automatic updates require the installer.

## Features

### Downloading

- **On-demand videos:** segments download in parallel (Connections per
  Download, default 10) and are merged into MP4 without re-encoding.
- **Live streams:** recorded to MP4 until stopped or until the stream ends.
- **Download queue:** up to Simultaneous Downloads run at once (default 1); the
  rest wait in order. Start All and Stop All act on every download; Force
  Start (right-click) starts one now without raising the limit.
- **Quality selection:** Settings → Default Quality: Always highest, 2160p,
  1080p, 720p or 480p. If the selected quality isn't offered, the next higher
  one is used, or the best available when none is higher.
- **Stream formats:** MPEG-TS and fMP4/CMAF segments, byte-range playlists,
  separate audio playlists (the default track is merged in).
- **Encryption:** AES-128 with keys from the playlist (including key rotation)
  or a custom key and IV. DRM (FairPlay, Widevine, PlayReady) and SAMPLE-AES
  are not supported.
- **Requests:** Chrome user agent, per-download cookies, custom headers (Origin
  and Referer default to the stream's site), HTTP proxy. HTTPS certificates are
  verified unless Settings → Allow Invalid Certificates is on.
- **Error handling:** a stalled segment is abandoned after Segment Timeout
  (default 30 s) and retried up to Retries per Segment times (default 10).
  Incomplete segments are never used. On HTTP 429 (Too Many Requests), the
  download waits as long as the server requests and reduces its connections.

### Managing downloads

- **Stop, start, retry:** downloads resume from the downloaded segments, also
  after the app restarts. Downloads interrupted by quitting are restored as
  stopped; queued downloads stay queued.
- **Edit:** replaces a stopped download's link, for example after it expired.
  Downloaded segments are kept; a link to a different video is rejected.
- **Download list:** progress, status, speed and time remaining per download;
  multiple selection for Start, Stop, Retry and Delete; a details panel with
  the segment map, size, quality, encryption and request headers.
- **Context menu:** Start, Stop, Retry, Edit, Open Download Folder, Copy Link
  and Delete; Play (default player) and Show in Finder for finished downloads.
- **Batch downloads:** a list or a CSV file with optional file names. All lines
  are validated before any download is added.
- **Local playlists:** M3U8 files on disk, with an optional URL prefix for
  remote segments.
- **Merge Segments:** merges existing TS files into MP4 (fast, or a re-encoding
  repair merge).
- **Start Downloads Immediately:** on by default. When off, new downloads are
  added as Not started.

### App

- **Software Update:** checks at launch, daily, and on demand (M3U8 Plus →
  Check for Updates…), with release notes. Optional: download in the
  background and install on quit; beta versions.
- **Appearance and languages:** light and dark themes; English, 繁體中文,
  简体中文, 日本語 and Deutsch (system language or set in Settings). Noto Sans
  is bundled for all languages.

## Usage

### Finding a stream's M3U8 link

1. Open the video page in Chrome and open DevTools (⌥⌘I; F12 on Windows).
2. In the **Network** tab, filter by `m3u8` and reload the page.
3. Right-click the playlist request and choose **Copy → Copy URL**.
4. In M3U8 Plus, press **⌘V** on the Downloads tab. New Download opens with the
   link filled in.

If the site requires cookies or other headers, copy them from the request's
**Headers** tab into the Headers field, one `Name: value` per line.

### Batch downloads

Enter one download per line on the **Batch Download** tab: the link, optionally
followed by a comma and a file name. The format is CSV (RFC 4180): quote fields
that contain commas or quotes, and double any quotes inside them.

```csv
https://example.com/videos/1/index.m3u8,First video
https://example.com/videos/2/index.m3u8,"Part 2, the ""finale"""
https://example.com/videos/3/index.m3u8
```

**Import CSV…** adds the rows of a CSV file with a header row: `url`
(required) and `filename` (optional), separated by commas or semicolons.
**Download All** validates every line (links, file names, names already in
use) and adds nothing until all lines are valid.

### Keyboard shortcuts

| Shortcut | Context | Action |
| :-- | :-- | :-- |
| ⌘N | Any tab (File menu) | New Download |
| ⌘V | Downloads tab | New Download with the copied link |
| Return | New Download (Source, File Name) | OK |
| Esc | New Download | Close |
| Click / ⌘-click / ⇧-click | Download list | Select / toggle / select range |
| Double-click | Download list | Start or stop (pause) the download; a finished one: show its video in Finder |
| Return | Download list | Start or stop (pause) the selected downloads |
| ⌘A / Esc | Download list | Select all / deselect all |
| ↑ ↓ / ⇧↑ ⇧↓ | Download list | Move / extend the selection |
| ⌘C | Download list | Copy the selected downloads' links |
| ⌘E | Download list | Edit the selected download (stopped or failed) |
| ⌘⌫ | Download list | Delete the selected downloads |
| Right-click | Download list | Context menu (applies to the whole selection) |

## Limitations

- HLS only: DASH (`.mpd`) and direct video links are not supported.
- AES-128 only: DRM-protected (FairPlay, Widevine, PlayReady) and SAMPLE-AES
  streams are rejected.
- One audio track: for streams with several, the default track is downloaded.
  Live streams with a separate audio playlist are recorded without audio, and
  so is a quality picked from a local master playlist.
- Subtitles are not downloaded.
- Windows builds are untested; there is no Linux build.

## Privacy

- No analytics, telemetry or crash reporting.
- Network access: the stream URLs you add, and this repository's GitHub
  Releases for Software Update. Both use the proxy set in Settings.
- Update checks send no personal or download data. To turn them off, use
  Settings → Software Update → Check for Updates Automatically.
- Logs (Settings → Open Log Folder) contain no cookies, header values, keys or
  URL query tokens.

## Building from source

Requirements: Node.js 22.12 or later, Yarn 1 (`npm install -g yarn`), Xcode 26
or later (packaging compiles the app icon with Xcode's `actool`).

```bash
git clone https://github.com/BossaGroove/M3U8Plus.git
cd M3U8Plus
yarn            # dependencies and FFmpeg (SHA-256 verified)
yarn dev        # development build with UI hot reload
yarn typecheck  # TypeScript (main, preload, shared) and vue-tsc (UI)
yarn pack-mac   # universal DMG in dist/ (Apple Silicon and Intel)
```

- `yarn` downloads the FFmpeg builds published by
  [ffmpeg-static](https://github.com/eugeneware/ffmpeg-static) into
  `vendor/ffmpeg/` and verifies their SHA-256; `yarn fetch-ffmpeg` downloads
  them again.
- Electron is downloaded on the first `yarn dev`.
- `yarn pack-win` builds the Windows installer (unmaintained, untested).
- Releases are built by GitHub Actions when a `v<version>` tag is pushed
  (`.github/workflows/release.yml`).

### Project structure

| Path | Contents |
| :-- | :-- |
| `src/main/` | Main process: windows, downloads, decryption, FFmpeg merging, playback, updates |
| `src/preload/` | Preload script: exposes `window.api` to the sandboxed UI |
| `src/renderer/` | UI: Vue 3 and Element Plus (`index.html` main window, `player.html` player) |
| `src/shared/` | Types and the IPC contract shared by the main process and the UI |
| `src/locale/` | Translations: `en.json` (base language), `zh-HK`, `zh-CN`, `ja`, `de` |
| `resource/icon/` | App icon: `AppIcon.icon` (Icon Composer source) and the files generated by `yarn icons` |
| `scripts/` | FFmpeg download, icon build, locale check, release build |

### Translations

All user-facing text is in `src/locale/`. Edit `en.json` first, then the same
keys in the other locales; `yarn typecheck` reports missing keys and mismatched
`{placeholders}`. Messages use vue-i18n syntax: `|` and `@` cannot appear as
plain text.

## Third-party licenses

- **FFmpeg:** a separate program, licensed under the GPL. Its license and build
  notes are included in the app (`Contents/Resources/ffmpeg.LICENSE`,
  `ffmpeg.README`).
- **Noto Sans** (Latin, JP, SC, HK; via [Fontsource](https://fontsource.org)):
  SIL Open Font License 1.1. The license texts are included in the app
  (`Contents/Resources/licenses/`).

## Credits

M3U8 Plus started as a fork of
**[M3U8-Downloader](https://github.com/HeiSir2014/M3U8-Downloader)** by
[HeiSir2014](https://github.com/HeiSir2014) and
[contributors](https://github.com/HeiSir2014/M3U8-Downloader/graphs/contributors).
It has since been rewritten (TypeScript, Electron, Vue 3) and contains
practically none of the original code. Thank you.

## License

MIT
