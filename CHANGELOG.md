# Changelog

What changed in each version of M3U8 Plus. The app shows the entry for its own
version in Settings → Software Update.

## 1.0.0 — 2026-12-16

The first release.

### Added

- **On-demand videos and live streams.** Segments are fetched in parallel and
  joined into one MP4 with the bundled FFmpeg, without re-encoding; live
  streams are recorded until you stop them or the stream ends.
- **Streams as they come.** AES-128 encryption, a quality picked from
  playlists that offer several (Settings → Default Quality), fMP4 / CMAF
  segments, byte-range playlists, and audio in a separate track.
- **Stop, start, retry.** A stopped download goes on from the segments it
  has, also after quitting. Edit a stopped download to give it a new link when
  the old one expired.
- **The download list.** Select downloads to start, stop, retry or delete them
  together; the details panel shows the selected one's segments, size,
  quality and the request it came from.
- **Right-click menu.** Start, stop, retry, edit or delete a download, open its
  folder or copy its link; for a finished one, play it in your default player
  or show it in Finder.
- **Batch downloads** from a list or a CSV file, local M3U8 files, and
  Merge Segments for TS files you already have.
- **Reliable downloads.** A stalled segment is retried (Segment Timeout,
  Retries per Segment), and a server that says "too many requests" slows the
  download down instead of failing it.
- **Software Update.** Checks this app's releases on GitHub, at launch and
  once a day; updates can download and install by themselves, and beta
  versions are optional.
- **Light and dark themes**, in English, 繁體中文, 简体中文, 日本語 and
  Deutsch.
- **Private.** No analytics, no telemetry; besides your streams, the app only
  contacts GitHub to check for updates, which you can turn off.
