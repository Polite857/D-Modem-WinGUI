# 第十一轮（正式发布）：D-Modem v2.1.1 — Node Legacy / English / Windows 8+

- 日期：2026-12-23（Asia/Shanghai）
- 状态：**已发布并部署到 60008**。`releaseDate` = 2026-12-23 19:33；部署脚本 19:34:14 完成（`soft` 备份时间戳 20261223-193414）。
- 项目：`E:\DSH\dmodem-ts-installer`（安装器/控制面板，TypeScript）、`E:\DSH\dmodem-official`（D-Modem 本体，C++）。
- 依据：[第九轮 v2.1.1 开发中交接](第九轮-v2.1.1-开发中交接.md)、[第十轮 TypeScript + C++ 静态深度审查](第十轮-v2.1.1-静态深度审查-TS-C++.md)。上一版 v2.1.0 报告：[第八轮](第八轮-v2.1.0-com0com复用-早期媒体DTMF-引擎评估.md)。

## 0. 交付物（最终线上事实）

| 文件 | 大小 | SHA-256 |
|---|---:|---|
| `dist\D-Modem-Setup.exe`（60008 同名下载） | 101,905,920 B | `b51464c6e38483a3ad24f4e9f0e0f6bbd7a2aaed241567b0aea24f26373fd087` |
| `dist\dmodem.json`（60008 `/download/dmodem.json`） | 1,626 B | `02ead58d2700fa2c7edebf04ebf0b8ef783a5a6a353c642aba773dc2e7659943` |
| 60008 `soft.html` | 8,890 B | `fb8eed04424ba7ffbc893fa4728654308bdf1760f743df8effb6d47d0bb7f6b0` |
| `payload\dmodemd.exe`（strip 后） | 4,184,576 B | `e42e255d8cac7808c198d9903b470332c4b71c2381152470fda6f8f5a7b57427` |
| `dist\build-info.json`（文档副本 `MDs\D-Modem\build-info.json`） | 2,572 B | `4162fd110372481930512d0cb71d2eda02943728c077a2b256926e4455983e37` |
| `out\v211\D-Modem-Setup.exe.v211.gz`（上传用） | 38,912,989 B | `b2990e6974f0ca84e88a47fc51711b56ceacbf1ff879b71866523715b154a0f3` |
| `out\v211\install-v211.sh`（实际执行） | 2,429 B | `558f35e689f4ac2c4e401f2e5cf2129ecd08e924066076ceaad95c8903031d71` |

