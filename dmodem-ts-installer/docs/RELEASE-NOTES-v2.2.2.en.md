# D-Modem-WinGUI v2.2.2 Release Notes (2026-12-29)

D-Modem-WinGUI is a Windows installer and control panel for the open-source V.92 software modem
D-Modem. This release fixes the startup freeze and stuck "Checking for updates..." button introduced
in v2.2.1, together with resource-leak and code-quality hardening.

## Downloads

- D-Modem-Setup-x64.exe — 102,085,632 bytes (Vista SP2+ x64, bundled Node Legacy v24.24.0)
- SHA-256: e6c26cc385cebb0ed6baba0dbb8dbbb64cbb5b905af82297e0953d0be1dab17b
- D-Modem-Setup-x86.exe — 101,997,056 bytes (XP SP2+ x86, bundled Node Legacy v24.24.0)
- SHA-256: 00de4f68ca1500ee7d5843be43344b307721a7ba650cc6057db763735108784f
- D-Modem-Setup-NoNode-x64.exe — 7,794,176 bytes (Vista SP2+ x64, requires Node.js 20.12+)
- SHA-256: b6c9e6d8c6d01fa1775811dbeab111bdcca1cd016bcbd58900c3120ddba60a0d

Built at (UTC): x64 2026-12-29T01:35:16.058Z, x86 2026-12-29T01:35:24.269Z, NoNode
2026-12-29T01:35:27.189Z. V8 code cache in the x64/x86 SEA means rebuilds from identical source may
produce different SHA-256; use the hashes above.

## What is new

1. **WinGUI startup freeze fix**: v2.2.1 used `PeekMessageW` + `WaitMessage`, which does not synthesize
   `WM_TIMER` / `WM_PAINT` on an idle queue; the 250 ms update-check poll timer and repaints stopped,
   leaving the button stuck on "Checking for updates...". The loop uses blocking `GetMessageW` again
   with direct JS dispatch and capture-based drag (no `DispatchMessageW` Koffi reentrancy); the
   `WM_APP+1` self-post spin during nested modal dialogs is also removed.
2. **Resource and quality fixes**: paired `WSACleanup` with `WSAStartup` in speaker monitoring,
   cleanup of the update-check child process and temp result file on window destroy, full PATH
   `node.exe` candidate enumeration in the NoNode launcher, XP administrator wording, duplicate text
   and unused Win32 bindings.
3. All v2.2.1 / v2.2.0 features are retained (SIP 401/407 multi-algorithm authentication, XP SP2+ x86,
   Vista SP2+ x64, NoNode x64 variant, automatic language, com0com reuse, early-media DTMF, three
   network-path switches, T.38 fax and update check).

## Verification and notes

- `npm ci` -> `npm run typecheck` (0 errors) -> `npm test` (56/56) -> `npm run build` (all three targets).
- Dynamic smoke: installer update button recovers on success and 20 s timeout paths and navigation
  works; control panel is responsive and shows v2.2.2; x64/NoNode `--check-update` reports
  `current=2.2.2`; x64 `--install-cli` writes v2.2.2 guides; x86 WOW64 gate rejects as expected.
- No installation or SIP/RTP calls were run on real Windows XP / Vista / 7 machines; no live PBX or
  customer extensions were dialled. No commercial Authenticode signing; SmartScreen may warn about an
  unknown publisher. Please verify the SHA-256.
