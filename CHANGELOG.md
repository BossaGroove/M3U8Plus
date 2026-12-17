# Changelog

All notable changes to M3U8 Plus are recorded here. Each release's entry is shown in the app (Settings → Software Update) and on its GitHub release.

Version headings are `## <version> — <date>`; the release workflow reads the version from the heading, so it must match the tag. Keep each entry on one line: GitHub shows line breaks in release notes as they are.

## 1.2.0 — 2026-12-17

**Updating from 1.0.0:** after Install and Restart the window closes but the app keeps running; quit it (⌘Q) to finish the update, then open it again. Later updates restart by themselves.

### Added

- **Start All and Stop All:** in the Downloads toolbar; Start All starts every stopped or not started download in list order, within Simultaneous Downloads, and Stop All stops every download, asking first when it would end a live recording.
- **Force Start:** in a download's right-click menu, starts it now even when Simultaneous Downloads are all in use; the limit stays, so the queue starts the next download only once fewer than the limit run.

### Changed

- **Selected downloads:** their Start, Stop, Retry and Delete buttons sit in the list's header while rows are selected, so the toolbar no longer changes.

## 1.1.1 — 2026-12-16

**Updating from 1.0.0:** after Install and Restart the window closes but the app keeps running; quit it (⌘Q) to finish the update, then open it again. Later updates restart by themselves.

### Changed

- **Update prompt:** the title is just the app's name and the new version; the line with the installed version is gone.

### Fixed

- **Messages:** a click closes them (the pointer resting on one kept it open); "is the newest version" goes after 2 seconds.

## 1.1.0 — 2026-12-16

**Updating from 1.0.0:** after Install and Restart the window closes but the app keeps running; quit it (⌘Q) to finish the update, then open it again. Later updates restart by themselves.

### Added

- **Keyboard shortcuts:** File → New Download… (⌘N); in the download list, double-click or Return starts or stops a download, ⌘C copies links, ⌘E edits, ⌘⌫ deletes and ⇧↑ / ⇧↓ extend the selection; the context menu shows its shortcuts.
- **Finished downloads:** double-click or the details panel's Show in Finder selects the video in Finder; the panel shows the video's full path and says when it has been moved or deleted.

### Changed

- **Default file names** are the date and time ("2026-12-16 143005") instead of a Unix timestamp.
- **Merge Segments** saves `<name>.mp4` in the save folder, like downloads, checks the name first, and stops cleanly when a file can't be read.
- **Asks first** before Install and Restart stops running downloads, and before deleting a running live recording.
- **New Download** stays open with the error when the server refuses the link.
- **Edit** keeps the quality a download started with; for another quality, delete the download and add the link again.
- **Clear Finished Tasks** also removes live recordings that saved nothing.
- **Wording:** one name for each thing across the app and all languages; shorter German labels; the quality list shows resolution and Mbps; the player is titled with the file name.
- **The text context menu** no longer offers Search with Google, which sent the selected text to google.com.

### Fixed

- **Install and Restart** restarts the app on macOS.
- **Live recordings:** playlist reloads follow the HLS timing (a stalled playlist was fetched several times a second), Stop is immediate, segments stay in order, a playlist that fails for a while is ridden out, and a recording ends at the stream's end, when FFmpeg stops, or where the stream changes format.
- **fMP4 streams that change format partway** are refused with a clear message instead of producing a broken video.
- **Expired links:** Resume follows the original link again, and Copy Link copies it.
- **Encryption and URLs:** a custom key without an IV uses the playlist's IV; protocol-relative URIs work; byte ranges in local files read only the range.
- **Save folder:** a finished video stays next to its download if the save folder changes meanwhile and never replaces an existing file; a download that can't write its folder fails instead of staying Queued.
- **Stop or Delete right after Retry** no longer lets the download start anyway.
- **Settings:** an HTTP proxy given as host:port works, and a bad proxy can no longer stop the app from starting; hand-edited settings are read with checks; the system language picks Traditional or Simplified Chinese by script, Cantonese included.
- **Import CSV** reads Excel's `sep=` line, one-column files, extra cells and empty rows; batches over 10,000 lines say so.
- **Software Update:** Skip This Version holds with automatic install; Check Now shows its download; daily checks follow the clock.
- **Display:** readable bulk buttons and focus outlines in the dark theme; the details panel never grows taller than the window.
- **Security:** stricter checks on requests from the window; the player opens only videos the app made.

## 1.0.0 — 2026-12-16

Initial release.

### Added

- **Downloads:** on-demand and live HLS streams, merged into MP4 with the bundled FFmpeg (no re-encoding).
- **Stream support:** AES-128 encryption, quality selection for master playlists (Settings → Default Quality), fMP4/CMAF segments, byte-range playlists, separate audio tracks.
- **Resumable downloads:** stop, start and retry, also after the app restarts; edit a stopped download to replace an expired link.
- **Download list:** multiple selection for Start, Stop, Retry and Delete; a details panel with segments, size, quality and request.
- **Context menu:** start, stop, retry, edit, delete, open folder, copy link; play or show in Finder when finished.
- **Batch downloads:** from a list or a CSV file; local M3U8 files; Merge Segments for existing TS files.
- **Error handling:** per-segment timeout and retries; HTTP 429 responses slow the download down instead of failing it.
- **Software Update:** checks this repository's GitHub Releases at launch and daily; optional automatic install and beta versions.
- **Appearance:** light and dark themes; English, 繁體中文, 简体中文, 日本語 and Deutsch.
- **Privacy:** no analytics or telemetry; the update check is the only network access besides your streams and can be turned off.
