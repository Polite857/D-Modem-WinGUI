# D-Modem-WinGUI third-party notices / 第三方组件许可

Version: v2.2.0 (2026-12-25)

D-Modem-WinGUI（TypeScript 安装向导、控制面板与启动器）以 **AGPL-3.0-only** 发布，
完整许可文本见 [`LICENSE`](LICENSE)（与 D-Modem 上游的 `COPYING` 相同）。
The TypeScript installer/control panel is licensed under **AGPL-3.0-only**; see [`LICENSE`](LICENSE).

捆绑或基于的组件如下。分发 v2.2.0 的三个发行文件（`D-Modem-Setup-x64.exe` / `D-Modem-Setup-x86.exe` / `D-Modem-Setup-NoNode-x64.exe`）时请保留本文件、`LICENSE` 与 `licenses/` 下的许可文本。

## Runtime components (shipped inside the v2.2.0 distributions: x64, x86 and the x64 NoNode launcher)

| Component | Version | License | Copyright / source |
|---|---|---|---|
| D-Modem / dmodemd | 1.0.0 (upstream commit `28debd2afd5eac734197754d182cc25387a81c49` + local v2.2.0 changes) — x64 `payload/dmodemd.exe` and the XP x86 rebuild `payload/dmodemd-x86.exe` | AGPL-3.0-only (or a commercial licence from the D-Modem Authors) | D-Modem Authors — https://github.com/D-Modem/D-Modem · `dmodem-official/LICENSING.md` |
| Node Legacy | 24.24.0 (win-x64 and win-x86; the NoNode x64 launcher embeds no Node runtime) | BSD-3-Clause (build/patches project) | Copyright (c) 2024-2026 Alexander Frick — https://github.com/Alex313031/node-legacy · `licenses/Node-Legacy-BSD-3-Clause.txt` |
| Node.js runtime inside Node Legacy | 24.24.0 (V8 13.6.233.17-node.66) | MIT + the bundled third-party notices | Copyright Node.js contributors — `licenses/Node.js-LICENSE.txt` (the complete Node.js LICENSE distribution file) |
| Koffi / @koromix/koffi-win32-x64 | 3.5.1 | MIT | Copyright (c) 2026 Niels Martignène — `licenses/Koffi-MIT.txt` |
| Koffi XP rebuild (`vendor/koffi-xp/koffi.node`) | 3.5.1 source rebuilt with i686-w64-mingw32-g++, `_WIN32_WINNT=0x0501` | MIT | Same Koffi 3.5.1 source, modified to run on Windows XP x86 (no Vista+ imports); see `vendor/koffi-xp/README.md` — SHA-256 `55f962c7c29b3b2621e63849c34e69d59090fcaed5144da7ae7aa8e61c1746fc` |
| com0com driver + setupc/setup.dll (x64 payload, 9 files) | 3.0.0.0 (Microsoft WHCP signed) | GPL-2.0-or-later | Copyright (c) Vyacheslav Frolov — `licenses/com0com-GPL-2.0.txt`, `licenses/com0com-v3.0.0-readme.txt`; source https://sourceforge.net/projects/com0com/files/com0com/3.0.0.0/ |
| com0com i386 payload for the x86 XP distribution (`vendor/com2com/xp-i386/payload/`, 7 files) | 3.0.0.0 i386, CyberCircuits SPC-signed (not WHQL) | GPL-2.0-or-later | Copyright (c) Vyacheslav Frolov — `vendor/com2com/xp-i386/LICENSE-GPL-2.0.txt`, `SOURCE-OFFER.txt`, `vendor/com2com/xp-i386/SOURCES.md`; source package `com0com-3.0.0.0.zip` SHA-256 `6751e911f73980b23cc878a456eb99d1dc6d0603c11c1d3ced109abe1c556380` |

### Notes

- **D-Modem**: the bundled `payload/dmodemd.exe` is built from the source snapshot in `dmodem-official/`.
  The upstream is dual-licensed (AGPL-3.0-only or commercial); this release uses the AGPL option.
  Local modifications relative to the upstream commit are listed in `dmodem-official/LOCAL-CHANGES-v2.1.1.md` and
  `dmodem-official/LOCAL-CHANGES-v2.2.0.md` (and the full snapshot is provided in this repository). Keep `COPYING` and `LICENSING.md` with the binary.
- **Node Legacy**: the Node Legacy build scripts/patches are BSD-3-Clause; the runtime itself is Node.js
  (MIT) and its full `LICENSE` file also contains the third-party license notices for V8, OpenSSL, zlib and others.
  Both texts are included. Source/build release: https://github.com/Alex313031/node-legacy/releases/tag/v24.24.0
- **Koffi**: MIT; the x64 native module is embedded in the x64 SEA distributions, and the XP-compatible rebuild is embedded in the x86 distribution (`vendor/koffi-xp/koffi.node`; source changes listed in `vendor/koffi-xp/README.md`). License text included.
- **com0com**: a separate, unmodified GPL-2.0-or-later program (signed binaries from the official distribution /
  Microsoft Update Catalog). It is an independent program placed on the same medium (an aggregate), not
  relicensed under the AGPL. Its own license, source-availability obligation and notices must be honoured
  when distributing. Files: x64 `vendor/com2com/payload/` (9 files, Microsoft WHCP signed) and x86 `vendor/com2com/xp-i386/payload/` (7 files, CyberCircuits signed, 3 INF share one `com0com.cat`); source: com0com 3.0.0.0 at SourceForge above. `vendor/com2com/SOURCES.md` and `vendor/com2com/xp-i386/SOURCES.md` record where the signed binaries came from.
- **NoNode x64 launcher**: our own AGPL-3.0-only C++ launcher (`launcher/nonode-launcher.cpp`) embeds the same main.cjs, dmodemd, Koffi, com0com x64 and tutorial bitmaps as RCDATA assets. It does not bundle Node.js; the user supplies Node.js 20.12+ under its own licence. No new third-party component is introduced by the launcher.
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
