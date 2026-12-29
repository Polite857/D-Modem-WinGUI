# D-Modem-WinGUI 安装向导与控制面板 · v2.2.2

> 当前为 **v2.2.2**（2026-12-29；源码、三可执行文件与权威哈希已完成代码审查与构建，详见 [02 代码审查与最终哈希报告](docs/v2.2.2/02-代码审查与最终哈希报告.md)；60008 与 GitHub `v2.2.2` 发布由后续部署步骤执行）。v2.2.1 已上线事实见 [04 发布上传报告](docs/v2.2.1/04-发布上传报告.md)。
> 公开仓库：<https://github.com/Polite857/D-Modem-WinGUI>　·　发布流程见 [GitHub 更新与发布指南](docs/GitHub-更新与发布指南.md)　·　[English README](README.en.md)
> 本版审查、修复与最终权威哈希见 [v2.2.2 代码审查与最终哈希报告](docs/v2.2.2/02-代码审查与最终哈希报告.md)；v2.2.1 / v2.2.0 历史见 [v2.2.1 代码实现报告](docs/v2.2.1/02-代码实现报告.md) 与 [v2.2.0 代码实现报告](docs/v2.2.0/02-代码实现报告.md)。

## 1. 三个发行版本（文件名必须精确，不再发行旧的 D-Modem-Setup.exe）

| 文件 | 大小（字节） | SHA-256 | 系统要求 / 运行条件 |
|---|---:|---|---|
| `D-Modem-Setup-x64.exe` | 102,085,632 | `e6c26cc385cebb0ed6baba0dbb8dbbb64cbb5b905af82297e0953d0be1dab17b` | **Windows Vista SP2 及以上 x64**（Vista SP2 / 7 / 8 / 8.1 / 10 / 11 x64，6.0.6002+）。内置 Node Legacy v24.24.0 win-x64 SEA。 |
| `D-Modem-Setup-x86.exe` | 101,997,056 | `00de4f68ca1500ee7d5843be43344b307721a7ba650cc6057db763735108784f` | **Windows XP SP2 及以上 x86**（5.1.2600 SP2/SP3，及之后的 32 位 Vista/7/8/8.1/10/11）。内置 Node Legacy v24.24.0 win-x86 SEA、com0com 3.0.0.0 i386（CyberCircuits 签名）、XP 兼容 koffi.node、32 位 dmodemd.exe。 |
| `D-Modem-Setup-NoNode-x64.exe` | 7,794,176 | `b6c9e6d8c6d01fa1775811dbeab111bdcca1cd016bcbd58900c3120ddba60a0d` | **Windows Vista SP2 及以上 x64**，且本机已有 **Node.js 20.12 或更高版本**（不内置 Node.js 的原生 x64 启动器）。 |

- 三个 EXE 都由 `npm run build` 生成在 `dmodem-ts-installer/dist/`；**不要**把它们提交到源码树。
- 校验值来自 v2.2.2 最终一次 `npm ci` 后构建（builtAt UTC：x64 `2026-12-29T01:35:16.058Z`、x86 `2026-12-29T01:35:24.269Z`、NoNode `2026-12-29T01:35:27.189Z`）；SEA 含 V8 code cache，不要再重新 build（同源码两次构建哈希也可能变化），发布以本表哈希为准。
- 更新元数据 `dist/dmodem.json` 已按 v2.2.2 最终三产物重新生成（version 2.2.2、releaseDate `2026-12-29 09:35`、顶层 `downloadUrl/size/sha256` + `downloads` 三产物清单，2,639 B，SHA-256 `b826330d03a0d2ca4db69085d74bbbb218b5daef788ce6a758b5ba4171996665`）；60008 上线时以第 3 部分部署校验为准。
- `dist/build-info.json`（x64，2,746 B）、`dist/build-info-x86.json`（2,439 B）、`dist/build-info-nonode.json`（3,072 B）与汇总 `dist/build-info-all.json`（908 B）记录 builtAt、engine、模板哈希与全部内嵌负载的 SHA-256。

