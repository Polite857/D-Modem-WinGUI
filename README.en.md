<p align="center"><img src="dmodem-ts-installer/assets/dmodem.ico" width="96" alt="D-Modem-WinGUI"></p>

# D-Modem-WinGUI

**A Windows installer and control panel for D-Modem, the open-source V.92 software modem.** No compiler, no command line: install it, enter a SIP account and click “One-Click Start D-Modem”.

> Latest release: **v2.2.3** (2026-12-30) · Windows XP SP2+ x86 / Vista SP2+ x64 / 7 / 8 / 8.1 / 10 / 11 · [GitHub Release and installers](https://github.com/Polite857/D-Modem-WinGUI/releases/tag/v2.2.3) · [60008 download page](https://sip.newageos.top:60008/soft.html)
> [中文 README](README.md) · [Release notes](dmodem-ts-installer/docs/RELEASE-NOTES-v2.2.3.en.md) · [中文发布说明](dmodem-ts-installer/docs/RELEASE-NOTES-v2.2.3.zh-CN.md) · [Build from source](docs/BUILDING.md)

## What is this?

A traditional modem connects to a telephone line. **D-Modem is a V.92 softmodem that uses a SIP call instead.** To Windows and old software it looks like an ordinary serial modem: send AT commands, dial, transfer data, or send a fax.

**D-Modem-WinGUI** is the Windows packaging around it:

- a bilingual Chinese / English setup wizard that installs `dmodemd` and writes `config.env`, following the system language by default;
- a control panel to start/stop D-Modem, show live status, connection rates and logs;
- automatic installation of the com0com virtual serial driver (Microsoft WHCP-signed on x64, i386-signed package on x86) and binding of the Windows “Standard 56000 bps Modem” to its peer port;
- network path switches (direct / system proxy / PPP / VPN), speaker monitoring, T.38 fax and update checks;
- SIP 401/407 multi-algorithm authentication (SHA-256 / MD5), a display of the JavaScript engine (built-in Node Legacy), and read-only detection of external Node.js / Bun.

![Chinese control panel](docs/images/panel-zh-v2.1.1.png)

## What can it do?

| Use case | How |
|---|---|
| **Dial-up data over SIP** | Connect a terminal, VM or legacy dial-up program to the virtual serial port; send `ATX3`, then `ATD<number>`. The far end can be another D-Modem, an ISP dial-up service or your own PBX. |
| **Fax** | Native Class 1 / 2 / 2.0 fax and T.38; point fax software at the `D-Modem (com2com)` modem or the peer serial port. |
| **Run a V.92 dial-up server** | Let D-Modem be the called side and answer SIP calls via Asterisk / FreeSWITCH / FreePBX (PBX needed). |
| **Legacy serial-modem software** | No hardware modem: com0com provides a virtual serial pair and Windows sees a standard modem. |

It is **not** a SIP softphone and does not replace a PBX/voice gateway. It bridges modem AT data to SIP calls.

## 30 seconds to understand

```
Dial-up / fax / VM / legacy terminal
        │  COM port (com2com virtual serial) or TCP
        ▼
D-Modem-WinGUI installer + control panel ──start──▶ dmodemd.exe
                                                      │  SIP (RTP / T.38)
                                                      ▼
                                         SIP server / peer D-Modem
```

## Downloads and quick start

Pick **one** distribution for your system (do not mix 32/64-bit) and verify its SHA-256:

| File | Bytes | SHA-256 | Requirements |
|---|---:|---|---|
| `D-Modem-Setup-x64.exe` | 102,091,264 | `582e1bd0cb9bc348cac619583f3b1f266a5dc197146da7c2f39c69bc80cc3fcf` | Windows Vista SP2+ x64 (bundled Node Legacy v24.24.0) |
| `D-Modem-Setup-x86.exe` | 102,002,688 | `54cfbb8f052a1d0d3c041397aad6da47a7b1c0bc6ff8166ba4d07b7cbd07ec13` | Windows XP SP2+ x86 (bundled Node Legacy v24.24.0 and 32-bit payloads) |
| `D-Modem-Setup-NoNode-x64.exe` | 7,799,808 | `2dd11ac55f1876083f4eb69391165138058837873df98db1bd2c46eacaed5ce7` | Windows Vista SP2+ x64, requires an installed Node.js ≥ 20.12 |

Download from [GitHub Release v2.2.3](https://github.com/Polite857/D-Modem-WinGUI/releases/tag/v2.2.3) or the [60008 download page](https://sip.newageos.top:60008/soft.html).

1. Run the setup wizard (top-right button switches 中文 / English; the default follows the system language). Enter your SIP username, password, registrar host and port.
2. The default DTE mode is com2com: the installer requests administrator elevation, installs the com0com driver and binds the standard 56000 bps modem. You can choose local TCP or an existing COM port instead.
3. Open the desktop **D-Modem** control panel and click **One-Click Start D-Modem**.
4. Connect a terminal to the DTE port / peer serial port, send `ATX3`, then `ATD<number>`. For example `ATD07623453409` for data, `ATD07623453409-703` for an extension after early media, or comma pauses after 200 OK.

Both `使用说明.txt` and `使用说明-English.txt` are installed with full instructions for fax, T.38, speaker monitoring, network paths and troubleshooting.

## UI

| Chinese | English |
|---|---|
| ![Chinese UI](docs/images/panel-zh-v2.1.1.png) | ![English UI](docs/images/panel-en-v2.1.1.png) |

## Requirements

- **x64 build**: Windows Vista SP2 / 7 / 8 / 8.1 / 10 / 11 x64 (6.0.6002+). Vista SP2 / 7 use PowerShell 2.0-compatible com2com and network probes.
- **x86 build**: Windows XP SP2 / SP3 and later 32-bit Windows. XP com2com needs an administrator account and Windows PowerShell 2.0 (KB968930); without PowerShell you can use “Local TCP” (desktop shortcuts are created with cscript.exe). **The x86 build refuses to run under WOW64 on 64-bit Windows** (it must not install an i386 kernel driver there).
- **NoNode x64 build**: Vista SP2+ x64 with an external Node.js ≥ 20.12 (`node:sea`).
- A working SIP account; use a dedicated extension for `SIP_LOGIN`, not your main account. Download and update checks need internet access.
- Administrator rights (UAC) for the default com2com mode. TCP / existing COM modes do not need the driver.

## What is new in v2.2.3

- Fixed the “installer buttons do not respond” bug left over from v2.2.1 and still present in v2.2.2: v2.2.1 replaced `DispatchMessageW` with a direct call to this window's `windowProc` for every message, so queued messages for child controls (buttons, edits) reached `DefWindowProcW` instead of the control window procedure and a real mouse click never produced `BN_CLICKED` (the v2.2.2 smoke test sent `BM_CLICK` directly with `SendMessage`, bypassing the message loop, so it passed falsely). Main-window messages are still dispatched directly (capture-based drag, no reentrancy); messages for any other hwnd go back to `DispatchMessageW`. Verified with real mouse clicks, keyboard input and Tab focus.
- Other fixes: delete the tutorial temp BMP right after loading it, decode only the bytes read by `readSync` in the log tail, language signal `0` is no longer English, the summary says Direct when the system-proxy switch is off, dev-mode `--modem-worker` self-launch arguments, verify the koffi cache by content hash, and handle the just-created empty worker lock window.
- Retains all v2.2.2 / v2.2.1 / v2.2.0 features: SIP 401/407 multi-algorithm authentication, XP SP2+ x86, Vista SP2+ x64, NoNode x64 variant, automatic language switching, com0com reuse, early-media DTMF, three network-path switches, T.38 fax and update check. See [v2.2.3 release notes](dmodem-ts-installer/docs/RELEASE-NOTES-v2.2.3.en.md) and [CHANGELOG.md](CHANGELOG.md).

## What is in this repository?

| Path | Contents |
|---|---|
| [`dmodem-ts-installer/`](dmodem-ts-installer/) | TypeScript installer, control panel, NoNode launcher, tests, build scripts, icons, `payload/dmodemd.exe`, vendor com2com files |
| [`dmodem-official/`](dmodem-official/) | D-Modem upstream C++ source snapshot with local changes (no `.git`, no non-free `dsp/test` binaries) |
| [`patches/`](patches/) | Exact C++ patches against upstream and local change notes |
| [`docs/`](docs/) | Release notes, build instructions, screenshots |
| [`licenses/`](licenses/), [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md), [`LICENSE`](LICENSE) | Licence texts and third-party notices |

## Licence

- **D-Modem-WinGUI (TypeScript) and the D-Modem main program: AGPL-3.0-only** — see [`LICENSE`](LICENSE). Upstream D-Modem also offers a commercial licence; this release uses the AGPL option.
- **Node Legacy**: BSD-3-Clause (Copyright 2024-2026 Alexander Frick); its Node.js runtime is MIT with full bundled third-party notices ([`licenses/Node.js-LICENSE.txt`](licenses/Node.js-LICENSE.txt)).
- **Koffi**: MIT. **com0com**: GPL-2.0-or-later, redistributed unmodified as a separate program (driver + setupc.exe / setup.dll); keep its licence and source-offer obligations.
- Build-only tools are listed in [`licenses/build-tools/`](licenses/build-tools/). Read [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md) before redistributing binaries.

## Known limitations

- No installation or SIP/RTP/T.38 calls were run on real Windows XP / Vista / 7 machines; compatibility is based on source review, PE import audits and verification on a Windows 11 x64 host. Real-machine validation is still needed.
- No commercial Authenticode signing; SmartScreen may warn about an unknown publisher. Please verify the SHA-256. Update checks only notify and open the download page; they never install silently.
- V8 code cache in the x64/x86 SEA means rebuilds from identical source may produce different SHA-256; use the hashes above.

## Credits

- [D-Modem](https://github.com/D-Modem/D-Modem) — upstream V.92 softmodem, dmodemd and docs (D-Modem Authors, AGPL-3.0-only).
- [Node Legacy](https://github.com/Alex313031/node-legacy) — Alexander Frick’s legacy-Windows Node.js builds/patches.
- [Koffi](https://koffi.dev/) — Niels Martignène’s Node.js FFI.
- [com0com](https://sourceforge.net/projects/com0com/) — Vyacheslav Frolov’s virtual serial driver.

*This repository is a Windows installer/control-panel wrapper for D-Modem, not the upstream D-Modem repository.*
