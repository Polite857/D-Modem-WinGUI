# D-Modem-WinGUI v2.2.3 Release Notes (2026-12-30)

D-Modem-WinGUI is a Windows installer and control panel for the open-source V.92 software modem D-Modem. This release fixes the "installer buttons do not respond" defect introduced in v2.2.1 and still present in v2.2.2, plus a round of code-quality hardening.

## Downloads

- D-Modem-Setup-x64.exe — 102,091,264 bytes (Vista SP2+ x64, bundled Node Legacy v24.24.0)
- SHA-256: 582e1bd0cb9bc348cac619583f3b1f266a5dc197146da7c2f39c69bc80cc3fcf
- D-Modem-Setup-x86.exe — 102,002,688 bytes (XP SP2+ x86, bundled Node Legacy v24.24.0)
- SHA-256: 54cfbb8f052a1d0d3c041397aad6da47a7b1c0bc6ff8166ba4d07b7cbd07ec13
- D-Modem-Setup-NoNode-x64.exe — 7,799,808 bytes (Vista SP2+ x64, requires Node.js 20.12+)
- SHA-256: 2dd11ac55f1876083f4eb69391165138058837873df98db1bd2c46eacaed5ce7

Built at (UTC): x64 2026-12-30T05:52:57.792Z, x86 2026-12-30T05:53:06.600Z, NoNode 2026-12-30T05:53:09.362Z. V8 code cache in the x64/x86 SEA means rebuilds from identical source may produce a different SHA-256; use the hashes above.

## What is new

1. **Real root cause of the unclickable buttons fixed**: to avoid Koffi callback reentrancy, v2.2.1 replaced `DispatchMessageW` with a direct call to this window's `windowProc` for every message. That procedure only knows the main window, so queued messages for child controls (buttons, edits, combo boxes) reached `DefWindowProcW` instead of the control's own window procedure, and a real mouse click never produced `BN_CLICKED` (no page change, no button action). The v2.2.2 smoke test sent `BM_CLICK` directly to a control with `SendMessage`, bypassing the message loop, so it passed falsely. Main-window messages are still dispatched directly (capture-based drag, no reentrancy); messages for any other hwnd go back to `DispatchMessageW` so the system control window procedures handle them.
2. **Verified with real interaction**: system mouse input clicking "Start install >", "Back" and "Check for updates" works (page changes, button enters "Checking..." and recovers on success/failure); keyboard input and Tab focus work again.
3. **Other fixes**: delete the tutorial temp BMP right after `LoadImageW`; decode only the bytes actually read by `readSync` in the log tail; language signal `0` is no longer treated as English; the summary says Direct when the system-proxy switch is off; dev-mode `--modem-worker` self-launch arguments; verify the koffi runtime cache by content hash; do not treat a just-created empty worker lock as stale.
4. All v2.2.2 / v2.2.1 / v2.2.0 features are retained (blocking `GetMessageW` timer/repaint fix, SIP 401/407 multi-algorithm SHA-2 authentication, XP SP2+ x86, Vista SP2+ x64, NoNode x64 variant, automatic language, com0com reuse, early-media DTMF, three network-path switches, T.38 fax and update check).

## Verification and notes

- `npm ci` -> `npm run typecheck` (0 errors) -> `npm test` (56/56) -> `npm run build` (all three targets).
- Before/after with the same dev build: before the fix a real mouse click on "Next >" left the page title at "欢迎安装 D-Modem"; only `BM_CLICK` changed the page. After the fix a real mouse click changes the page.
- Dynamic smoke: installer update button recovers on success and the 20 s timeout path; control panel is responsive and shows v2.2.3; x64/NoNode `--check-update`, x64 `--install-cli` and the x86 WOW64 gate behave as expected.
- No installation or SIP/RTP calls were run on real Windows XP / Vista / 7 machines; no live PBX or customer extensions were dialled. No commercial Authenticode signing; SmartScreen may warn about an unknown publisher. Please verify the SHA-256.