### 各版本的差异

- **x64**：内置 Node Legacy v24.24.0 x64 SEA；Windows 8+ 的行为与 v2.1.1 一致（除版本号、语言自动切换）。Vista SP2 / 7 上探测脚本走 PowerShell 2.0 兼容分支（WMI / 注册表 / 手写 JSON），pnputil 用 `-i -a` 旧语法，驱动键从注册表读取，设备重启用 WMI 回退。
- **x86**：32 位 dmodemd.exe 用 w64devkit i686 从 dmodem-official 源码重编（PE 子系统 5.01，导入审计无 Vista+ API）；koffi.node 从 Koffi 3.5.1 源码重编为 XP 兼容（无 Vista+ 导入、无 NODE.EXE 静态导入）；com0com 用 i386 签名包（7 文件，3 个 INF 共用 com0com.cat）。Windows XP 没有 pnputil / DriverStore：用 `setupc.exe install` + `setupc.exe update` 安装（临时设置 `SuppressNewHWUI` 抑制新硬件向导）。**x86 版在 64 位 Windows 的 WOW64 下会拒绝运行**并提示改用 x64 版本（避免把 i386 内核驱动装到 x64 系统）。
- **NoNode x64**：不附带 Node Legacy。原生 C++ x64 启动器把内嵌的 main.cjs、dmodemd.exe、koffi.node、com0com x64 与教程图释放到 `%LOCALAPPDATA%\D-Modem\hosted\2.2.0-b27cf9c245de\`，用外部 Node.js 运行；查找顺序为 `DMODEM_NODE_EXE` → `PATH` 中的 node.exe → `%ProgramFiles%\nodejs\node.exe`、`%ProgramFiles(x86)%\nodejs\node.exe`、`%LOCALAPPDATA%\Programs\nodejs\node.exe`；版本低于 20.12 会明确报错（需要 `node:sea`）。安装后的 D-Modem.exe 就是该启动器本身，自启动 worker / 更新检查 / 端口探测都通过 `DMODEM_APP_EXE` 重新进入它。

## 2. v2.2.2 改动摘要

- **WinGUI 启动卡死回归修复**：v2.2.1 为消除 Koffi 回调重入把消息循环改为 `PeekMessageW + WaitMessage`，但 `WaitMessage` 不会按需合成 `WM_TIMER` / `WM_PAINT`，导致 250 ms 自动更新轮询定时器停摆、按钮永久停在“检查更新…”、界面不再重绘。v2.2.2 恢复阻塞式 `GetMessageW` 取消息，仍由 JS 直接分派并沿用捕获式 `SetWindowPos` 拖动（不经 `DispatchMessageW` FFI，0 层拖注重入）；同时消除模态期间 `WM_APP+1` 自投递空转。
- **资源泄漏与代码质量修复**：扬声器监听 `WSAStartup` 配对 `WSACleanup`；窗口销毁时清理更新检查子进程与临时结果文件；修复开发态自启 `--check-update` 参数；NoNode 启动器遍历 PATH 中全部 `node.exe` 候选；修正 XP 管理员提示文案、重复系统要求行、错位注释与未使用 Win32 绑定。
- 版本同步为 2.2.2（package.json、src/version.ts、用户可见文案与测试断言、CHANGELOG、README、中英使用说明、中英发布说明与 `dmodem.json`）。

### v2.2.1 改动摘要（历史）

- **SIP 401/407 多算法鉴权修复**：Asterisk 22.12 开启 SHA-2 后同时给出 `SHA-256`、`SHA-512-256`、`MD5` 多条 `WWW-Authenticate`，libre v4.12.0 `sip/auth.c` 遇到不支持的 `SHA-512-256` 即用 `ENOSYS` 中止整个质询解析，导致 INVITE 只回 ACK、不重发带 `Authorization` 的请求。通过 `cmake/libre-sip-auth-multi-challenge.patch` 跳过不支持算法、按最强支持算法（优先 SHA-256，否则 MD5）计算 Digest、每个 realm 只发一条 `Authorization`；REGISTER / INVITE / MD5 降级均通过本地模拟 401 验证。
- **WinGUI 拖动卡死/崩溃修复**：原 `GetMessageW + DispatchMessageW` 经 Koffi 回调进入 JS WndProc，未处理的 `WM_NCLBUTTONDOWN` 交给 `DefWindowProcW` 启动嵌套模态移动/缩放循环，实测一次拖动出现 4 层 Koffi 回调重入与 79 次嵌套 WndProc 调用（含 `WM_TIMER`、`WM_PAINT`、`WM_ENTERSIZEMOVE/EXITSIZEMOVE`）。改为 `PeekMessageW` + JS 直接分派、捕获式 `SetWindowPos` 移动/缩放、嵌套模态对话框延迟处理；实测拖动重入降为 0，面板连续拖动 20 轮无卡死。
- **dmodemd 重建**：x64 `payload/dmodemd.exe` 4,281,344 B（SHA-256 `54e58599f463a31c01c9c4973234fcdd3286207dc22b5613416d8b350540ae14`）；x86 `payload/dmodemd-x86.exe` 3,943,424 B（SHA-256 `e65083dd5671929ca4112c734f261594c001cc8ef81151ded5b69756e2e8df9a`）；同步更新 `scripts/build.mjs` 与 `src/core.ts` 的期望哈希。
- 保留 v2.2.0 全部改动（如下）。

### v2.2.0 改动摘要（历史）

- **Windows XP SP2+ x86 支持**：新增 x86 发行版与全套 32 位负载（如上）。
- **Windows Vista SP2+ x64 支持**：x64 门槛降为 6.0.6002；Vista/7 的 com2com / 网络探测脚本改为 PowerShell 2.0 兼容（`Get-WmiObject` / 注册表 / 手写 JSON，不用 `ConvertTo-Json`、`[ordered]`、`Get-CimInstance`、`Get-PnpDevice`、`Get-NetAdapter`）。
- **无内置 Node 的 x64 变体**：D-Modem-Setup-NoNode-x64.exe（原生启动器 + 外部 Node.js 检测，规则见上）。
- **默认英文 + 按系统语言自动切换**：`DMODEM_LANG` → `%LOCALAPPDATA%\D-Modem\ui-lang.txt` → 系统语言（注册表 Locale / InstallLanguage / Default 的 LCID，再回退 Intl.DateTimeFormat）。中文系（zh-CN、zh-TW、zh-HK、zh-SG、zh-MO 及中文 LCID 2052/1028/3076/4100/5124 等）→ 简体中文；其它任何非空语言（en、fr、de、ja…）→ 英文；空 / 检测不到 → 英文。手动 English / 中文 按钮与 `DMODEM_LANG` 仍然最优先。
- **XP 没有 PowerShell 的降级**：桌面快捷方式改用系统自带 cscript.exe（VBScript）；COM 端口枚举改用 `reg.exe` 读 SERIALCOMM；依赖检测把 PowerShell 缺失从“失败”改为“警告”并提示安装 Windows PowerShell 2.0（KB968930）。com2com / 网络路径探测与自动绑定调制解调器仍需要 PowerShell 2.0；没有它可用“本机 TCP”模式。
- **XP 的 com2com**：`setupc.exe install PortName=COM# PortName=COM#` + `setupc.exe update`；探测用 `System32\drivers\com0com.sys` + 服务的路径，不再查 DriverStore；设置 `SuppressNewHWUI` 并在之后恢复原值。
- **更新检查的默认下载地址**改为 `D-Modem-Setup-x64.exe`；`dmodem.json` 支持可选 `downloads` 多产物清单（旧单地址字段保留）。
- 保留 v2.1.1 的全部功能（手动 English / 中文、DMODEM_LANG、com0com 复用、早期媒体 DTMF、网络路径三开关、T.38 传真、更新检查、Node Legacy 引擎展示）。

