# D-Modem-WinGUI installer / control panel

This directory is the TypeScript source of **D-Modem-WinGUI v2.1.1**: the Windows setup wizard,
control panel and launcher for the open-source D-Modem V.92 softmodem.

- Repository overview: [`../README.md`](../README.md) · [English](../README.en.md)
- Build instructions: [`../docs/BUILDING.md`](../docs/BUILDING.md)
- Release notes: [`../docs/RELEASE-NOTES-v2.1.1.zh-CN.md`](../docs/RELEASE-NOTES-v2.1.1.zh-CN.md)
- Licence: AGPL-3.0-only — see [`LICENSE`](LICENSE) and [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md)

Quick commands (Node >= 24; put the Node Legacy v24.24.0 node.exe under
`out/node-legacy/x64/node-v24.24.0-win-x64/node.exe` first):

```powershell
npm install
npm run typecheck
npm test
npm run build
```

`src/*.ts` is 17 files / 6,791 lines (6,079 code lines after blank and comment-only lines).
`tests/*.test.mjs` is 4 files / 859 lines and runs 48 tests.

(In the original authoring workspace the documentation also lives at `E:\DSH\MDs\D-Modem\`.)
