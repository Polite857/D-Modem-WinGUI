# D-Modem-WinGUI v2.2.0 Release Notes (2026-12-25)

D-Modem-WinGUI is a Windows installer and control panel for the open-source V.92 software modem
D-Modem. This release lowers the system requirements to Windows XP SP2+ x86 and Windows Vista SP2+ x64,
and adds an x64 variant without a bundled Node.js runtime.

## Downloads and verification

Three standalone installers (exact names), also attached to the GitHub Release and available at
<https://sip.newageos.top:60008/soft.html>:

| File | Bytes | SHA-256 | Requirements |
|---|---:|---|---|
| `D-Modem-Setup-x64.exe` | 101,975,552 | `51ad0a8e388333be9b59c46646f8f1efbd07dad111e77048a8e4682bf712f0c5` | Windows Vista SP2 / 7 / 8 / 8.1 / 10 / 11 x64 (6.0.6002+); bundles Node Legacy v24.24.0 x64 SEA |
| `D-Modem-Setup-x86.exe` | 101,884,416 | `b4ff4e49a782b9d0addf6be6d40dee8e00af5a9e7104405bf4b2b26f243eefcd` | Windows XP SP2+ x86 (5.1.2600 SP2/SP3 and later 32-bit Windows); bundles Node Legacy v24.24.0 x86 SEA; **refuses to run on 64-bit Windows** |
| `D-Modem-Setup-NoNode-x64.exe` | 7,685,120 | `8e10abe02ab1729460881875f1df6b9ae7cf28f17a757545707cd816c1fee052` | Windows Vista SP2+ x64; no bundled Node.js, requires Node.js 20.12+ already installed |

Update metadata: `https://sip.newageos.top:60008/download/dmodem.json` (3,272 B, SHA-256
`c08a1fe1d9934bd5b5c19ef5e2ee5a64efbcf71ba48ff4b0343a5bb874e6a945`). Top-level
`downloadUrl/size/sha256` point to the x64 default; the `downloads` array lists all three artifacts.
The old `D-Modem-Setup.exe` name is not a v2.2.0 release name (on 60008 that path is only a
compatibility alias with identical bytes to the v2.2.0 x64 installer).

## What is new

1. **Windows XP SP2+ x86 support**: a new 32-bit build bundling Node Legacy v24.24.0 win-x86 SEA, a 32-bit `dmodemd.exe` (PE subsystem 5.01, PE import audit shows zero Vista+ APIs), an XP-compatible `koffi.node` rebuilt from Koffi 3.5.1 source, and the com0com 3.0.0.0 i386 CyberCircuits-signed payload (7 files). XP installs the driver with `setupc.exe install` + `setupc.exe update` (no pnputil / DriverStore) and temporarily sets `SuppressNewHWUI`. The x86 build deliberately refuses to run on 64-bit Windows (WOW64) and points to the x64 builds.
2. **Windows Vista SP2+ x64 support**: the x64 gate is lowered to 6.0.6002; Vista / 7 use PowerShell 2.0-compatible com2com and network probe scripts (Get-WmiObject / registry / hand-written JSON; no ConvertTo-Json, [ordered], Get-CimInstance, Get-PnpDevice, Get-NetAdapter), the legacy `pnputil -i -a` syntax, registry driver-key lookup and a WMI device restart fallback. Windows 8+ keeps the modern probes.
3. **NoNode x64 variant**: a native C++ x64 launcher with no bundled Node.js. It unpacks the embedded main.cjs, dmodemd, Koffi, com0com x64 and tutorial bitmaps to `%LOCALAPPDATA%\D-Modem\hosted\2.2.0-b27cf9c245de\` and searches for an external Node.js (>=20.12, required by `node:sea`) via `DMODEM_NODE_EXE` → PATH → common install directories.
4. **English by default, automatic system-language detection**: `DMODEM_LANG` → `%LOCALAPPDATA%\D-Modem\ui-lang.txt` → Windows registry LCID / Intl. Chinese locales (zh-CN / zh-TW / zh-HK / zh-SG / zh-MO and Chinese LCIDs) → Simplified Chinese; every other non-empty language and unknown → English. Manual English / 中文 and `DMODEM_LANG` still take priority.
5. **XP without PowerShell**: desktop shortcuts fall back to cscript.exe (VBScript), COM port enumeration falls back to `reg.exe` reading SERIALCOMM, and missing PowerShell is now a warning with a hint to install Windows PowerShell 2.0 (KB968930). com2com / network probes and automatic modem binding still need PowerShell 2.0; local TCP mode works without it.
6. **Update check**: the default download URL is now `D-Modem-Setup-x64.exe`; `dmodem.json` supports an optional `downloads` array while keeping the old single-URL fields. All v2.1.1 features are retained (manual language button, com0com reuse, early-media DTMF, three network-path switches, T.38 fax, update check).

## Verification

- `npm ci` → `npm run typecheck` → `npm test` (56/56) → `npm run build` (all three targets).
- PE header checks: x64 0x8664 / subsystem 5.2; x86 0x14c / 5.1; NoNode 0x8664 / 6.0 with 14 RCDATA assets.
- x64 and NoNode `--install-cli` exit 0 with the installed D-Modem.exe byte-identical to the installer; all three report current 2.2.0 via `--check-update`; x86 is rejected on 64-bit Windows by design.
- Control-panel smoke tests show v2.2.0 titles in Chinese and English; legacy probe scripts run on Windows PowerShell 5.1 and return parseable JSON.
- All three installers, `dmodem.json`, and `soft.html` were anonymously downloaded from 60008 and matched byte counts and SHA-256; new installers report up-to-date, the old v2.1.1 installer reports `updateAvailable: true`.

## Known limitations

- **No real Windows XP SP2/SP3, Vista SP2 or Windows 7 machine was used** for installation, driver loading, SIP/RTP or T.38 calls. Compatibility evidence is source code, PE import audit, running the 32-bit SEA / 32-bit dmodemd / legacy probe scripts on a Windows 11 x64 host and pure unit tests. XP hardware acceptance (especially com2com installation, driver load and automatic modem binding) is still pending.
- XP `setupc install/update`, `SuppressNewHWUI` and Add-Type modem binding (PS 2.0 / .NET 2.0) were not run on XP; the completion page offers an illustrated tutorial fallback.
- XP has no PowerShell by default; com2com and network probes require KB968930.
- The CyberCircuits signing certificate has expired; XP x86 does not enforce kernel driver signing, XP x64 is unsupported, and Vista+ x64 keeps the WHCP-signed x64 driver.
- NoNode requires external Node.js >=20.12. No commercial Authenticode signing; SmartScreen may warn unknown publisher — verify SHA-256.
- V8 code cache in x64/x86 SEA means rebuilds from identical source may produce different SHA-256; use the hashes above.

## Licences and source

The installer/control panel, NoNode launcher and D-Modem engine are AGPL-3.0-only; Node Legacy is BSD-3-Clause (its Node.js runtime MIT); Koffi is MIT; com0com is a separate GPL-2.0-or-later program. See [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md) and the full source in this repository.
