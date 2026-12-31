# Changelog

## 2.2.4 — 2026-12-31

- Fixed the Windows client V.91 failure: after a successful V.91 connect (62666/62666) the call started a retrain loop about 5.7 s later, ended in `retrain timeout` after 10 s and returned `NO CARRIER` (~22.9 s total). Root cause: the Windows client's own local changes had put blocking work into the 20 ms sampling loop — the `DMODEM_STATUS_FILE` live status rewrite (synchronous fopen/fwrite/fclose every 500 ms) and the speaker monitor's blocking UDP `sendto` for every frame. When that I/O or the monitor receive buffer stalls, the sampling thread misses its own 20 ms clock (`LATE_NS` resync), the RTP timestamps fall behind real time, the peer's 200 ms jitter buffer (`SIP_JITTER=200`) runs dry and plays silence, V.91 hits `same >= MS(6)` → `retrain: no signal`; the retrain INFO is not decoded within its 10 s window → `retrain timeout` → `NO CARRIER`. The server (upstream build without those local changes) and its two-instance loopback were always fine.
- Fix: the live status file is written by a background thread (the sampling loop only hands the snapshot over; no `std::chrono` throttle or file I/O in `report()`); the monitor UDP socket is set non-blocking so `sendto` can never hold up the audio thread. C++ source changed: `frontend/dmodemd/sip_modem.cpp`, `frontend/dmodemd/sip.cpp` (documented in `dmodem-official/LOCAL-CHANGES-v2.2.4.md/.patch`).
- Rebuilt both Windows `dmodemd` payloads: x64 4,281,856 B `f44b70e519fc1485a36a52340652f59e1bdcb97cc1e0a12000f415eeb2c60019`; x86 3,944,448 B `81c1038bec32d769265ab1c69912743f80d089ba20a660c1927400a55f460bb2`. Synced `scripts/build.mjs`, `src/core.ts`, version 2.2.4 in package.json / package-lock.json / src/version.ts / launcher / guides / tests, and `dist/dmodem.json`.
- `npm ci` → `npm run typecheck` → `npm test` (56/56) → `npm run build` (all three targets) passed. Authoritative hashes are in `docs/v2.2.4/01-握手失败根因与修复报告.md`.
## 2.2.3 — 2026-12-30

- Fixed the real root cause of the "installer buttons do not respond" bug that v2.2.1 introduced and v2.2.2 still had: since v2.2.1 every message was passed to this window's own `windowProc` instead of `DispatchMessageW`, so queued messages for child controls (buttons, edits, combo boxes) reached `DefWindowProcW` rather than the control's window procedure and a real mouse click never produced `BN_CLICKED`. `BM_CLICK` sent directly to a control with `SendMessage` (what the v2.2.2 smoke test did) bypassed the message loop and passed falsely. Main-window messages are still dispatched directly (capture-based drag, no Koffi reentrancy); messages for any other hwnd go back to `DispatchMessageW`. Verified with real system mouse input: "Start install >", "Back" and "Check for updates" switch pages and the update button enters and leaves "Checking..."; keyboard typing and Tab focus work again.
- Other fixes: the tutorial validates/deletes its temporary BMP right after `LoadImageW`; the log tail decodes only the bytes actually read by `readSync`; the language signal `0` is no longer treated as English; the config summary says Direct while the system-proxy switch is off; dev-mode `--modem-worker` uses `appSelfLaunchArgs`; the koffi runtime cache is verified by content hash; the worker lock no longer deletes a just-created empty lock (and re-reads its own lock after writing the pid).
- Version synchronized to 2.2.3 across package.json / package-lock.json (including the stale `packages[""].version`) / src/version.ts / launcher header / generated guides / tests / release notes / dist metadata. `npm ci` → `npm run typecheck` → `npm test` (56/56) → `npm run build` (all three targets) passed; authoritative hashes are recorded in `docs/v2.2.3/01-UI漏洞修复与深度审查报告.md`.

## 2.2.2 — 2026-12-29

