# D-Modem-WinGUI v2.2.4 Release Notes (2026-12-31)

D-Modem-WinGUI is a Windows installer and control panel for the open-source V.92 software modem D-Modem. This release fixes the Windows client V.91 failure: about 5.7 s after a successful connect the call started retraining, then after 10 s `retrain timeout` → `NO CARRIER`.

## Downloads

- D-Modem-Setup-x64.exe — 102,094,848 bytes (Vista SP2+ x64, bundled Node Legacy v24.24.0)
- SHA-256: 85b8f1c65e56c7f911c69efc4295c7cf38bff4b59abaa2a80a4efd1be892f201
- D-Modem-Setup-x86.exe — 102,006,784 bytes (XP SP2+ x86, bundled Node Legacy v24.24.0)
- SHA-256: ef6c247ed2acaa9b5177efeb6bd530851d6c97db04e4e6baaad1a59d38918f52
- D-Modem-Setup-NoNode-x64.exe — 7,803,904 bytes (Vista SP2+ x64, requires Node.js 20.12+)
- SHA-256: ea5255ce750ebff5771a224007c719164c72c38d66b11ff2f83e18d8be7defed

Built at (UTC): x64 2026-12-31T12:25:53.395Z, x86 2026-12-31T12:26:03.494Z, NoNode 2026-12-31T12:26:06.873Z. V8 code cache in the x64/x86 SEA means rebuilds from identical source may produce a different SHA-256; use the hashes above.

## What is new

1. **Root cause**: Windows-client-only local changes put two blocking operations into the 20 ms sampling loop — the live status file (`DMODEM_STATUS_FILE`) was rewritten with a synchronous fopen/fwrite/fclose every 500 ms, and the speaker monitor did a blocking UDP `sendto` for every frame. When that file I/O or the monitor receive buffer stalls, the sampling thread misses its own 20 ms clock (`LATE_NS` resync), the RTP timestamps fall behind real time, the peer's 200 ms jitter buffer (`SIP_JITTER=200`) runs dry and plays silence, V.91 sees `same >= MS(6)` → `retrain: no signal`, the retrain INFO is not decoded in that silence → 10 s `retrain timeout` → `NO CARRIER` (at about +5.74 s). The server's upstream build has neither local change, which is why the two server-side instances always worked.
2. **Fixed**: the live status file is written by a thread of its own (the sampling loop only hands over the snapshot without timestamp); the monitor UDP socket is non-blocking so `sendto` can never hold up the audio thread.
3. **Rebuilt dmodemd**: x64 4,281,856 B / `f44b70e519fc1485a36a52340652f59e1bdcb97cc1e0a12000f415eeb2c60019`; x86 3,944,448 B / `81c1038bec32d769265ab1c69912743f80d089ba20a660c1927400a55f460bb2`.
4. All v2.2.3 / v2.2.2 / v2.2.1 / v2.2.0 features are retained.

## Verification and notes

- `npm ci` → `npm run typecheck` (0 errors) → `npm test` (56/56) → `npm run build` (all three targets).
- No live dial-up retry was made. The root cause is based on the fault report's server log (`dsp: v91: retrain: no signal` → `retrain timeout` → `NO CARRIER` at +5.74 s after CONNECT), the client log (`the remote retrains` at the same moment) and the source locations (`frontend/dmodemd/sip_modem.cpp` `write_live_status`, `frontend/dmodemd/sip.cpp` `monitor_send`).
- No installation or SIP/RTP calls were run on real Windows XP / Vista / 7 machines; no commercial Authenticode signing; SmartScreen may warn about an unknown publisher. Please verify the SHA-256.