- `build-info.json`：`version 2.1.1`、`builtAt 2026-12-23T11:30:45.736Z`（19:30:45 CST）、`sha256` 与表中一致；FileVersion/ProductVersion 2.1.1、ProductName D-Modem-WinGUI、LegalCopyright `D-Modem 2.1.1 · AGPL-3.0-only`。
- 引擎：Node Legacy 24.24.0（`engine.templateSha256 a00da9b0…`，postject 1.0.0-alpha.6）；内嵌 koffi 3.5.1（1,520,640 B，sha `196305a9…`）；com2com 3.0.0.0（9 文件，234,977 B，文件哈希未变）。
- 手册：`使用说明.txt` 11,599 B（SHA `c01ea2c9…`）、`使用说明-English.txt` 6,951 B（SHA `8abcca1f…`），从最终 smoke-install 复制到 `MDs\D-Modem\`。
- dmodem.json：schema 1 / product `D-Modem-WinGUI` / version 2.1.1 / releaseDate `2026-12-23 19:33` / 6 条 changelog / size 101905920 / sha256 同上 / downloadUrl 不变。
- 补充：`out\v211\dmodem-official-local.patch`（49,530 B）是相对上游 `28debd2` 的 C++ 本地累计改动；已复制进 GitHub 上传包 `patches/`。

## 1. 用户决定：v2.1.1 不提供 Windows 7 支持（兼容性 Windows 8 以上）

第十轮 §3 的“中-3”给出两个选项（回退 OS 门槛或另写 Win7 探测）。用户在本轮明确决定：**当前版本暂时不提供 Win7 支持，兼容性为 Windows 8 以上；Win7 等下次有机会再做。** 据此把门槛从 Win7 SP1 回退到 Windows 8，不再改网络/ com2com 探测脚本。

### 1.1 改动（`src/core.ts`）

- 新增纯函数（可单测）：
  - `windowsReleaseSupported(release)`：`major > 6 || (major === 6 && buildNumber >= 9200)`。
  - `windowsReleaseName(release)`：Windows 11（build>=22000）/ Windows 10 / Windows 8 / 8.1 / Windows 7（仅名称映射）。
- `detectDependencies()` 的 `winOk` 改为 `process.platform === 'win32' && windowsReleaseSupported(release)`。
- 失败文案改为 `需要 Windows 8 / 10 / 11 x64（当前 …）` / `Requires Windows 8 / 10 / 11 x64 (currently …)`；通过时显示 `Windows 8 / 8.1`。
- `buildReadme()` / `buildReadmeEn()` 的 v2.1.1 支持范围同步为 “64 位 Windows 8 / 8.1 / 10 / 11”，并写明 Win7 / XP 本届不支持及原因；不再出现“当前 OS 门槛 Win7 SP1”之类旧说法。
- 未改 `win32.ts` 的 optional DPI 回退、未改 netpath/com2com 探测（Win8+ 命令本来就适用于所有受支持系统）。

### 1.2 测试

`tests/core.test.mjs` 新增 1 条测试：`5.1.2600`/`6.0.6002`/`6.1.7600`/`6.1.7601` → false；`6.2.9200`/`6.3.9600`/`10.0.10240`/`10.0.19045`/`10.0.22631` → true；名称映射 6.2/6.3 → `Windows 8 / 8.1`、10.0.19045 → `Windows 10`、10.0.22000 → `Windows 11`、6.1 → `Windows 7`。README 测试改为断言英文/中文手册的新支持范围句，不再断言旧 `Windows XP is not supported` 句。总测试数 47 → **48**。

### 1.3 废弃的构建（不要发布）

- `out\v211\win7-test\D-Modem-Setup.exe`：bd236372…（101,903,360 B，18:30 的 Win7 门槛测试构建）— **测试构建，已废弃**。
- `out\v211\final-candidate\D-Modem-Setup.exe`：5fd35793…（101,902,848 B，18:16 的 Win10/11 候选）— 不含后续改动，**不是发布物**。
- 最终唯一发布物是 `dist\D-Modem-Setup.exe`：**b51464c6…**（101,905,920 B）。旧 v2.1.0 不在 dist 内，备份在 60008（见 §4）。
- Win7 真机测试经过与未取得完整结论的说明保留在第九轮交接 §2；本轮不再引用它作为支持声明。

## 2. v2.1.1 内容（第九、十轮已完成，本轮定稿）

- **Node Legacy v24.24.0**：内置 JS 引擎由 Node v26 SEA 改为 Node Legacy v24.24.0 SEA（x64，esbuild→rcedit→`--experimental-sea-config`→postject NODE_SEA_BLOB）；仍内嵌 koffi / dmodemd / com2com。构建脚本 `scripts/build.mjs` 记录 engine/template hash；engine.ts 展示内置 Node Legacy 与外部 Node.js / Bun（只读，不替换当前进程）。
- **产品更名 D-Modem-WinGUI + English**：安装向导、控制面板、更新提示、运行状态的英文；顶栏语言按钮 `English / 中文`，写 `%LOCALAPPDATA%\D-Modem\ui-lang.txt`（重开窗口生效），`DMODEM_LANG=en|zh` 优先；新增 `使用说明-English.txt`；`setDisplayText` 翻译报告/完成摘要；动态文本 auto-fit；英文标点归一化与 `keepBoundarySpace()`。
- **控制面板**：高度 1264→1074；语言按钮（J.lang）、JavaScript 启动方式行（J.engineLabel）/检测外部 JS 引擎按钮（J.engineRefresh）；ID 段冲突修复用 500+；启动探测分阶段。
- **第十轮修复**：中-1 `sip_modem.cpp write_live_status()` 节流（body 对比 + 500 ms；实际写入仍带新 `ts`）；中-2 英文拼接边界空格（+2 i18n/update 测试）；中-3 由本轮 §1 决定关闭；L1 控件 ID 冲突、L2 com2com 全绿判定、L3 网络探测错误显示、L4 非 zh/en locale 回退英文、L5 update 先 content-length/按字节 512 KB 上限、L6 `configured=false` 保留、L7 SystemRoot 路径、L8 英文化文件夹/快捷方式描述、L9 COM 端口正则 /i、L10 重复注释清理。
- 上述与 v2.1.0 的 com0com 复用、sendonly 早期媒体 DTMF、监听按键音、逗号/连字符停顿、网络路径三开关、系统调制解调器绑定、T.38 传真等构成本版的完整基线。

## 3. 最终构建与验证（本轮实测）

```
npm run typecheck → 通过
npm test          → tests 48, pass 48, fail 0
                    30 core + 7 i18n + 2 engine + 9 update
