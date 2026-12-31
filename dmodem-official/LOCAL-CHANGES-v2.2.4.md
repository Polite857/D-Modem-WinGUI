# dmodem-official local changes — D-Modem-WinGUI v2.2.4

Baseline: the v2.2.3 snapshot of `dmodem-official` (upstream `28debd2afd5eac734197754d182cc25387a81c49` + v2.1.1/v2.2.0/v2.2.1 local changes).
The v2.2.4 delta is **2 modified files**, both Windows-client-only locals that were put in the 20 ms sampling path:

| File | What |
|---|---|
| `frontend/dmodemd/sip_modem.cpp` | `write_live_status()` no longer does file I/O from `report()` (the 20 ms serve loop). The loop only copies the snapshot body (no timestamp) into a shared string; a detached background thread (`live_status_writer`) does the `fopen/fwrite/fclose`, immediately on a change and otherwise every 500 ms. Root cause: on Windows the synchronous status-file rewrite could stall the sampling loop; the far end's jitter buffer then ran dry, and V.91 took the silence for a lost signal (`dsp/v91.cpp`: `same >= MS(6)` → `retrain: no signal` → `retrain timeout` → `NO CARRIER`). |
| `frontend/dmodemd/sip.cpp` | the speaker-monitor UDP socket (`$DMODEM_MONITOR_PORT`) is set non-blocking (`dmd::set_nonblocking`) so its per-frame `sendto` can never wait on a full socket buffer in the audio thread. |

`LOCAL-CHANGES-v2.2.4.patch` is the exact unified diff against the v2.2.3 snapshot. No DSP state machine or timeout was changed.

## Rebuilt payloads (Windows, w64devkit, `-O2`)

- x64: `payload/dmodemd.exe` 4,281,856 B, SHA-256 `f44b70e519fc1485a36a52340652f59e1bdcb97cc1e0a12000f415eeb2c60019`
- x86: `payload/dmodemd-x86.exe` 3,944,448 B, SHA-256 `81c1038bec32d769265ab1c69912743f80d089ba20a660c1927400a55f460bb2`

Built from `E:\DSH\build-win` (x64) and `E:\DSH\build-win-x86` (x86) via `cmake --build --target dmodemd`, then stripped (`strip -s` / `i686-w64-mingw32-strip -s`). The build timestamp in the PE headers changed, so the hashes differ from v2.2.3 (as expected).
