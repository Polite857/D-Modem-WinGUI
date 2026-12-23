# Building D-Modem-WinGUI v2.1.1 from this source snapshot

This folder is the GitHub-upload source snapshot. It is not itself a Git checkout; the upstream
D-Modem baseline is commit `28debd2afd5eac734197754d182cc25387a81c49` plus the patch in `patches/`.

## Layout

- `dmodem-ts-installer/` — TypeScript installer, control panel, launcher and tests.
- `dmodem-official/` — D-Modem C++ source snapshot with our local changes (no `.git`; `dsp/test` omitted).
- `patches/dmodem-official-upstream-28debd2-to-v2.1.1.patch` — the exact C++ diff (+916 / −39, 12 files).
- `licenses/`, `LICENSE`, `THIRD-PARTY-NOTICES.md` — licence texts and notices.
- `docs/` — release notes and this build note.

## 1. Build the Windows installer (TypeScript / Node Legacy SEA)

Prerequisites: Windows x64, Node.js 24 or later (the v2.1.1 build host was Node v26.14.0), npm,
and the Node Legacy v24.24.0 windows-x64 runtime (not included because it is a 94 MB upstream artifact).

1. Get Node Legacy: download `node-v24.24.0-win-x64.zip` from
   https://github.com/Alex313031/node-legacy/releases/tag/v24.24.0 and unpack it so that this file exists:

   ```
   dmodem-ts-installer/out/node-legacy/x64/node-v24.24.0-win-x64/node.exe
   ```

   Alternatively set `DMODEM_NODE_EXE` to that `node.exe`. `scripts/build.mjs` runs it with
   `-p process.versions.node` and requires exactly `24.24.0`.
2. Install the npm dev dependencies and check/build:

   ```powershell
   cd dmodem-ts-installer
   npm install
   npm run typecheck   # tsc --noEmit
   npm test            # node --test tests/*.test.mjs -> 48 tests in v2.1.1
   npm run build       # node scripts/build.mjs
   ```

3. `npm run build` produces `dist/D-Modem-Setup.exe` and `dist/build-info.json`. The build:
   esbuild bundles `src/main.ts` → `out/main.cjs`; rcedit writes icon/version/manifest into a copy
   of Node Legacy `node.exe`; `--experimental-sea-config` makes the blob; postject injects the
   `NODE_SEA_BLOB`. Assets embedded in the blob: `payload/dmodemd.exe`, the Koffi .node, the nine
   com2com files and two tutorial BMPs.
4. The build verifies `payload/dmodemd.exe` against the expected SHA-256
   `e42e255d8cac7808c198d9903b470332c4b71c2381152470fda6f8f5a7b57427` in `scripts/build.mjs` and
   `src/core.ts` (`EXPECTED_DMODEM_SHA256`). If you rebuild dmodemd or change it, update both values;
   the binary will otherwise fail its integrity check.

Notes:

- The compiled exe is about 101.9 MB — larger than GitHub’s 100 MB per-file soft limit, so `dist/` is
  intentionally absent from the upload folder (`.gitignore` ignores it). Publish the EXE as a GitHub
  Release asset or on the 60008 server instead of committing it.
- `scripts/build-i18n-catalog.mjs` is included for reference. It expects the local translation inputs
  `out/cn-strings.json`, `out/i18n-en.raw.json` and `out/i18n-en.manual.json` (not included) and still
  contains the original local path `E:/DSH/dmodem-ts-installer`. The normal build does **not** run it;
  the generated `src/i18n-catalog.ts` is already committed in this snapshot.
- The tests bundle TS with esbuild into `out/test-*.cjs`; test fixtures include dummy values such as
  username 1001 / password testpass / 127.0.0.1:59999 — they are not real credentials.
- `npm install` fetches postject, rcedit, esbuild, typescript, koffi etc. Their licences are listed in
  `THIRD-PARTY-NOTICES.md` and `licenses/build-tools/` (build-time only; not inside the exe).

## 2. Rebuild dmodemd (C++) — optional

The shipped `payload/dmodemd.exe` is the stripped D-Modem 1.0.0 Windows x64 build produced from
`dmodem-official` at the baseline above plus the local patch. The full build instructions are in
`dmodem-official/docs/building.md` (Windows section: MSVC + Ninja, or MinGW-w64). This snapshot
omits the non-free interop-test binaries under `dsp/test` and the build directory, so a fresh upstream
checkout of `28debd2` is the easiest base for a rebuild.

In the original environment the rebuild command was:

```powershell
ninja -C E:\DSH\build-win dmodemd.exe
# then strip -s on the produced exe, and copy to dmodem-ts-installer/payload/dmodemd.exe
```

After a rebuild: the stripped payload v2.1.1 is 4,184,576 bytes and SHA-256
`e42e255d8cac7808c198d9903b470332c4b71c2381152470fda6f8f5a7b57427`. Update the two hash constants
mentioned above if the new file is intentionally different, then rerun typecheck/tests and rebuild
the installer so `dist/build-info.json` records the new hash.

## 3. Reproduce the v2.1.1 release numbers

| Artifact | Bytes | SHA-256 |
|---|---:|---|
| D-Modem-Setup.exe | 101,905,920 | `b51464c6e38483a3ad24f4e9f0e0f6bbd7a2aaed241567b0aea24f26373fd087` |
| dmodem.json | 1,626 | `02ead58d2700fa2c7edebf04ebf0b8ef783a5a6a353c642aba773dc2e7659943` |
| 60008 soft.html | 8,890 | `fb8eed04424ba7ffbc893fa4728654308bdf1760f743df8effb6d47d0bb7f6b0` |
| payload/dmodemd.exe | 4,184,576 | `e42e255d8cac7808c198d9903b470332c4b71c2381152470fda6f8f5a7b57427` |

`dist/build-info.json` additionally records builtAt `2026-12-23T11:30:45.736Z`, engine Node Legacy
24.24.0, postject 1.0.0-alpha.6 and template SHA-256 `a00da9b076c6b5538117c6309a298d52a7dcf46ae5c327dc1d47a638040f3718`.