npm run build     → D-Modem-Setup.exe 101,905,920 B; sha b51464c6e38483a3ad24f4e9f0e0f6bbd7a2aaed241567b0aea24f26373fd087;
                    builtAt 2026-12-23T11:30:45.736Z; subsystem 3; icons 7; FileVersion 2.1.1
```

- `--install-cli out\v211\install-plan.json out\v211\install-result.json` → exit 0，`ok:true`；在 `out\v211\smoke-install` 落盘 `D-Modem.exe` sha `b51464c6…`（= dist exe）、`dmodemd.exe` sha `e42e255d…`；`使用说明.txt` 11,599 B、`使用说明-English.txt` 6,951 B 都在。
- 面板 smoke（`smoke-install\D-Modem.exe --panel`）：
  - `DMODEM_LANG=en`：标题 `D-Modem Control Panel v2.1.1`，responding=True；控件 130 = `JavaScript launch mode: built-in Node Legacy v24.24.0 (x64) (fallback engine) · External engines: Node.js v26.14.0`；控件 132 语言按钮 `中文`。截图 `out\v211\final-en-panel.png`。
  - `DMODEM_LANG=zh`：标题 `D-Modem 控制面板 v2.1.1`，responding=True；控件 130 = `JavaScript 启动方式：内置 Node Legacy v24.24.0 (x64)（保底引擎） · 外部引擎：Node.js v26.14.0`；右上显示 `v2.1.1 · 已是最新`。截图 `out\v211\final-zh-panel.png`。
- 部署前（仍为 v2.1.0 元数据）新 exe `--check-update` → ok:true / current 2.1.1 / latest 2.1.0 / updateAvailable:false（预期）。输出 `out\v211\check-before-deploy.json`。
- 部署后：新 v2.1.1 → ok:true / latest 2.1.1 / updateAvailable:false / 6 changelog（`check-after.json`）；旧 v2.1.0 exe（`out\v210\smoke-install\D-Modem.exe`，sha de28…）→ ok:true / current 2.1.0 / latest 2.1.1 / updateAvailable:**true**（`check-from-v210.json`）。
- 公网验证：dmodem.json 1,626 B / SHA 一致；soft.html 8,890 B / SHA 一致并含 2.1.1；匿名完整下载 101,905,920 B / SHA 一致。宿主三件与本地相同；`pbx-nginx` active；未 reload nginx。
- 本轮没有在最终 build 重跑英文安装向导逐页 walk（第九轮曾在 61ee 构建上逐页验证）；没有再次跑 e2e（payload e42e… 与第十轮相同，第十轮 sendonly 假 SIP e2e 为 ok:true）。Windows 8/8.1 只有门槛单测，没有真机实测。

## 4. 60008 部署记录（已执行）

- 时间：2026-12-23 19:34 CST；脚本 `out\v211\install-v211.sh`（pscp 上传至 `/var/tmp/` 后 `bash` 执行，`set -euo pipefail`）。
- 上传：`D-Modem-Setup.exe.v211.gz`（b299…）→ gzip -dc 得 101,905,920 B 并校验 b514…；`dmodem.json.v211`（02ea…）；`soft.html.v211`（fb8e…）。三者均以 `install -o root -g root -m 644` 到同目录 `.tmp` 后 `mv -f` 原子替换。
- 旧 v2.1.0 备份（校验过 SHA）：`/var/tmp/D-Modem-Setup.exe.v2.1.0.bak`（107,139,072 B，de28cd7b…）、`/var/tmp/dmodem.json.v2.1.0.bak`（1,310 B，297f8482…）、`/opt/vmportal/www/soft.html.bak.dmodem-v2.1.1.20261223-193414`（8,039 B，13b02cf2…）。
- 部署后宿主：exe b514… / json 02ea… / soft fb8e…；`systemctl is-active pbx-nginx` → `active`。上传临时文件除备份外已清理。

回滚（复制旧三件回原路径；无需 nginx reload）：

```bash
cp -a /var/tmp/D-Modem-Setup.exe.v2.1.0.bak /opt/vmportal/www/download/D-Modem-Setup.exe
cp -a /var/tmp/dmodem.json.v2.1.0.bak /opt/vmportal/www/download/dmodem.json
cp -a /opt/vmportal/www/soft.html.bak.dmodem-v2.1.1.20261223-193414 /opt/vmportal/www/soft.html
```

完整 60008 记录见 `MDs\PBX\60008下载站-D-Modem-v2.1.1-NodeLegacy-English-2026-12-23.md`。

## 5. 许可证确认与补齐

| 组件 | 许可 | 结论 / 要保留的文本 |
|---|---|---|
| D-Modem 本体 `dmodemd`（上游 D-Modem Authors） | **AGPL-3.0-only**（或向 D-Modem Authors 取得商业许可） | 上游 `LICENSING.md` 原文：双重许可；本版按 AGPL 选项分发。保留 `COPYING` / `LICENSING.md`。 |
| D-Modem-WinGUI TypeScript 安装器/控制面板 | **AGPL-3.0-only** | 与内嵌 dmodemd 保持一致；新增 `LICENSE`（AGPL v3 全文，sha 0d96a4ff…）与 `package.json` 的 license 字段。 |
| Node Legacy（构建脚本/补丁项目） | **BSD-3-Clause** — Copyright (c) 2024-2026, Alexander Frick | 已取 LICENSE.md 进 `licenses/Node-Legacy-BSD-3-Clause.txt`；来源 release tag v24.24.0。 |
| Node Legacy 内的 Node.js 运行时 | **MIT**（Copyright Node.js contributors）+ 完整 bundled 第三方 notices（V8/OpenSSL 等） | 已复制 Node 发行版的 157,609 B `LICENSE` 到 `licenses/Node.js-LICENSE.txt`；不能只附 BSD-3 文本。 |
| Koffi / @koromix/koffi-win32-x64 3.5.1 | **MIT** — Copyright (c) 2026 Niels Martignène | `licenses/Koffi-MIT.txt`；内嵌原生模块。 |
| com0com 3.0.0.0（驱动 + setupc.exe/setup.dll） | **GPL-2.0-or-later**（源码文件头 “either version 2 … or any later version”；readme 称 GPL） | 原样单独再分发，不改名/不并入 AGPL；保留 `licenses/com0com-GPL-2.0.txt`、`com0com-v3.0.0-readme.txt` 与来源；按 GPL 履行对应源码提供义务（源：com0com 3.0.0.0，SourceForge）。 |
| 构建期工具（不进入 exe） | TypeScript 7.1.2 Apache-2.0；esbuild 0.28.2 / postject 1.0.0-alpha.6 / rcedit 5.0.2 / resedit 3.1.1 / pe-library 2.0.3 / @types/node 26.6.12 均 MIT | `licenses/build-tools/` 已附文本。 |

- dmodemd 还有上游 `LICENSING.md` 列出的第三方（libre/BSD-3-Clause、Mbed TLS Apache-2.0 或 GPL-2.0-or-later、Windows 静态 libusb LGPL-2.1-or-later 等）；分发时按上游 `LICENSING.md` 保留。`dsp/test` 的闭源互操作测试二进制**没有**放进 GitHub 源码快照（上游声明它们不受 AGPL 约束）。
- 已新增：`dmodem-ts-installer\LICENSE`、`THIRD-PARTY-NOTICES.md`、`licenses\…`、`package.json` 的 `"license": "AGPL-3.0-only"`；`dmodem-official\COPYING` 是上游 AGPL 原文。以上只是工程侧核对，不替代律师意见。

## 6. TypeScript 正式代码行数（最终源码）

范围：`E:\DSH\dmodem-ts-installer\src\*.ts` 的 17 个文件（正式程序源码，全部进 `src`；`tests` 是 `.mjs`，不计）。
“总行”= 以换行分隔的逻辑行；不计空行与纯注释行后的“代码”= 6,079 行；纯注释 300 行；空行 412 行。

| 文件 | 总行 | 代码行 |
|---|---:|---:|
| audio-monitor.ts | 349 | 309 |
| com2com.ts | 792 | 665 |
| config.ts | 366 | 313 |
| core.ts | 1,432 | 1,293 |
| engine.ts | 81 | 64 |
| i18n-catalog.ts（生成目录） | 849 | 847 |
| i18n.ts | 143 | 112 |
| installer-ui.ts | 604 | 554 |
| main.ts | 112 | 101 |
| netpath.ts | 256 | 214 |
| panel-ui.ts | 667 | 608 |
| tutorial-ui.ts | 132 | 116 |
| types.ts | 87 | 72 |
| ui.ts | 431 | 376 |
| update.ts | 288 | 250 |
| version.ts | 4 | 2 |
| win32.ts | 198 | 183 |
| **合计** | **6,791** | **6,079** |

- 含生成的 `i18n-catalog.ts`（849 行）是 **6,791 总行 / 6,079 代码行**；不含它的 16 个文件为 5,942 总行 / 5,232 代码行。
- 对照：第十轮审查写“16 个文件、6,770 行”（当时还没有 engine.ts；本轮加了 Windows 门槛 helper 与 1 条测试）。现在为 17 文件 6,791 行。
- 测试脚本（`.mjs`，不计入正式代码）：4 个文件 859 行；`scripts` 的 `.mjs/.py` 共 287 行。

## 7. GitHub 上传

最终源码已集中到 **`E:\DSH\MDs\D-Modem\github-upload\D-Modem-WinGUI-v2.1.1\`**（769 个文件（含 SHA256SUMS.txt），约 20.5 MiB（21,543,817 B），未包含隐私/构建产物；见该文件夹 `README.md` / `README.en.md` / `THIRD-PARTY-NOTICES.md` / `docs/BUILDING.md`）。

- `dmodem-ts-installer/`：`src`（17 个 TS）、`scripts`（build/build-i18n-catalog/make_icon）、`tests`（4 个 mjs）、`assets`、`payload/dmodemd.exe`、`vendor/com2com`、`package*.json`、`tsconfig.json`、`LICENSE`、`THIRD-PARTY-NOTICES.md`、`licenses/`。**不含** `node_modules/`、`out/`、`build/`、`dist/`、`.acceptance*`、`.backup-*`、翻译中间 JSON。
- `dmodem-official/`：带本地改动的上游源码快照（不含 `.git`、不含 `dsp/test` 的闭源互操作测试二进制）；含 `COPYING`、`LICENSING.md`、`LOCAL-CHANGES-v2.1.1.md` 与同名 `.patch`。
- `patches/dmodem-official-upstream-28debd2-to-v2.1.1.patch`（12 文件、+916/−39、49,530 B）：已用 jsdiff 逐文件应用回 HEAD blob 验证 12/12 byte-for-byte 一致。
- `docs/`：发布说明、构建说明、英文 README 等；`licenses/`：AGPL 全文、Node Legacy BSD-3、Node.js LICENSE、Koffi MIT、com0com GPL/readme、build-tools 许可。
- 还没有 `git init`/push 到 GitHub（这里没有 GitHub 账号/远端）。请新建仓库后把该文件夹内容作为仓库根上传；详见 [GitHub 上传清单](GitHub-上传清单-v2.1.1.md) 与 [GitHub 项目介绍](GitHub-项目介绍-v2.1.1.md)。

## 8. 仍未做 / 边界（如实）

- 不支持 Win7 / XP；Win8 / 8.1 未真机实测；本机 Win11。
- 最终 build 没有重跑英文向导逐页 walk；没有重跑 e2e（payload 同第十轮 e42e，已在那轮验证）。
- 第十轮 §5 的 8 组低风险项仍未改（update downloadUrl 只限 http(s) 未 pin 主机、sha/size 未下载校验；子进程/临时文件边界；串口枚举失败 []；audio-monitor WSAStartup；PipeDte 重复 open 不可达的 ACL 泄漏；AT +MS 第 5/6 个参数只做范围检查；翻译残余/小屏切边；update 检查 UI 两份复制）。
- 自动更新只提示+打开下载页，不自动安装；无 Authenticode 代码签名；SmartScreen 可能提示未知发布者。
- 真实运营商 IVR、真实传真收发、Windows 8/8.1 真机、非管理员 com2com 完整提权路径未复验。

## 9. 本轮改动文件（相对第十轮）

- `dmodem-ts-installer/src/core.ts`：Windows 8+ 门槛 helper `windowsReleaseSupported` / `windowsReleaseName`；v2.1.1 中文/英文手册支持范围文案；OS 检测改用 helper。
- `dmodem-ts-installer/tests/core.test.mjs`：新增 Windows 门槛单测（48/48），改 README 断言。
- `dmodem-ts-installer/dist/{D-Modem-Setup.exe,dmodem.json,build-info.json}`：最终 build 与元数据。
- `dmodem-ts-installer/LICENSE`、`THIRD-PARTY-NOTICES.md`、`licenses/…`、`package.json` license 字段。
- `MDs/D-Modem/README.md`、`README.en.md`、`使用说明.txt`、`使用说明-English.txt`、`build-info.json`；本报告与 GitHub 文档；`MDs/D-Modem/github-upload/…`（新）。
- `MDs/PBX/60008下载站-D-Modem-v2.1.1-NodeLegacy-English-2026-12-23.md`（新）；`MDs/README.md` D-Modem 行更新。
- 未改 C++（payload 仍是第十轮的 e42e…）；未改 nginx 配置。
