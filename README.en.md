# D-Modem-WinGUI Installer and Control Panel · v2.2.2

> **v2.2.2** (2026-12-29): source review, three final installers and authoritative hashes are complete (see [02 code review and final hashes](docs/v2.2.2/02-代码审查与最终哈希报告.md), Chinese); 60008 and GitHub `v2.2.2` publication is handled by the next deployment step. Published v2.2.1 facts: [04 release report](docs/v2.2.1/04-发布上传报告.md) (Chinese).
> Public repository: <https://github.com/Polite857/D-Modem-WinGUI> · [中文 README](README.md) · [GitHub update / release guide](docs/GitHub-更新与发布指南.md) (Chinese)
> Review findings, fixes and authoritative hashes: [v2.2.2 code review report](docs/v2.2.2/02-代码审查与最终哈希报告.md) (Chinese); v2.2.1 / v2.2.0 history: [v2.2.1 implementation report](docs/v2.2.1/02-代码实现报告.md) and [v2.2.0 implementation report](docs/v2.2.0/02-代码实现报告.md).

## 1. Three distributions (exact names; the old D-Modem-Setup.exe is not a v2.2.2 release name)

| File | Size (bytes) | SHA-256 | System requirements / conditions |
|---|---:|---|---|
| `D-Modem-Setup-x64.exe` | 102,085,632 | `e6c26cc385cebb0ed6baba0dbb8dbbb64cbb5b905af82297e0953d0be1dab17b` | **Windows Vista SP2 or later, x64** (Vista SP2 / 7 / 8 / 8.1 / 10 / 11, 6.0.6002+). Bundled Node Legacy v24.24.0 win-x64 SEA. |
| `D-Modem-Setup-x86.exe` | 101,997,056 | `00de4f68ca1500ee7d5843be43344b307721a7ba650cc6057db763735108784f` | **Windows XP SP2 or later, x86** (5.1.2600 SP2/SP3 and later 32-bit Windows). Bundled Node Legacy v24.24.0 win-x86 SEA, com0com 3.0.0.0 i386 (CyberCircuits-signed), XP-compatible koffi.node, 32-bit dmodemd.exe. |
| `D-Modem-Setup-NoNode-x64.exe` | 7,794,176 | `b6c9e6d8c6d01fa1775811dbeab111bdcca1cd016bcbd58900c3120ddba60a0d` | **Windows Vista SP2 or later, x64**, with **Node.js 20.12+ already installed** — a native x64 launcher that bundles no Node.js. |

- `npm run build` writes the three EXEs to `dmodem-ts-installer/dist/` (never commit them to the source tree).
- The hashes are from the final v2.2.2 `npm ci` + `npm run build` (builtAt UTC: x64 `2026-12-29T01:35:16.058Z`, x86 `2026-12-29T01:35:24.269Z`, NoNode `2026-12-29T01:35:27.189Z`); do not rebuild (SEA V8 code cache changes hashes).
- Local `dist/dmodem.json` was regenerated for v2.2.2 (releaseDate `2026-12-29 09:35`, 2,639 B, SHA-256 `b826330d03a0d2ca4db69085d74bbbb218b5daef788ce6a758b5ba4171996665`) with the top-level `downloadUrl/size/sha256` and the three-artifact `downloads` array; 60008 publication is verified by the deployment step.
- `dist/build-info.json` (x64), `build-info-x86.json`, `build-info-nonode.json` and `build-info-all.json` record builtAt, engine/template hashes and the SHA-256 of every embedded payload.

### How the distributions differ