## 3. 发版验证（本机实测）

```
npm ci            → added 23 packages, 0 vulnerabilities（npm 提示 esbuild/koffi 的 install-script 未批准；实际 typecheck/test/build 均正常）
npm run typecheck → 通过（0 error）
npm test          → tests 56, pass 56, fail 0（v2.2.2 版本号断言同步）
npm run build     → x64 102,085,632 B；x86 101,997,056 B；NoNode-x64 7,794,176 B
UI 定时器/响应烟测 → 安装向导成功路径按钮恢复且“下一步”切页正常；20 s 超时路径按钮恢复；控制面板 v2.2.2 版本标签显示“已是最新”，responsive=True / hung=False
产物烟测          → x64/NoNode --check-update ok=true current=2.2.2；x64 --install-cli 写入 v2.2.2 使用说明；NoNode --panel 标题“D-Modem 控制面板 v2.2.2”；x86 WOW64 门槛 exit=1
x86 WOW64 门槛   → 在 64 位 Windows 上 --install-cli 被拒绝：“这是 32 位 x86 版本，但当前 Windows 是 64 位（WOW64）…”
```

- 三个产物的 builtAt（UTC）：x64 `2026-12-29T01:35:16.058Z`；x86 `2026-12-29T01:35:24.269Z`；NoNode `2026-12-29T01:35:27.189Z`。
- 内嵌负载：dmodemd x64 `54e58599…`（4,281,344 B）；dmodemd x86 `e65083dd…`（3,943,424 B）；koffi x64 `196305a9…`（1,520,640 B）；koffi XP `55f962c7…`（2,836,554 B）。
- 旧系统探测脚本在当前主机 Windows PowerShell 5.1 上实际跑通并返回可解析的同结构 JSON；静态检查无 PowerShell 3+ 的 cmdlet/语法。
- **没有**在真实 Windows XP / Vista / 7 机器上安装、加载驱动、跑 SIP 或语音；详细未验证项见报告与 §8。

