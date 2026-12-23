# D-Modem-WinGUI third-party notices / 第三方组件许可

Version: v2.1.1 (2026-12-23)

D-Modem-WinGUI（TypeScript 安装向导、控制面板与启动器）以 **AGPL-3.0-only** 发布，
完整许可文本见 [`LICENSE`](LICENSE)（与 D-Modem 上游的 `COPYING` 相同）。
The TypeScript installer/control panel is licensed under **AGPL-3.0-only**; see [`LICENSE`](LICENSE).

捆绑或基于的组件如下。分发 `D-Modem-Setup.exe` 时请保留本文件、`LICENSE` 与 `licenses/` 下的许可文本。

## Runtime components (shipped inside D-Modem-Setup.exe)

| Component | Version | License | Copyright / source |
|---|---|---|---|
| D-Modem / dmodemd | 1.0.0 (upstream commit `28debd2afd5eac734197754d182cc25387a81c49` + local v2.1.1 changes) | AGPL-3.0-only (or a commercial licence from the D-Modem Authors) | D-Modem Authors — https://github.com/D-Modem/D-Modem · `dmodem-official/LICENSING.md` |
| Node Legacy | 24.24.0 (win-x64) | BSD-3-Clause (build/patches project) | Copyright (c) 2024-2026 Alexander Frick — https://github.com/Alex313031/node-legacy · `licenses/Node-Legacy-BSD-3-Clause.txt` |
| Node.js runtime inside Node Legacy | 24.24.0 (V8 13.6.233.17-node.66) | MIT + the bundled third-party notices | Copyright Node.js contributors — `licenses/Node.js-LICENSE.txt` (the complete Node.js LICENSE distribution file) |
| Koffi / @koromix/koffi-win32-x64 | 3.5.1 | MIT | Copyright (c) 2026 Niels Martignène — `licenses/Koffi-MIT.txt` |
| com0com driver + setupc/setup.dll | 3.0.0.0 (Microsoft WHCP signed) | GPL-2.0-or-later | Copyright (c) Vyacheslav Frolov — `licenses/com0com-GPL-2.0.txt`, `licenses/com0com-v3.0.0-readme.txt`; source https://sourceforge.net/projects/com0com/files/com0com/3.0.0.0/ |

### Notes

- **D-Modem**: the bundled `payload/dmodemd.exe` is built from the source snapshot in `dmodem-official/`.
  The upstream is dual-licensed (AGPL-3.0-only or commercial); this release uses the AGPL option.
  Local modifications relative to the upstream commit are listed in `dmodem-official/LOCAL-CHANGES-v2.1.1.md`
  (and the full snapshot is provided in this repository). Keep `COPYING` and `LICENSING.md` with the binary.
- **Node Legacy**: the Node Legacy build scripts/patches are BSD-3-Clause; the runtime itself is Node.js
  (MIT) and its full `LICENSE` file also contains the third-party license notices for V8, OpenSSL, zlib and others.
  Both texts are included. Source/build release: https://github.com/Alex313031/node-legacy/releases/tag/v24.24.0
- **Koffi**: MIT; the native module is embedded in the single-file executable. License text included.
- **com0com**: a separate, unmodified GPL-2.0-or-later program (signed binaries from the official distribution /
  Microsoft Update Catalog). It is an independent program placed on the same medium (an aggregate), not
  relicensed under the AGPL. Its own license, source-availability obligation and notices must be honoured
  when distributing. Files: `vendor/com2com/payload/` (9 files); source: com0com 3.0.0.0 at SourceForge above.
  `vendor/com2com/SOURCES.md` records where the signed binaries came from.
- **Build-only tools (not bundled with the installer):** TypeScript 7.1.2 (Apache-2.0), esbuild 0.28.2 (MIT),
  postject 1.0.0-alpha.6 (MIT), rcedit 5.0.2 (MIT), resedit 3.1.1 (MIT), pe-library 2.0.3 (MIT),
  @types/node 26.6.12 (MIT). License copies are in `licenses/build-tools/`.
- **dmodemd third-party components**: the upstream D-Modem `LICENSING.md` covers them (libre BSD-3-Clause,
  Mbed TLS Apache-2.0 or GPL-2.0-or-later, libusb LGPL-2.1-or-later for the statically linked Windows
  build, etc.). Please read and keep `dmodem-official/LICENSING.md` with any redistribution.

## License texts in this repository

- [`LICENSE`](LICENSE) — GNU AGPL v3 only (D-Modem-WinGUI / D-Modem).
- [`licenses/Node-Legacy-BSD-3-Clause.txt`](licenses/Node-Legacy-BSD-3-Clause.txt)
- [`licenses/Node.js-LICENSE.txt`](licenses/Node.js-LICENSE.txt)
- [`licenses/Koffi-MIT.txt`](licenses/Koffi-MIT.txt)
- [`licenses/com0com-GPL-2.0.txt`](licenses/com0com-GPL-2.0.txt) + [`licenses/com0com-v3.0.0-readme.txt`](licenses/com0com-v3.0.0-readme.txt)
- [`licenses/build-tools/`](licenses/build-tools/) — licenses of build-time-only dev dependencies.
- `dmodem-official/COPYING` and `dmodem-official/LICENSING.md` — upstream D-Modem license files.