- **x64**: Node Legacy v24.24.0 x64 SEA. Windows 8+ behaves as in v2.1.1 except the version and automatic language. On Vista SP2 / 7 the probes use the PowerShell 2.0-compatible branch (Get-WmiObject, registry, hand-written JSON), pnputil uses the old `-i -a` syntax, the modem driver key is read from the registry and the device restart falls back to WMI.
- **x86**: 32-bit dmodemd.exe rebuilt with w64devkit i686 from the dmodem-official source (PE subsystem 5.01, import audit shows no Vista+ APIs); koffi.node rebuilt from Koffi 3.5.1 source for XP (no Vista+ imports, no static NODE.EXE import); com0com i386 signed payload (7 files; the three INFs share com0com.cat). Windows XP has no pnputil / DriverStore: the installer runs `setupc.exe install` + `setupc.exe update` and temporarily sets `SuppressNewHWUI`. **The x86 build refuses to run on 64-bit Windows under WOW64** and points to the x64 builds (an i386 kernel driver cannot be used there).
- **NoNode x64**: no Node runtime is bundled. A native C++ x64 launcher unpacks the embedded main.cjs, dmodemd.exe, koffi.node, com0com x64 and tutorial bitmaps to `%LOCALAPPDATA%\D-Modem\hosted\2.2.0-b27cf9c245de\` and runs them with an external Node.js found in this order: `DMODEM_NODE_EXE` → `node.exe` on `PATH` → `%ProgramFiles%\nodejs\node.exe` → `%ProgramFiles(x86)%\nodejs\node.exe` → `%LOCALAPPDATA%\Programs\nodejs\node.exe`. Versions below 20.12 are rejected with a message (it needs `node:sea`). The installed D-Modem.exe is the launcher itself; worker, update check and port probe re-enter it through `DMODEM_APP_EXE`.

## 2. What is new in v2.2.2

- **WinGUI startup freeze regression fix**: v2.2.1 replaced the message loop with `PeekMessageW` + `WaitMessage`, but `WaitMessage` does not synthesize `WM_TIMER` / `WM_PAINT` on an idle queue, stopping the 250 ms update-check poll timer and repaints so the button stayed on "Checking for updates..." forever. v2.2.2 restores blocking `GetMessageW` with direct JS dispatch and capture-based `SetWindowPos` dragging (never returning to `DispatchMessageW` Koffi reentrancy); nested modal dialogs no longer spin on `WM_APP+1`.
- **Resource and quality fixes**: paired `WSACleanup` with `WSAStartup` in speaker monitoring, cleanup of the update-check child process and temp result file on window destroy, dev-mode `--check-update` self-launch arguments, full PATH `node.exe` enumeration in the NoNode launcher, XP administrator wording, duplicate text and unused Win32 bindings.
- Version synchronized to 2.2.2 across source, generated user guides, tests, documentation and `dmodem.json`.

### What was new in v2.2.1 (history)

- **SIP 401/407 multi-algorithm authentication fix**: libre v4.12.0 `sip/auth.c` aborted the whole challenge list with `ENOSYS` when any `WWW-Authenticate` used an unsupported algorithm (e.g. `SHA-512-256`), so INVITE only got an ACK and was never retried with `Authorization`. `cmake/libre-sip-auth-multi-challenge.patch` skips unsupported algorithms, picks the strongest supported one (SHA-256, else MD5), and emits exactly one `Authorization` per realm. REGISTER, INVITE and MD5 fallback verified against a local simulated 401 UAS.
- **WinGUI drag hang/crash fix**: the message loop used `DispatchMessageW` into a Koffi JS WndProc callback and `DefWindowProcW` entered a nested modal move/size loop on `WM_NCLBUTTONDOWN`; a single drag was measured at 4 nested Koffi callback levels / 79 nested WndProc calls. It now uses `PeekMessageW` + direct JS dispatch, capture-based `SetWindowPos` for move/size, and deferred nested modal dialogs; measured drag reentrancy is 0 and 20 consecutive panel drags completed without hangs.
- Rebuilt x64 and x86 `dmodemd.exe` payloads (x64 4,281,344 B / `54e58599…`; x86 3,943,424 B / `e65083dd…`) with synchronized hash checks in `scripts/build.mjs` and `src/core.ts`.
- All v2.2.0 changes are retained (below).

### What was new in v2.2.0 (history)

- **Windows XP SP2+ x86 support** with the complete 32-bit payload set above.
- **Windows Vista SP2+ x64 support**: the x64 gate is 6.0.6002; the com2com / network probes for Vista and 7 are PowerShell 2.0-compatible (Get-WmiObject / registry / hand-written JSON; no ConvertTo-Json, [ordered], Get-CimInstance, Get-PnpDevice, Get-NetAdapter).
- **No-Node x64 variant** D-Modem-Setup-NoNode-x64.exe (native launcher + external Node.js detection).
- **English by default, automatically following the system language**: DMODEM_LANG → `%LOCALAPPDATA%\D-Modem\ui-lang.txt` → Windows locale (registry Locale / InstallLanguage / Default LCID, then Intl.DateTimeFormat). Chinese locales (zh-CN, zh-TW, zh-HK, zh-SG, zh-MO and Chinese LCIDs 2052/1028/3076/4100/5124 …) → Simplified Chinese; every other non-empty language (en, fr, de, ja …) → English; empty / unavailable → English. The manual English / 中文 button and DMODEM_LANG still take priority.
- **Windows XP without PowerShell**: the desktop shortcut falls back to cscript.exe (VBScript), the COM-port list falls back to `reg.exe` reading SERIALCOMM, and the dependency check now warns (instead of failing) and points to Windows PowerShell 2.0 (KB968930). com2com / network probes and automatic modem binding still need PowerShell 2.0; local TCP mode works without it.
- **com2com on XP**: `setupc.exe install PortName=COM# PortName=COM#` + `setupc.exe update`; the probe checks `System32\drivers\com0com.sys` + the service instead of the DriverStore; SuppressNewHWUI is set and restored.
- The default update **download URL is now `D-Modem-Setup-x64.exe`**; dmodem.json accepts an optional `downloads` array (the old single-URL fields stay).
- All v2.1.1 features are kept (manual English / 中文, DMODEM_LANG, com0com reuse, early-media DTMF, the three network-path switches, T.38 fax, update check, engine display).

