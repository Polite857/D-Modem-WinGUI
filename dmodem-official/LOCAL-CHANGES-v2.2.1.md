# dmodem-official local changes — D-Modem-WinGUI v2.2.1

Upstream baseline: https://github.com/D-Modem/D-Modem commit
`28debd2afd5eac734197754d182cc25387a81c49` (same as v2.1.1 / v2.2.0).
libre baseline: baresip/re v4.12.0 (fetched/patched at configure time by `cmake/libre.cmake`).

The v2.2.1 delta on top of v2.2.0 is **1 modified file and 1 new file**:

| File | What |
|---|---|
| `cmake/libre.cmake` | Registers `cmake/libre-sip-auth-multi-challenge.patch` in `libre_PATCHES` (so it is applied to the fetched libre v4.12.0 tree and its MD5-based stamp changes, forcing a libre rebuild). |
| `cmake/libre-sip-auth-multi-challenge.patch` (new) | Patches libre `src/sip/auth.c`: SIP 401/407 responses with multiple `WWW-Authenticate` challenges no longer abort with `ENOSYS` on the first unsupported algorithm (e.g. `SHA-512-256`); unsupported challenges are skipped, supported ones are deduplicated by realm choosing the strongest supported algorithm (SHA-256 > MD5), and only one `Authorization` / `Proxy-Authorization` header per realm is emitted. Also resets `auth->err`/`auth->supported` per response and fixes realm ownership on error (no `mem_deref` of a list-owned realm). |

The exact delta against the v2.2.0 snapshot's `dmodem-official` tree is
`LOCAL-CHANGES-v2.2.1.patch`. All other C++ source files are unchanged from v2.2.0.

## Rebuilt payloads

- x64: `payload/dmodemd.exe` 4,281,344 B, SHA-256 `54e58599f463a31c01c9c4973234fcdd3286207dc22b5613416d8b350540ae14`.
- x86 (XP): `payload/dmodemd-x86.exe` 3,943,424 B, SHA-256 `e65083dd5671929ca4112c734f261594c001cc8ef81151ded5b69756e2e8df9a`; PE subsystem 5.01, 242 unique imports, no Vista+ APIs.

## Isolated verification (localhost SIP UAS, no real PBX/customer)

- Simulated 401 with `SHA-256, SHA-512-256, MD5` (and 5 other order combinations): INVITE and REGISTER are resent with exactly one `Authorization` header using `SHA-256` when available, `MD5` when only MD5 is supported; SHA-256 digest verified against independent RFC 7616 computation.
- Full INVITE flow: initial INVITE → 401 → authenticated INVITE → 200 OK → ACK → BYE (with incrementing `nc`), no ACK-only failure.
- Not verified on real Windows XP / Vista / 7 hardware or against the live PBX (same limitation as v2.2.0).