## 4. 下载与安装

1. 按系统选择上表三个文件之一（不要混用 32/64 位）。核对 SHA-256。
2. Windows 8+ x64：直接运行 `D-Modem-Setup-x64.exe`。Vista SP2 / 7 x64、XP SP2+ x86 也可用对应的 SEA 版本；已有 Node.js 20.12+ 的 x64 用户可用 `D-Modem-Setup-NoNode-x64.exe`。
3. XP 的 com2com 模式需要管理员账户与 Windows PowerShell 2.0（KB968930）。没有 PowerShell 时可选“本机 TCP”，仍可安装与运行（快捷方式用 cscript.exe 创建；com2com/网络探测不可用）。
4. 默认 DTE 模式是 com2com（虚拟串口）；也可选本机 TCP 或已有 COM 口。安装后打开桌面“D-Modem”控制面板，点击“一键启动 D-Modem”。
5. 使用说明见安装目录的 `使用说明.txt` / `使用说明-English.txt`（本目录同名文件是工作副本）。

## 5. 配置与日志（config.env）

| 键 | 默认 / 说明 |
|---|---|
| `SIP_LOGIN` | `用户名:密码@注册服务器:端口`（含明文 SIP 密码，日志会脱敏） |
| `SIP_PORT` / `SIP_JITTER` / `SIP_TCP` | 5060 / 200（20–1000）/ no |
| `SIP_T38` / `SIP_RED` / `DSP_V91_K` | yes / 2（0–3）/ 空 |
| `NET_USE_SYSTEM_PROXY` / `NET_ALLOW_PPP` / `NET_ALLOW_VPN` | no / no / no（三个开关默认全关 = 强制直连） |
| `FAX_ENABLED` | 旧版兼容字段，dmodemd 不读；控制 T.38 的是 `SIP_T38` |
| `DTE_MODE` / `DTE_ADDRESS` | com2com / —（也可 `com` / `tcp`） |
| `COM2COM_PEER_PORT` | 对端（调制解调器/终端侧）COM |
| `COUNTRY` / `LOG_LEVEL` / `INSTANCE_NAME` | USA / 1 / `dmodemts<8位>` |

