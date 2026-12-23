# dmodem-official local changes — D-Modem-WinGUI v2.1.1

Upstream baseline: https://github.com/D-Modem/D-Modem commit
`28debd2afd5eac734197754d182cc25387a81c49` (shallow clone, `main`).

This working tree has 12 modified files relative to that baseline. The changes are cumulative
for v2.0.2–v2.1.1 (network path / DTE / DTMF / live status / fax etc.); the v2.1.1 addition is
the `write_live_status()` throttle in `frontend/dmodemd/sip_modem.cpp`.
Net diff: **+916 / −39 lines (net +877)** across 12 files.

| File | Added | Removed |
|---|---:|---:|
| `core/at.cpp` | +33 | −3 |
| `core/dcore.h` | +5 | −0 |
| `frontend/dmodemd/CMakeLists.txt` | +4 | −0 |
| `frontend/dmodemd/options.cpp` | +3 | −2 |
| `frontend/dmodemd/portable.h` | +1 | −0 |
| `frontend/dmodemd/sip.cpp` | +473 | −22 |
| `frontend/dmodemd/sip.h` | +28 | −0 |
| `frontend/dmodemd/sip_dial.cpp` | +56 | −0 |
| `frontend/dmodemd/sip_modem.cpp` | +92 | −2 |
| `frontend/dmodemd/test/sip_dial_test.cpp` | +133 | −0 |
| `frontend/dmodemd/windows_dte.cpp` | +74 | −5 |
| `frontend/dmodemd/windows_dte.h` | +14 | −5 |

The exact diff is shipped as `../patches/dmodem-official-upstream-28debd2-to-v2.1.1.patch`
(also copied next to this file as `LOCAL-CHANGES-v2.1.1.patch`). It was validated by applying the
patch back to every upstream blob with jsdiff — all 12 files reproduced byte-for-byte.

Key areas touched (see the per-round reports in `../docs/` for full rationale and tests):

- `sip.cpp` / `sip.h` / `sip_dial.cpp`: early-media hyphen DTMF (incl. `a=sendonly` events),
  comma pauses, dial-string split, live status / call statistics, interface binding for the
  network path switches, monitor cues, and related call-state handling.
- `sip_modem.cpp`: live status file (`DMODEM_STATUS_FILE`); v2.1.1 throttles rewrites to
  content changes or at most once per 500 ms while still updating `ts` on each actual write.
- `core/at.cpp`, `core/dcore.h`: AT command handling (semicolon-separated init strings,
  comma DTMF durations, +MS rate range checks) and accessors used by the live status writer.
- `windows_dte.cpp` / `windows_dte.h`, `options.cpp`, `portable.h`, `CMakeLists.txt`:
  Windows DTE / build / option plumbing for the above.
- `frontend/dmodemd/test/sip_dial_test.cpp`: dial-split regression tests.

License of this upstream code remains **AGPL-3.0-only** (see `COPYING` and `LICENSING.md`).