## 3. Verification on this machine

```
npm ci            -> added 23 packages, 0 vulnerabilities (npm warns esbuild/koffi install scripts are not approved; typecheck/test/build still work)
npm run typecheck -> pass (0 errors)
npm test          -> tests 56, pass 56, fail 0 (v2.2.2 version assertions synchronized)
npm run build     -> x64 102,085,632 B; x86 101,997,056 B; NoNode-x64 7,794,176 B
UI timer smoke    -> installer update button recovers on success and 20 s timeout paths, Next navigates; panel v2.2.2 shows "up to date", responsive=True / hung=False
artifact smoke    -> x64/NoNode --check-update ok=true current=2.2.2; x64 --install-cli writes v2.2.2 guides; NoNode --panel title "D-Modem 控制面板 v2.2.2"; x86 WOW64 gate exit=1
```

- builtAt (UTC): x64 `2026-12-29T01:35:16.058Z`; x86 `2026-12-29T01:35:24.269Z`; NoNode `2026-12-29T01:35:27.189Z`.
- Embedded: dmodemd x64 `54e58599…` (4,281,344 B), dmodemd x86 `e65083dd…` (3,943,424 B), koffi x64 `196305a9…` (1,520,640 B), koffi XP `55f962c7…` (2,836,554 B).
- The legacy probe scripts were run on this host's Windows PowerShell 5.1 and returned parseable JSON with the same shape; a static test asserts they do not use PowerShell 3+ cmdlets/syntax.
- **No** real Windows XP / Vista / 7 machine was used for installation, driver loading, SIP or audio; see the report and §8.

## 4. Quick start

1. Pick one of the three files for your system (do not mix 32/64-bit) and check its SHA-256.
2. Windows 8+ x64: run `D-Modem-Setup-x64.exe`. Vista SP2 / 7 x64 and XP SP2+ x86 use the matching SEA build; an x64 user who already has Node.js 20.12+ may use `D-Modem-Setup-NoNode-x64.exe`.
3. com2com mode on XP needs an administrator account and Windows PowerShell 2.0 (KB968930). Without PowerShell choose local TCP — install and run still work (the shortcut is created with cscript.exe; com2com / network probes are unavailable).
4. The default DTE mode is com2com (virtual serial pair); local TCP or an existing COM port can be selected instead. Open the desktop D-Modem control panel and click One-Click Start D-Modem.
5. The installed guides are `使用说明.txt` and `使用说明-English.txt` (the files with the same names here are working copies).