- Fixed the v2.2.1 startup freeze regression: `PeekMessageW` + `WaitMessage` did not synthesize `WM_TIMER` / `WM_PAINT` on an idle queue, so the 250 ms update-check poll timer and window repaints stopped and the button stayed on "Checking for updates..." forever. Restored blocking `GetMessageW` while keeping direct JS dispatch and capture-based move/size (no `DispatchMessageW` Koffi reentrancy); also removed the `WM_APP+1` self-post spin during nested modal dialogs. Both fixes were verified by isolated Win32 timer experiments and installer/panel smoke tests (success, timeout, navigation).
- Resource and lifecycle fixes: paired `WSACleanup` with `WSAStartup` in speaker monitoring, disposed the update-check child process and temporary result file on window destroy, constructed dev-mode self-launch arguments correctly, and enumerated every `node.exe` on `PATH` in the NoNode launcher instead of only the first one.
- Version synchronized to 2.2.2 across source, generated user guides, tests, documentation and `dmodem.json`; removed duplicate/stale text and unused Win32 bindings; corrected XP administrator wording.
- `npm ci` → `npm run typecheck` → `npm test` (56/56) → `npm run build` (all three targets) passed; authoritative hashes are recorded in `docs/v2.2.2/02-代码审查与最终哈希报告.md`.

## 2.2.1 — 2026-12-28

- SIP 401/407 authentication fix: libre v4.12.0's sip/auth.c aborted the entire multi-challenge response with ENOSYS when any WWW-Authenticate offered an unsupported algorithm (e.g. SHA-512-256), so INVITE only received an ACK and was never retried with Authorization. Patched via cmake/libre-sip-auth-multi-challenge.patch: unsupported algorithms are skipped, the strongest supported algorithm (SHA-256, else MD5) is used per realm, and exactly one Authorization header is sent. REGISTER, INVITE and other requests, plus MD5 fallback, are verified against a local simulated 401 UAS.
- WinGUI drag hang/crash fix: replaced the GetMessageW + DispatchMessageW (Koffi callback) message loop with PeekMessageW + direct JS dispatch, replaced DefWindowProcW's nested modal move/size loop with capture-based SetWindowPos, and deferred nested modal dialogs to the outer JS loop. Measured drag reentrancy dropped from 4 nested Koffi callback levels / 79 nested WndProc calls to 0; 20 consecutive panel drags completed without hangs or UI errors.
- Rebuilt both x64 and x86 dmodemd.exe payloads (libre patch applied), synchronized expected SHA-256 constants in src/core.ts and scripts/build.mjs, and rebuilt all three installers (56/56 tests pass).
- Version synchronized to 2.2.1 across package.json, src/version.ts, generated user guides, release notes, and test assertions.

## 2.2.0 — 2026-12-25

- Three distributions, exact file names: `D-Modem-Setup-x64.exe` (Windows Vista SP2+ x64, bundled Node Legacy v24.24.0 x64 SEA); `D-Modem-Setup-x86.exe` (Windows XP SP2+ x86, bundled Node Legacy v24.24.0 x86 SEA); `D-Modem-Setup-NoNode-x64.exe` (Windows Vista SP2+ x64 native launcher, no bundled Node.js: requires an installed Node.js 20.12+).
- Windows XP SP2+ x86: com0com 3.0.0.0 i386 CyberCircuits-signed payload (7 files, one shared `com0com.cat`), XP-compatible `koffi.node` rebuilt from Koffi 3.5.1 source, 32-bit `dmodemd.exe` rebuilt with MinGW i686 (PE subsystem 5.01, no Vista+ imports). XP installs the driver with `setupc.exe install` + `update` (no pnputil / DriverStore) and temporarily sets `SuppressNewHWUI`.
- Windows Vista SP2+ x64: PowerShell 2.0-compatible probe scripts (Get-WmiObject / registry / hand-written JSON) on Vista and 7, pnputil `-i -a` syntax, registry driver-key lookup and a WMI device restart fallback. Windows 8+ x64 keeps the previous modern probes.
- Windows XP: missing PowerShell is no longer a hard failure for the installer: the desktop shortcut falls back to cscript.exe (VBScript), the installer warns and asks for Windows PowerShell 2.0 (KB968930) for com2com / network probing.
- Default UI language is English and follows the system language: DMODEM_LANG -> `%LOCALAPPDATA%\D-Modem\ui-lang.txt` -> Windows LCID / registry locale / Intl. Chinese locales (zh-CN / zh-TW / zh-HK / zh-SG / zh-MO ...) -> Simplified Chinese; every other non-empty language, and unknown -> English. Manual English / 中文 and DMODEM_LANG still take priority.
- New optional `downloads` array in dmodem.json (all three artifacts with size + SHA-256). Default download URL is now `D-Modem-Setup-x64.exe`; the old `D-Modem-Setup.exe` name is not a v2.2.0 release name.
- The x86 build refuses to run on 64-bit Windows (WOW64) and points to the x64 builds (a 32-bit kernel driver cannot be used there).
- Keeps all v2.1.1 features (manual language button, DMODEM_LANG, com0com reuse, early-media DTMF, network path switches, T.38 fax, update check).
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
