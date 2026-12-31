# D-Modem-WinGUI installer / control panel (v2.2.4)

This directory is the TypeScript source of **D-Modem-WinGUI v2.2.4**: the Windows setup wizard,
control panel and launcher for the open-source D-Modem V.92 softmodem.

- Repository overview: [README.md](../README.md) · [English](../README.en.md)
- v2.2.4 UI fix and deep audit report: [01-UI漏洞修复与深度审查报告.md](../docs/v2.2.4/01-UI漏洞修复与深度审查报告.md)
- v2.2.0 implementation report: [02-代码实现报告.md](../docs/v2.2.0/02-代码实现报告.md)
- Licence: AGPL-3.0-only — see [LICENSE](LICENSE) and [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)

## Three build targets

`npm run build` builds all three (or set `DMODEM_TARGETS=x64`, `x86` or `nonode`):

| dist file | contents | requirements |
|---|---|---|
| `D-Modem-Setup-x64.exe` | Node Legacy v24.24.0 win-x64 SEA, dmodemd x64, koffi x64, com0com 3.0.0.0 WHCP x64 (9 files) | Windows Vista SP2+ x64 |
| `D-Modem-Setup-x86.exe` | Node Legacy v24.24.0 win-x86 SEA, dmodemd x86 (XP, subsystem 5.01), koffi XP rebuild, com0com 3.0.0.0 i386 CyberCircuits (7 files) | Windows XP SP2+ x86 (also later 32-bit Windows; refuses WOW64 on 64-bit Windows) |
| `D-Modem-Setup-NoNode-x64.exe` | native x64 C++ launcher (`launcher/nonode-launcher.cpp`), same JS assets and x64 payloads, no Node runtime | Windows Vista SP2+ x64 + an installed Node.js 20.12+ |

Quick commands (Node >= 24; put Node Legacy v24.24.0 node.exe in `out/node-legacy/x64/...` and
`out/node-legacy/x86/...`, or use `DMODEM_NODE_EXE` / `DMODEM_NODE_X86_EXE`; for the NoNode launcher
a w64devkit x64 g++/windres is needed, override with `DMODEM_GXX`):

```powershell
npm ci
npm run typecheck
npm test
npm run build
```

- 20 `.ts` files / ~7,004 lines in `src` (including the generated `i18n-catalog.ts` and the new
  `winver.ts`, `legacy-probes.ts`, `runtime.ts`).
- 4 `.mjs` test files / 56 tests.
- The build validates every payload's byte count and SHA-256 (dmodemd x64/x86, koffi XP rebuild,
  both com2com manifests) and writes `dist/build-info.json`, `build-info-x86.json`,
  `build-info-nonode.json` and `build-info-all.json`.
- `src/i18n.ts` now also accepts registry LCIDs (2052/1028/3076/4100/5124 → zh, others → en) and the
  registry locale / Intl fallback; empty/unavailable → English.
- `src/legacy-probes.ts` contains the PowerShell 2.0-compatible WMI/registry probes used on
  XP / Vista / 7 and all x86 builds.