## 5. Configuration and logs (config.env)

| Key | Default / meaning |
|---|---|
| `SIP_LOGIN` | `user:password@registrar:port` (plain SIP password; log output is redacted) |
| `SIP_PORT` / `SIP_JITTER` / `SIP_TCP` | 5060 / 200 (20–1000) / no |
| `SIP_T38` / `SIP_RED` / `DSP_V91_K` | yes / 2 (0–3) / empty |
| `NET_USE_SYSTEM_PROXY` / `NET_ALLOW_PPP` / `NET_ALLOW_VPN` | no / no / no (all off = forced direct) |
| `FAX_ENABLED` | legacy field, not read by dmodemd; T.38 is `SIP_T38` |
| `DTE_MODE` / `DTE_ADDRESS` | com2com / — (`com` / `tcp` also) |
| `COM2COM_PEER_PORT` | peer (modem / terminal side) COM port |
| `COUNTRY` / `LOG_LEVEL` / `INSTANCE_NAME` | USA / 1 / `dmodemts<8 hex>` |

Logs: `logs\dmodemd.log`, `logs\install.log`, `logs\update-check.log`; live status: `runtime\live-status.json`; language file: `%LOCALAPPDATA%\D-Modem\ui-lang.txt`.

## 6. Source, licences and building

- **TypeScript source: 20 .ts files** in `dmodem-ts-installer/src` (includes the generated `i18n-catalog.ts` and v2.2.0's winver.ts, legacy-probes.ts, runtime.ts; v2.2.1 changed ui.ts, win32.ts, core.ts, version.ts). Tests: 4 .mjs files, 56 cases.
- **Licences**: installer/control panel and the D-Modem main program AGPL-3.0-only; Node Legacy BSD-3-Clause (Node.js MIT); Koffi MIT (official x64 prebuilt + XP rebuild); com0com is a separate GPL-2.0-or-later program (x64 WHCP 9 files; x86 i386 CyberCircuits 7 files sharing com0com.cat, with the GPL text and SOURCE-OFFER). See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) and [CHANGELOG.md](CHANGELOG.md).
- **Build** (`E:\DSH\dmodem-ts-installer`): Node ≥ 24 (host v26.14.0); `npm ci` → `npm run typecheck` → `npm test` → `npm run build`. Needs:
  - `out/node-legacy/x64/node-v24.24.0-win-x64/node.exe` (override: `DMODEM_NODE_EXE`)
  - `out/node-legacy/x86/node-v24.24.0-win-x86/node.exe` (override: `DMODEM_NODE_X86_EXE`)
  - `payload/dmodemd.exe` (x64 `54e58599…`), `payload/dmodemd-x86.exe` (x86 `e65083dd…`), `vendor/koffi-xp/koffi.node` (`55f9…`), `vendor/com2com/payload/` (x64, 9) and `vendor/com2com/xp-i386/payload/` (7)
  - an x64 C++ compiler (w64devkit g++ / windres; override `DMODEM_GXX`) for `launcher/nonode-launcher.cpp`
  - `DMODEM_TARGETS=x64|x86|nonode` builds just one target; unset builds all three.
