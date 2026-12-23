# D-Modem-WinGUI v2.1.1 — release notes (English)

Released 2026-12-23 19:33 Asia/Shanghai. Deployed to the 60008 update server at 19:34 CST.

## Downloads and checksums

| Artifact | Size | SHA-256 |
|---|---:|---|
| [D-Modem-Setup.exe](https://sip.newageos.top:60008/download/D-Modem-Setup.exe) | 101,905,920 B | `b51464c6e38483a3ad24f4e9f0e0f6bbd7a2aaed241567b0aea24f26373fd087` |
| [dmodem.json](https://sip.newageos.top:60008/download/dmodem.json) | 1,626 B | `02ead58d2700fa2c7edebf04ebf0b8ef783a5a6a353c642aba773dc2e7659943` |
| 60008 soft.html | 8,890 B | `fb8eed04424ba7ffbc893fa4728654308bdf1760f743df8effb6d47d0bb7f6b0` |
| embedded payload/dmodemd.exe (stripped) | 4,184,576 B | `e42e255d8cac7808c198d9903b470332c4b71c2381152470fda6f8f5a7b57427` |

Build metadata: builtAt 2026-12-23T11:30:45.736Z; engine Node Legacy 24.24.0; Koffi 3.5.1; com2com 3.0.0.0; FileVersion 2.1.1.

## What changed

- **Node Legacy v24.24.0 built-in engine** (single-file SEA, x64) with Koffi, dmodemd and com2com still embedded.
- **Renamed to D-Modem-WinGUI; English UI.** Top-right `English / 中文` button; language is saved to `%LOCALAPPDATA%\D-Modem\ui-lang.txt` and applied after reopening the window; `DMODEM_LANG=en|zh` overrides it for the current process. New `使用说明-English.txt`.
- **JavaScript launch mode** row: built-in Node Legacy and detected external Node.js / Bun are display-only; a rescan never switches the running process.
- **Supported systems: 64-bit Windows 8 / 8.1 / 10 / 11. Windows 7 and Windows XP are not supported** and are rejected by the installer. Windows 7 support is postponed to a later release (its probes rely on PowerShell 3+ cmdlets from Windows 8).
- **Fixes from the tenth-round deep static review**: live-status throttle (content comparison with a 500 ms window; every actual write still gets a fresh `ts`); English translation boundary spaces; control-label ID range; com2com readiness colour; network-probe error display; locale fallback to English; update metadata 512 KB byte limit; preserve `configured=false`; SystemRoot paths; lowercase COM input; and more.

## Verification

- `npm run typecheck`: pass.
- `npm test`: 48 / 48 pass (30 core + 7 i18n + 2 engine + 9 update), including the new Windows 8+ boundary unit test.
- `npm run build`: D-Modem-Setup.exe 101,905,920 bytes, SHA-256 above, builtAt above.
- `--install-cli`: exit 0; installed D-Modem.exe and dmodemd.exe hashes match; both manuals present (11,599 B Chinese / 6,951 B English).
- zh and en control panels: titles `D-Modem 控制面板 v2.1.1` / `D-Modem Control Panel v2.1.1`, responding; JavaScript launch mode row visible.
- Post-deployment: new v2.1.1 sees latest 2.1.1 (updateAvailable false); old v2.1.0 EXE sees latest 2.1.1 (updateAvailable true), 6 changelog entries.
- Public: JSON / soft.html / full EXE download all match the hashes and sizes above; host files match; nginx active, no reload.

## Not done / not verified

- No real-machine test on Windows 8 / 8.1 (boundary logic only); release verification ran on Windows 11 x64.
- The final build was not walked through the English wizard page-by-page (done on an earlier build in round 9); both panels and install-cli were verified on the final build.
- The 8 low-risk items from round 10 §5 remain unfixed.
- Update checks only notify and open the download page; the installer has no Authenticode code signature.
- Real carrier IVR, real fax send/receive and non-admin com2com elevation paths were not re-verified.

## Licence

- D-Modem-WinGUI TypeScript code and the bundled D-Modem main program: **AGPL-3.0-only** (`LICENSE`).
- Node Legacy: BSD-3-Clause; Node.js runtime: MIT plus bundled third-party notices; Koffi: MIT; com0com: GPL-2.0-or-later (separate, unmodified).
- See `THIRD-PARTY-NOTICES.md` and `licenses/` for the full texts.
