# Changelog

## 2.1.1 — 2026-12-23

- Renamed to D-Modem-WinGUI; English UI + language button + `使用说明-English.txt`.
- Built-in JavaScript engine is now Node Legacy v24.24.0 (x64 single-file SEA, still embeds Koffi/dmodemd/com2com).
- Control panel shows the JavaScript launch mode and can read-only detect external Node.js / Bun.
- Supported systems: Windows 8 / 8.1 / 10 / 11 x64. Windows 7 and Windows XP are not supported (Win7 postponed).
- Restored the 500 ms live-status write throttle in dmodemd.
- Fixed English punctuation/boundary spaces, long-English truncation, control ID collisions, com2com readiness colour, network probe error display, locale fallback, update metadata byte limit, configured=false handling, SystemRoot paths, lowercase COM input and other review findings.
- Added a Windows 8+ release-gate unit test (48 tests total).

## 2.1.0 — 2026-12-23

- Update installs reuse a healthy com0com install instead of reinstalling the driver.
- sendonly early media still sends DTMF digits as RFC 4733 events (no local audio).
- Speaker monitor right channel now includes local DTMF cues.

## 2.0.4 — 2026-12-22

- Hyphen pause for DTMF after early media (183); default-on speaker monitoring.

## 2.0.3 — 2026-12-22

- Comma pauses for DTMF extensions after answer; stability fixes.

## 2.0.2 — 2026-12-21

- Version display and automatic update check; network path switches; automatic system modem binding; live connection speed; T.38 fax.
