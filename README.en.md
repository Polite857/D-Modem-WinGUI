<p align="center"><img src="dmodem-ts-installer/assets/dmodem.ico" width="96" alt="D-Modem-WinGUI"></p>

# D-Modem-WinGUI

**A Windows installer and control panel for the open-source V.92 software modem D-Modem.** No compilation, no command line: install, enter your SIP account, click "One-Click Start" and go.

> Latest: **v2.2.0** (2026-12-25) · three standalone installers covering Windows XP SP2+ x86 and Windows Vista SP2+ x64 · [Download](https://sip.newageos.top:60008/soft.html)
> [中文 README](README.md) · [Release notes (zh-CN)](docs/RELEASE-NOTES-v2.2.0.zh-CN.md) · [Release notes (en)](docs/RELEASE-NOTES-v2.2.0.en.md) · [Building from source](docs/BUILDING.md)

## What is it?

A traditional modem connects to a phone line; **D-Modem is a pure software V.92 modem that replaces the phone line with a SIP call**. To Windows and legacy applications it looks like an ordinary serial modem: send AT commands to dial, transfer data, or send faxes.

**D-Modem-WinGUI** is the Windows shell around D-Modem. It:

- installs the `dmodemd` engine and `config.env` with a Chinese / English graphical wizard;
- starts / stops D-Modem with one click and shows live status, speed and logs;
- installs the com0com virtual serial driver (Microsoft WHCP signed for x64, CyberCircuits-signed i386 package for XP x86) and binds the "Standard 56000 bps Modem" to the peer port;
- manages network paths (direct / system proxy / PPP / VPN switches), speaker monitoring, T.38 fax and automatic update checks;
- defaults to English and follows the system language; displays the active JavaScript launch mode (bundled Node Legacy, or the NoNode launcher using an external Node.js).

![Chinese control panel v2.1.1](docs/images/panel-zh-v2.1.1.png)

## What can it do?

| Scenario | How |
|---|---|
| **SIP dial-up / dial-in networking** | Connect a terminal, VM or legacy dial-up client to the virtual COM port, send `ATX3`, then `ATD<number>`; the peer can be another D-Modem, an ISP dial-in or a private PBX. |
| **Fax** | D-Modem natively supports Class 1 / 2 / 2.0 fax and T.38; point fax software at `D-Modem (com2com)` or the peer port. |
| **V.92 dial-up server** | Let D-Modem answer SIP calls through Asterisk / FreeSWITCH / FreePBX (matching PBX setup required). |
| **Serial modem for old hardware / software** | No hardware modem needed: com2com creates a virtual COM pair and Windows sees a standard modem. |

It is **not** a SIP softphone and does not replace a PBX/gateway; it bridges AT-command serial modem data to SIP calls.

## How it works in 30 seconds

```
Dial-up / fax / VM / legacy terminal
        │  COM port (com2com virtual pair) or TCP
        ▼
D-Modem-WinGUI wizard + control panel ──start──▶ dmodemd.exe
                                                   │  SIP (RTP / T.38)
                                                   ▼
                                          SIP server / peer D-Modem
```

## Quick start

1. Pick the installer matching your system from the 60008 download site: <https://sip.newageos.top:60008/soft.html>.
   - `D-Modem-Setup-x64.exe` (recommended): 101,975,552 B, SHA-256 `51ad0a8e388333be9b59c46646f8f1efbd07dad111e77048a8e4682bf712f0c5`; Windows Vista SP2+ x64, bundles Node Legacy v24.24.0 x64.
   - `D-Modem-Setup-x86.exe`: 101,884,416 B, SHA-256 `b4ff4e49a782b9d0addf6be6d40dee8e00af5a9e7104405bf4b2b26f243eefcd`; Windows XP SP2+ x86 (32-bit), bundles Node Legacy v24.24.0 x86; **refuses to run on 64-bit Windows**.
   - `D-Modem-Setup-NoNode-x64.exe`: 7,685,120 B, SHA-256 `8e10abe02ab1729460881875f1df6b9ae7cf28f17a757545707cd816c1fee052`; Windows Vista SP2+ x64, bundles no Node.js and requires Node.js 20.12+ on the machine.
   All three files and the update metadata are also listed in the [release notes](docs/RELEASE-NOTES-v2.2.0.en.md) and [dmodem.json](https://sip.newageos.top:60008/download/dmodem.json).
2. Run the wizard. Language defaults to the system language and can be switched with the English / 中文 button; enter your SIP username, password, registrar and port.
3. Default DTE mode is **com2com virtual serial**: Vista and later request administrator rights via UAC; XP requires an administrator account. You can choose local TCP or an existing COM port instead.
4. Open the **D-Modem Control Panel** on the desktop and click **One-Click Start D-Modem**.
5. Connect with a terminal to the DTE/peer port, send `ATX3` (SIP lines have no dial tone), then `ATD<number>`. Example: `ATD07623453409`; use a hyphen for early-media DTMF delays (`ATD07623453409-703`); a comma waits 2 seconds after 200 OK.

The installed `使用说明.txt` and `使用说明-English.txt` contain the full illustrated guides.

## Interface

| 中文 | English |
|---|---|
| ![Chinese UI](docs/images/panel-zh-v2.1.1.png) | ![English UI](docs/images/panel-en-v2.1.1.png) |

## System requirements

- **x64 build**: Windows Vista SP2 / 7 / 8 / 8.1 / 10 / 11 (64-bit, 6.0.6002+).
- **x86 build**: Windows XP SP2 / SP3 and later 32-bit Windows (5.1.2600 SP2+); deliberately refuses to run on 64-bit Windows (WOW64) and points to the x64 builds. XP x64 (5.2) is not supported.
- **NoNode x64 build**: Windows Vista SP2+ x64 with Node.js 20.12+ already installed (`node:sea`).
- com2com on XP needs an administrator account and Windows PowerShell 2.0 (KB968930); without PowerShell, local TCP mode works and desktop shortcuts fall back to cscript.exe.
- A working SIP account (use a dedicated extension, not a primary account); internet access to the 60008 download site.
- XP / Vista / 7 have not been verified on real hardware; see the release notes for the verification scope.

## What is in this repository?

| Directory | Contents |
|---|---|
| [`dmodem-ts-installer/`](dmodem-ts-installer/) | TypeScript installer, control panel, native NoNode launcher, tests, build scripts, icons/tutorial assets, embedded `payload/dmodemd.exe` and `payload/dmodemd-x86.exe`, com2com x64/x86 driver payloads |
| [`dmodem-official/`](dmodem-official/) | D-Modem upstream C++ source snapshot plus local changes (no `.git`; `dsp/test` non-free interop-test binaries omitted) |
| [`patches/`](patches/) | Exact v2.1.1 C++ patch against upstream `28debd2`; the v2.2.0 delta is documented in `dmodem-official/LOCAL-CHANGES-v2.2.0.md/.patch` |
| [`docs/`](docs/) | Release notes, build instructions, screenshots |
| [`licenses/`](licenses/), [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md), [`LICENSE`](LICENSE) | Licence texts and third-party notices |

**TypeScript source: 20 `.ts` files** (including generated `i18n-catalog.ts` and the new winver.ts, legacy-probes.ts, runtime.ts); 4 `.mjs` test files with 56 cases, `npm test` 56/56 passing.

## Licences

- **D-Modem-WinGUI (TypeScript + NoNode C++ launcher) and the D-Modem engine: AGPL-3.0-only** (see [`LICENSE`](LICENSE); upstream D-Modem also offers a commercial licence, this release uses the AGPL option).
- **Node Legacy**: BSD-3-Clause (Copyright 2024-2026 Alexander Frick); the Node.js runtime inside is MIT with full third-party notices ([`licenses/Node.js-LICENSE.txt`](licenses/Node.js-LICENSE.txt)).
- **Koffi**: MIT (official x64 prebuilt + XP rebuild, see [`vendor/koffi-xp/README.md`](dmodem-ts-installer/vendor/koffi-xp/README.md)). **com0com**: a separate GPL-2.0-or-later program redistributed unmodified (9 WHCP-signed x64 files; 7 CyberCircuits-signed i386 files for XP with GPL text and SOURCE-OFFER).
- Build-time tools (TypeScript / esbuild / postject / rcedit / resedit / pe-library / @types/node): [`licenses/build-tools/`](licenses/build-tools/).
- Read [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md) before redistributing binaries.

## Known limitations (as-is)

- **No real Windows XP SP2/SP3, Vista SP2 or Windows 7 machine was used** for installation, driver loading, SIP/RTP or T.38. Compatibility evidence is source code, PE import audit, running the 32-bit SEA / 32-bit dmodemd / legacy probe scripts on a Windows 11 x64 host, and pure unit tests.
- XP `setupc install/update`, `SuppressNewHWUI` and the PS 2.0 / .NET 2.0 modem binding have not been run on XP; XP has no PowerShell by default (com2com / network probes need KB968930).
- The CyberCircuits signing certificate has expired; XP x86 does not enforce kernel driver signing, XP x64 is unsupported, and Vista+ x64 keeps the WHCP-signed x64 driver.
- NoNode needs external Node.js >=20.12 and does not ship Node.js licence texts; the x86 build is deliberately rejected on 64-bit Windows.
- No commercial Authenticode signing; SmartScreen may warn. Verify SHA-256. Update checks notify and open the download page only.
- V8 code cache in the x64/x86 SEA means two builds from the same source may have different SHA-256; use the hashes in the release notes.

## Acknowledgements

- [D-Modem](https://github.com/D-Modem/D-Modem) — upstream V.92 softmodem, dmodemd and docs (D-Modem Authors, AGPL-3.0-only).
- [Node Legacy](https://github.com/Alex313031/node-legacy) — Alexander Frick's legacy Windows Node.js builds/patches.
- [Koffi](https://koffi.dev/) — Niels Martignène's Node.js FFI.
- [com0com](https://sourceforge.net/projects/com0com/) — Vyacheslav Frolov's virtual serial driver.

*This repository is a Windows installer/control panel wrapper around D-Modem, not the upstream D-Modem repository.*