- C++ tree (`E:\DSH\dmodem-official`): besides the 12 v2.1.1 files, v2.2.0's XP x86 build changed `cmake/libre.cmake` (conditional qwave link, libre QOS declarations), added `cmake/qos-stubs.c`, `cmake/xp-socket-compat.h`, and changed `frontend/dmodemd/windows_dte.cpp` (runtime CancelIoEx lookup + CancelIo fallback, AI_NUMERICSERV), `frontend/dmodemd/portable.h` (inet_pton fallback) and `frontend/dmodemd/run_loop.cpp` (WINAPI console handler). v2.2.1 additionally registers `cmake/libre-sip-auth-multi-challenge.patch` in `cmake/libre.cmake` (see `LOCAL-CHANGES-v2.2.1.md`). The 32-bit build directory is `E:\DSH\build-win-x86`, with the wrapper toolchain in `E:\DSH\build-x86-wrapper` (not part of the public source tree).

## 7. Further reading

- v2.2.2 reports (Chinese): [01 UI fix report](docs/v2.2.2/01-UI漏洞修复报告.md) · [02 code review and final hashes](docs/v2.2.2/02-代码审查与最终哈希报告.md) · [release notes](../../dmodem-ts-installer/docs/RELEASE-NOTES-v2.2.2.en.md) / [中文](../../dmodem-ts-installer/docs/RELEASE-NOTES-v2.2.2.zh-CN.md)
- v2.2.1 reports (Chinese): [02 implementation and final hashes](docs/v2.2.1/02-代码实现报告.md) · [release notes](../../dmodem-ts-installer/docs/RELEASE-NOTES-v2.2.1.en.md) / [中文](../../dmodem-ts-installer/docs/RELEASE-NOTES-v2.2.1.zh-CN.md)
- v2.2.0 reports (Chinese): [01 compatibility research](docs/v2.2.0/01-兼容性调研报告.md) · [02 implementation](docs/v2.2.0/02-代码实现报告.md) · [03 code review and final hashes](docs/v2.2.0/03-代码审查报告.md) · [04 publishing](docs/v2.2.0/04-发布上传报告.md)
- [GitHub update and release guide](docs/GitHub-更新与发布指南.md) (Chinese) · [60008 v2.2.0 deployment record](../PBX/60008下载站-D-Modem-v2.2.0-XP-Vista-NoNode-2026-12-25.md) (Chinese) · [中文 README](README.md)

## 8. Known limitations / not verified on hardware

- **No real Windows XP SP2/SP3, Vista SP2 or Windows 7 machine was used** for installation, driver loading, SIP/RTP or T.38. The compatibility evidence is source + PE import audit + running the 32-bit SEA / 32-bit dmodemd / legacy scripts on this Windows 11 host, plus pure unit tests. A real machine must re-check XP com2com installation, driver load and automatic modem binding.
- XP `setupc install/update`, the SuppressNewHWUI toggle and the Add-Type modem binding (PS 2.0 / .NET 2.0) were not run on XP; on failure the completion page opens the illustrated tutorial.
- XP has no PowerShell by default; com2com and network probes need Windows PowerShell 2.0 (KB968930). Local TCP mode works without it, but there is no automatic com2com installation.
- The x86 build is deliberately rejected on 64-bit Windows (WOW64).
- The CyberCircuits signing certificate has expired; Windows XP x86 does not enforce kernel-mode driver signing (it can be installed), XP x64 is not supported, and Vista+ x64 keeps the WHCP-signed x64 payload.
- NoNode needs an external Node.js ≥20.12 (`node:sea`); tested with host v26.14.0 only. It does not ship Node.js licence texts (the user's own Node installation covers those).
- No commercial Authenticode signing; SmartScreen may warn. The update check only notifies and opens the download page.
- V8 code cache in the x64/x86 SEA makes the SHA-256 of two builds from the same source differ; only the hashes of the final post-`npm ci` build are recorded here.
- Per lead's instruction, full anonymous public downloads of the three ~100 MB installers were skipped to save bandwidth; gzip packages and decompressed SHA-256 were verified on host against local files, and GitHub Release asset digests match local and 60008 (see [04 release report](docs/v2.2.1/04-发布上传报告.md), Chinese).
- Upstream libre still does not implement `SHA-512-256` itself; a server offering only `SHA-512-256` (without SHA-256 or MD5) will still fail authentication (the live Asterisk offers SHA-256 and MD5 alongside it, so it is unaffected).
