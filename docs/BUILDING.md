# Building D-Modem-WinGUI v2.2.0 from this source snapshot

This folder is the GitHub-upload source snapshot. It is not itself a Git checkout; the upstream
D-Modem baseline is commit `28debd2afd5eac734197754d182cc25387a81c49` plus the patches in
`patches/dmodem-official-upstream-28debd2-to-v2.1.1.patch` and
`dmodem-official/LOCAL-CHANGES-v2.2.0.patch`.

## Layout

- `dmodem-ts-installer/` — TypeScript installer, control panel, native NoNode launcher, tests, build script, assets, embedded payloads and com2com x64/x86 drivers.
- `dmodem-official/` — D-Modem C++ source snapshot with our local changes (no `.git`; `dsp/test` omitted).
- `patches/` — exact v2.1.1 C++ diff (+916 / −39, 12 files); `dmodem-official/LOCAL-CHANGES-v2.2.0.md/.patch` documents the v2.2.0 delta.
- `licenses/`, `LICENSE`, `THIRD-PARTY-NOTICES.md` — licence texts and notices.
- `docs/` — release notes and this build note.

## 1. Build the three Windows installers

Prerequisites: Windows x64, Node.js 24 or later (the v2.2.0 build host ran Node v26.14.0), npm,
Node Legacy v24.24.0 for both win-x64 and win-x86, a 32-bit MinGW toolchain (for rebuilding
`dmodemd-x86.exe` if needed), and w64devkit g++ / windres (for the NoNode C++ launcher).

1. Obtain Node Legacy v24.24.0 from
   https://github.com/Alex313031/node-legacy/releases/tag/v24.24.0 and unpack so that these exist:

   ```
   dmodem-ts-installer/out/node-legacy/x64/node-v24.24.0-win-x64/node.exe
   dmodem-ts-installer/out/node-legacy/x86/node-v24.24.0-win-x86/node.exe
   ```

   `DMODEM_NODE_EXE` and `DMODEM_NODE_X86_EXE` can override those paths. `scripts/build.mjs`
   runs each with `-p process.versions.node` and requires exactly `24.24.0`.
2. Install dev dependencies and build:

   ```powershell
   cd dmodem-ts-installer
   npm install
   npm run typecheck   # tsc --noEmit
   npm test            # node --test tests/*.test.mjs -> 56 tests in v2.2.0
   npm run build       # node scripts/build.mjs (all three targets)
   ```

   `DMODEM_TARGETS=x64`, `x86` or `nonode` builds a single target; unset builds all three.
3. `npm run build` produces:
   - `dist/D-Modem-Setup-x64.exe` — Node Legacy win-x64 SEA, PE subsystem 5.2;
   - `dist/D-Modem-Setup-x86.exe` — Node Legacy win-x86 SEA, PE subsystem 5.1;
   - `dist/D-Modem-Setup-NoNode-x64.exe` — native C++ x64 launcher (windres RCDATA 14 assets), no bundled Node.js;
   - `dist/build-info.json`, `dist/build-info-x86.json`, `dist/build-info-nonode.json`, `dist/build-info-all.json` and `dist/dmodem.json`.
4. Integrity checks in `scripts/build.mjs` and `src/core.ts` expect:
   - x64 `payload/dmodemd.exe` SHA-256 `e42e255d8cac7808c198d9903b470332c4b71c2381152470fda6f8f5a7b57427`;
   - x86 `payload/dmodemd-x86.exe` SHA-256 `28d65857f0330f0d43265e2131e96a7ae2d0b34f5ccf72df6f952575910c630a`;
   - XP `vendor/koffi-xp/koffi.node` SHA-256 `55f962c7c29b3b2621e63849c34e69d59090fcaed5144da7ae7aa8e61c1746fc`;
   - exact per-file SHA-256 lists in `vendor/com2com/manifest.json` and `vendor/com2com/xp-i386/manifest.json`.
   If you rebuild any payload, update both the build script and `src/core.ts` constants, then re-run typecheck/tests/build.

Notes:

- The two SEA EXEs are about 101.9 MB — larger than GitHub's 100 MB per-file soft limit, so `dist/` is intentionally absent from the source tree (`.gitignore` ignores it). Publish the EXEs as GitHub Release assets or on the 60008 server instead of committing them.
- The x64/x86 SEA builds use V8 code cache (`useCodeCache: true`), so a rebuild from identical source can change their SHA-256. The release hashes must always be taken from the actual distributed build.
- `scripts/build-i18n-catalog.mjs` is included for reference. It expects translation inputs under `out/` (not included) and still contains the original local path `E:/DSH/dmodem-ts-installer`. The normal build does **not** run it; the generated `src/i18n-catalog.ts` is already committed.
- Test fixtures include dummy values such as username 1001 / password testpass / 127.0.0.1:59999 — they are not real credentials.
- `npm install` fetches postject, rcedit, esbuild, typescript, koffi etc. Their licences are in `THIRD-PARTY-NOTICES.md` and `licenses/build-tools/` (build-time only; not inside the exe).

## 2. Rebuild dmodemd (C++) — optional

The shipped `payload/dmodemd.exe` (x64) and `payload/dmodemd-x86.exe` (XP-compatible i386) are
built from `dmodem-official` at baseline `28debd2` plus the local v2.1.1 and v2.2.0 changes.
Full upstream instructions are in `dmodem-official/docs/building.md`. This snapshot omits the
non-free interop-test binaries under `dsp/test` and the build directory.

For the XP i386 build the original environment used w64devkit i686 (`i686-w64-mingw32-g++` 16.2.0)
with `-DMODEM_USB=OFF`, `-DMODEM_TESTS=OFF`, `-DMODEM_WINNT=0x0501`, `-static`,
`-Wl,--major-subsystem-version=5,--minor-subsystem-version=1`, and `cmake/xp-socket-compat.h`
force-included into libre C sources. The stripped x86 binary is 3,843,584 bytes with SHA-256
`28d65857f0330f0d43265e2131e96a7ae2d0b34f5ccf72df6f952575910c630a` (249 PE imports, zero Vista+ APIs).

## 3. Released v2.2.0 verification values

| Artifact | Bytes | SHA-256 |
|---|---:|---|
| D-Modem-Setup-x64.exe | 101,975,552 | `51ad0a8e388333be9b59c46646f8f1efbd07dad111e77048a8e4682bf712f0c5` |
| D-Modem-Setup-x86.exe | 101,884,416 | `b4ff4e49a782b9d0addf6be6d40dee8e00af5a9e7104405bf4b2b26f243eefcd` |
| D-Modem-Setup-NoNode-x64.exe | 7,685,120 | `8e10abe02ab1729460881875f1df6b9ae7cf28f17a757545707cd816c1fee052` |
| dmodem.json (60008 metadata) | 3,272 | `c08a1fe1d9934bd5b5c19ef5e2ee5a64efbcf71ba48ff4b0343a5bb874e6a945` |
| payload/dmodemd.exe (x64) | 4,184,576 | `e42e255d8cac7808c198d9903b470332c4b71c2381152470fda6f8f5a7b57427` |
| payload/dmodemd-x86.exe | 3,843,584 | `28d65857f0330f0d43265e2131e96a7ae2d0b34f5ccf72df6f952575910c630a` |
| vendor/koffi-xp/koffi.node | 2,836,554 | `55f962c7c29b3b2621e63849c34e69d59090fcaed5144da7ae7aa8e61c1746fc` |

The final v2.2.0 builds were produced at 2026-12-25T05:43:39Z (x64), 05:43:48Z (x86) and
05:46:36Z (NoNode); `dist/build-info-all.json` records the full build metadata.