日志：`logs\dmodemd.log`、`logs\install.log`、`logs\update-check.log`；实时状态：`runtime\live-status.json`；语言文件：`%LOCALAPPDATA%\D-Modem\ui-lang.txt`。

## 6. 源码、许可与构建

- **TypeScript 源码：20 个 .ts 文件**（`dmodem-ts-installer/src`，含生成的 `i18n-catalog.ts` 与 v2.2.0 新增的 winver.ts、legacy-probes.ts、runtime.ts；v2.2.1 修改 ui.ts / win32.ts / core.ts / version.ts）；测试 4 个 .mjs 文件、56 个用例。
- **许可证**：安装器/控制面板与 D-Modem 本体 AGPL-3.0-only；Node Legacy BSD-3-Clause（Node.js MIT）；Koffi MIT（x64 官方预编译 + XP 重编）；com0com 为独立的 GPL-2.0-or-later 程序（x64 WHCP 9 文件；x86 i386 CyberCircuits 7 文件，共用 com0com.cat，附 GPL 文本与 SOURCE-OFFER）。详见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) 与 [CHANGELOG.md](CHANGELOG.md)。
- **构建**（`E:\DSH\dmodem-ts-installer`）：Node ≥ 24（宿主 v26.14.0）；`npm ci` → `npm run typecheck` → `npm test` → `npm run build`。需要：
  - `out/node-legacy/x64/node-v24.24.0-win-x64/node.exe`（`DMODEM_NODE_EXE` 可覆盖）
  - `out/node-legacy/x86/node-v24.24.0-win-x86/node.exe`（`DMODEM_NODE_X86_EXE` 可覆盖）
  - `payload/dmodemd.exe`（x64 `54e58599…`）、`payload/dmodemd-x86.exe`（x86 `e65083dd…`）、`vendor/koffi-xp/koffi.node`（`55f9…`）、`vendor/com2com/payload/`（x64 9）与 `vendor/com2com/xp-i386/payload/`（7）
  - x64 C++ 编译器（w64devkit g++ / windres；`DMODEM_GXX` 可覆盖）用于编译 NoNode 启动器 `launcher/nonode-launcher.cpp`。
  - `DMODEM_TARGETS=x64` 或 `x86` 或 `nonode` 可只构建一个目标；不设为全部三个。
- C++ 侧（`E:\DSH\dmodem-official`）：在 v2.1.1 的 12 个改动文件之外，v2.2.0 为 XP x86 构建改了 `cmake/libre.cmake`（qwave 链接条件、libre 的 QOS 类型/兼容头）、新增 `cmake/qos-stubs.c`、`cmake/xp-socket-compat.h`，并改 `frontend/dmodemd/windows_dte.cpp`（CancelIoEx 运行期解析 + CancelIo 回退、AI_NUMERICSERV）、`frontend/dmodemd/portable.h`（inet_pton 回退）、`frontend/dmodemd/run_loop.cpp`（WINAPI 控制台处理器）；v2.2.1 又在 `cmake/libre.cmake` 注册 `cmake/libre-sip-auth-multi-challenge.patch`（详见 [LOCAL-CHANGES-v2.2.1.md](../../dmodem-official/LOCAL-CHANGES-v2.2.1.md)）。32 位 dmodemd 的构建目录为 `E:\DSH\build-win-x86`，wrapper 工具链在 `E:\DSH\build-x86-wrapper`（不属公开源码树）。

## 7. 相关文档

