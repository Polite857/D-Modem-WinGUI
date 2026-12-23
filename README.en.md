<p align="center"><img src="dmodem-ts-installer/assets/dmodem.ico" width="96" alt="D-Modem-WinGUI"></p>

# D-Modem-WinGUI

**A Windows installer and control panel for D-Modem, the open-source V.92 software modem.** No compiler, no command line: install it, enter a SIP account and click “One-Click Start D-Modem”.

> Latest release: **v2.1.1** (2026-12-23) · 64-bit Windows 8 / 8.1 / 10 / 11 · [Download the installer](https://sip.newageos.top:60008/download/D-Modem-Setup.exe)
> [中文 README](README.md) · [Release notes](docs/RELEASE-NOTES-v2.1.1.en.md) · [中文发布说明](docs/RELEASE-NOTES-v2.1.1.zh-CN.md) · [Build from source](docs/BUILDING.md)

## What is this?

A traditional modem connects to a telephone line. **D-Modem is a V.92 softmodem that uses a SIP call instead.** To Windows and old software it looks like an ordinary serial modem: send AT commands, dial, transfer data, or send a fax.

**D-Modem-WinGUI** is the Windows packaging around it:

- a bilingual Chinese / English setup wizard that installs `dmodemd` and writes `config.env`;
- a control panel to start/stop D-Modem, show live status, connection rates and logs;
- automatic installation of the Microsoft WHCP-signed com0com 3.0.0.0 virtual serial driver and binding of the Windows “Standard 56000 bps Modem” to its peer port;
- network path switches (direct / system proxy / PPP / VPN), speaker monitoring, T.38 fax and update checks;
- a display of the JavaScript engine (built-in Node Legacy) and read-only detection of external Node.js / Bun.

![Chinese control panel v2.1.1](docs/images/panel-zh-v2.1.1.png)

## What can it do?

| Use case | How |
|---|---|
| **Dial-up data over SIP** | Connect a terminal, VM or legacy dial-up program to the virtual serial port; send `ATX3`, then `ATD<number>`. The far end can be another D-Modem, an ISP dial-up service or your own PBX. |
| **Fax** | Native Class 1 / 2 / 2.0 fax and T.38; point fax software at the `D-Modem (com2com)` modem or the peer serial port. |
| **Run a V.92 dial-up server** | Let D-Modem be the called side and answer SIP calls via Asterisk / FreeSWITCH / FreePBX (PBX needed). |
| **Legacy serial-modem software** | No hardware modem: com2com provides a virtual serial pair and Windows sees a standard modem. |

It is **not** a SIP softphone and does not replace a PBX/voice gateway. It bridges modem AT data to SIP calls.

## Quick start

1. Download **D-Modem-Setup.exe** from the 60008 download page: <https://sip.newageos.top:60008/download/D-Modem-Setup.exe>. Check the size (101,905,920 bytes) and SHA-256 `b51464c6…73fd087` in the [release notes](docs/RELEASE-NOTES-v2.1.1.zh-CN.md).
2. Run the setup wizard (top-right button switches 中文 / English). Enter your SIP username, password, registrar host and port.
3. The default DTE mode is com2com: the installer requests UAC elevation, installs the Microsoft WHCP-signed com0com 3.0.0.0 driver and binds the standard 56000 bps modem. You can choose local TCP or an existing COM port instead.
4. Open the desktop **D-Modem** control panel and click **One-Click Start D-Modem**.
5. Connect a terminal to the DTE port / peer serial port, send `ATX3`, then `ATD<number>`. For example `ATD07623453409` for data, `ATD07623453409-703` for an extension after early media, or comma pauses after 200 OK.

Both `使用说明.txt` and `使用说明-English.txt` are installed with full instructions for fax, T.38, speaker monitoring, network paths and troubleshooting.

## UI

| Chinese | English |
|---|---|
| ![Chinese UI](docs/images/panel-zh-v2.1.1.png) | ![English UI](docs/images/panel-en-v2.1.1.png) |

## Requirements

- **64-bit Windows 8 / 8.1 / 10 / 11**. **Windows 7 and Windows XP are not supported** (the wizard rejects them). Win7 support is planned for a later release; its network/com2com probes need Windows 8+ PowerShell cmdlets.
- A working SIP account; use a dedicated extension for SIP_LOGIN, not your main account.
- Administrator rights (UAC) for the default com2com mode. TCP / existing COM modes do not need the driver.
- Windows 8 / 8.1 boundary logic is unit-tested only. Release verification was done on Windows 11 x64.

## What is in this repository?

| Path | Contents |
|---|---|
| [`dmodem-ts-installer/`](dmodem-ts-installer/) | TypeScript installer, control panel, launcher, tests, build scripts, icons, `payload/dmodemd.exe`, vendor com2com files |
| [`dmodem-official/`](dmodem-official/) | D-Modem upstream C++ source snapshot with local changes (no `.git`, no non-free `dsp/test` binaries) |
| [`patches/`](patches/) | Exact C++ patch against upstream `28debd2` (12 files, +916 / −39 lines) |
| [`docs/`](docs/) | Release notes, build instructions, screenshots |
| [`licenses/`](licenses/), [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md), [`LICENSE`](LICENSE) | Licence texts and third-party notices |

**Production TypeScript: 17 `.ts` files, 6,791 lines** (including the generated 849-line `i18n-catalog.ts`; 6,079 code lines after blank/comment-only lines). The four `.mjs` test files (859 lines) are not counted; `npm test` passes 48/48.

## Licence

- **D-Modem-WinGUI (TypeScript) and the D-Modem main program: AGPL-3.0-only** — see [`LICENSE`](LICENSE). Upstream D-Modem also offers a commercial licence; this release uses the AGPL option.
- **Node Legacy**: BSD-3-Clause (Copyright 2024-2026 Alexander Frick); its Node.js runtime is MIT with full bundled third-party notices ([`licenses/Node.js-LICENSE.txt`](licenses/Node.js-LICENSE.txt)).
- **Koffi**: MIT. **com0com**: GPL-2.0-or-later, redistributed unmodified as a separate program (driver + setupc.exe / setup.dll); keep its licence and source-offer obligations.
- Build-only tools (TypeScript / esbuild / postject / rcedit / resedit / pe-library / @types/node) are listed in [`licenses/build-tools/`](licenses/build-tools/).
- Read [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md) before redistributing binaries.

## Known limitations

- Windows 7 / XP are not supported; Windows 8 / 8.1 were not tested on real machines; release verification ran on Windows 11 x64.
- The installer is not Authenticode-signed; SmartScreen may warn about an unknown publisher. Verify the SHA-256.
- Update checks only notify and open the download page; they never install silently.
- Real carrier IVR, real fax send/receive and non-admin com2com elevation paths were not re-verified in v2.1.1.
- See the release notes for the remaining low-risk static-review items.

## Credits

- [D-Modem](https://github.com/D-Modem/D-Modem) — upstream V.92 softmodem, dmodemd and docs (D-Modem Authors, AGPL-3.0-only).
- [Node Legacy](https://github.com/Alex313031/node-legacy) — Alexander Frick’s legacy-Windows Node.js builds/patches.
- [Koffi](https://koffi.dev/) — Niels Martignène’s Node.js FFI.
- [com0com](https://sourceforge.net/projects/com0com/) — Vyacheslav Frolov’s virtual serial driver.

*This repository is a Windows installer/control-panel wrapper for D-Modem, not the upstream D-Modem repository.*