- v2.2.2 专题：[01 UI 漏洞修复报告](docs/v2.2.2/01-UI漏洞修复报告.md) · [02 代码审查与最终哈希](docs/v2.2.2/02-代码审查与最终哈希报告.md) · [中英发布说明](../../dmodem-ts-installer/docs/RELEASE-NOTES-v2.2.2.zh-CN.md) / [English](../../dmodem-ts-installer/docs/RELEASE-NOTES-v2.2.2.en.md)
- v2.2.1 专题：[02 代码实现与最终哈希](docs/v2.2.1/02-代码实现报告.md) · [中英发布说明](../../dmodem-ts-installer/docs/RELEASE-NOTES-v2.2.1.zh-CN.md) / [English](../../dmodem-ts-installer/docs/RELEASE-NOTES-v2.2.1.en.md)
- v2.2.0 专题：[01 兼容性调研](docs/v2.2.0/01-兼容性调研报告.md) · [02 代码实现](docs/v2.2.0/02-代码实现报告.md) · [03 代码审查与最终哈希](docs/v2.2.0/03-代码审查报告.md) · [04 发布上传](docs/v2.2.0/04-发布上传报告.md)
- 现行手册：[GitHub 更新与发布指南](docs/GitHub-更新与发布指南.md) · [60008 v2.2.1 部署记录](../PBX/60008下载站-D-Modem-v2.2.1-2026-12-28.md) · [60008 v2.2.0 部署记录](../PBX/60008下载站-D-Modem-v2.2.0-XP-Vista-NoNode-2026-12-25.md) · [English README](README.en.md)
- 历史记录：[第十一轮 v2.1.1 正式发布](docs/第十一轮-v2.1.1-正式发布-NodeLegacy-English-WinGUI.md) · [GitHub 上传清单 v2.1.1](docs/GitHub-上传清单-v2.1.1.md)（均保留当时语境，不作为当前状态）。

## 8. 已知限制 / 未真机验证

- **未在真实 Windows XP SP2/SP3、Vista SP2、Windows 7 机器上安装、加载 com0com i386/WHCP 驱动、跑 SIP/RTP 或 T.38**；上述兼容性是基于源码、PE 导入审计与当前主机（Windows 11）运行 32 位 SEA / 32 位 dmodemd / 旧脚本的验证，加上纯函数单测。需真机复验（尤其 XP 的 com2com 安装、驱动加载与自动绑定调制解调器）。
- XP 的 `setupc install/update`、`SuppressNewHWUI` 切换、Add-Type 调制解调器绑定（PS 2.0 / .NET 2.0）尚未在 XP 上实跑；失败时安装完成页会弹出图文教程（依赖该回退路径）。
- XP 默认没有 PowerShell；com2com 与网络路径探测需要用户安装 Windows PowerShell 2.0（KB968930）。没有它时“本机 TCP”仍可使用，但没有 com2com 自动安装。
- x86 版本在 64 位 Windows 上被 WOW64 门槛明确拒绝（这是有意的）。
- CyberCircuits 签名证书已过期；Windows XP x86 不强制内核驱动签名（可安装），XP x64 不支持，Windows Vista+ 的 x64 仍用 WHCP 签名的 x64 包。
- NoNode 版本需要外部 Node.js ≥20.12（`node:sea`），实测用宿主 v26.14.0；不保证更旧或非官方 Node 构建。它不附带 Node.js 的许可文本（由用户自己的 Node 安装负责）。
- 未做商业 Authenticode 代码签名，SmartScreen 可能提示未知发布者；更新检查只提示并打开下载页，不自动下载/安装。
- 三个构建的 x64/x86 SEA 二进制含 V8 code cache，相同源码的两次构建 SHA-256 可能不同（本报告只认最终一次 `npm ci` 后构建的哈希）。
- 按 lead 指示为节省带宽，未对三个 100 MB 级 exe 做公网匿名完整下载复算；上传前 gzip 包与解压后本地/宿主 SHA-256 已逐项核对，GitHub Release 附件 `digest` 与本地及 60008 三方一致（详见 [04 发布上传报告](docs/v2.2.1/04-发布上传报告.md)）。
- 上游 libre 仍不支持 `SHA-512-256` 算法本身；若服务器仅提供 `SHA-512-256` 而不提供 `SHA-256`/`MD5`，仍会鉴权失败（现场 Asterisk 同时提供 `SHA-256` 与 `MD5`，不受影响）。
