<p align="center"><img src="dmodem-ts-installer/assets/dmodem.ico" width="96" alt="D-Modem-WinGUI"></p>

# D-Modem-WinGUI

**给开源的 V.92 软件调制解调器 D-Modem 装上 Windows 安装向导和控制面板。** 不用自己编译、不用敲命令行，装好、填上 SIP 账号、点“一键启动”就能用。

> 最新版：**v2.2.0**（2026-12-25）· 提供三个独立安装包，覆盖 Windows XP SP2+ x86 与 Windows Vista SP2+ x64 · [下载安装包](https://sip.newageos.top:60008/soft.html)
> [English README](README.en.md) · [中文发布说明](docs/RELEASE-NOTES-v2.2.0.zh-CN.md) · [English release notes](docs/RELEASE-NOTES-v2.2.0.en.md) · [从源码构建](docs/BUILDING.md)

## 这是什么？

传统的“猫”（调制解调器）接电话线；**D-Modem 是一款纯软件的 V.92 调制解调器，把电话线换成了 SIP 网络电话**。对 Windows 和老软件来说它就是一个普通的串口调制解调器：用 AT 命令拨号，可以传数据，也可以发传真。

**D-Modem-WinGUI** 是 D-Modem 的 Windows 外壳，负责：

- 用中文 / English 的图形向导装好 `dmodemd` 主程序和配置（`config.env`）；
- 一键启动 / 停止 D-Modem，显示实时状态、实时连接速率和日志；
- 自动装好 com0com 虚拟串口驱动（x64 为 Microsoft WHCP 签名，x86 XP 为 CyberCircuits 签名 i386 包），把 Windows 的“标准 56000 bps 调制解调器”绑到对端串口；
- 管理网络路径（直连 / 系统代理 / PPP / VPN 三开关）、扬声器监听、T.38 传真和自动更新检查；
- 默认英文并自动按系统语言切换；显示当前 JavaScript 启动方式（内置 Node Legacy，或 NoNode 启动器调用外部 Node.js）。

![中文控制面板 v2.1.1](docs/images/panel-zh-v2.1.1.png)

## 它能做什么？

| 场景 | 怎么用 |
|---|---|
| **用 SIP 拨号上网 / 接入拨号网络** | 用终端、虚拟机或老式拨号软件连接虚拟串口，`ATX3` 后 `ATD<号码>`；对端可以是另一台 D-Modem、ISP 拨号接入或自建 PBX。 |
| **传真** | D-Modem 原生支持 Class 1 / 2 / 2.0 传真和 T.38；把传真软件指向 `D-Modem (com2com)` 调制解调器或对端串口。 |
| **搭 V.92 拨号服务器** | 让 D-Modem 作为被叫侧，通过 Asterisk / FreeSWITCH / FreePBX 接听 SIP 来电（需相应 PBX 配套）。 |
| **老设备 / 老软件的串口调制解调器** | 不需要硬件猫：com2com 建一对虚拟串口，Windows 看到的是一个标准调制解调器。 |

它**不是** SIP 软电话，也不替代 PBX/语音网关；它负责把“调制解调器的 AT 串口数据”接到“SIP 呼叫”上。

## 30 秒看懂工作原理

```
拨号软件 / 传真软件 / 虚拟机 / 老终端
        │  COM 口（com2com 虚拟串口）或 TCP
        ▼
D-Modem-WinGUI 安装向导 + 控制面板  ──启动──▶  dmodemd.exe
                                                   │  SIP（RTP / T.38）
                                                   ▼
                                          SIP 服务器 / 对端 D-Modem
```

## 快速开始

1. 到 60008 下载站按系统选择三个安装包之一：<https://sip.newageos.top:60008/soft.html>。
   - `D-Modem-Setup-x64.exe`（推荐）：101,975,552 B，SHA-256 `51ad0a8e388333be9b59c46646f8f1efbd07dad111e77048a8e4682bf712f0c5`；Windows Vista SP2+ x64，内置 Node Legacy v24.24.0 x64。
   - `D-Modem-Setup-x86.exe`：101,884,416 B，SHA-256 `b4ff4e49a782b9d0addf6be6d40dee8e00af5a9e7104405bf4b2b26f243eefcd`；Windows XP SP2+ x86（32 位），内置 Node Legacy v24.24.0 x86；**64 位 Windows 上会拒绝运行**。
   - `D-Modem-Setup-NoNode-x64.exe`：7,685,120 B，SHA-256 `8e10abe02ab1729460881875f1df6b9ae7cf28f17a757545707cd816c1fee052`；Windows Vista SP2+ x64，不内置 Node.js，需本机已有 Node.js 20.12+。
   三个文件与更新元数据均列在 [发布说明](docs/RELEASE-NOTES-v2.2.0.zh-CN.md) 和 [dmodem.json](https://sip.newageos.top:60008/download/dmodem.json)。
2. 双击运行安装向导，右上角可切换中文 / English（默认按系统语言自动选择）；填入 SIP 用户名、密码、注册服务器和端口。
3. 默认 DTE 模式是 **com2com 虚拟串口**：Vista 及以上通过 UAC 请求管理员权限，XP 需以管理员账户运行；不想要驱动也可以在向导里改选“本机 TCP”或已有 COM 口。
4. 安装完成后打开桌面的 **D-Modem 控制面板**，点 **一键启动 D-Modem**。
5. 用终端软件连接向导里给出的 DTE 端口 / 对端串口，先发 `ATX3`（SIP 线路没有拨号音），再发 `ATD<号码>`。例如数据拨号 `ATD07623453409`；早期媒体下用连字符延迟分机号 `ATD07623453409-703`；逗号 `,` 在 200 OK 后等 2 秒。

安装目录里的 `使用说明.txt` 和 `使用说明-English.txt` 有完整图文说明（传真、T.38、扬声器监听、网络路径、常见故障）。

## 界面

| 中文 | English |
|---|---|
| ![中文界面](docs/images/panel-zh-v2.1.1.png) | ![English UI](docs/images/panel-en-v2.1.1.png) |

## 系统要求

- **x64 版**：Windows Vista SP2 / 7 / 8 / 8.1 / 10 / 11（64 位，6.0.6002+）。
- **x86 版**：Windows XP SP2 / SP3 及之后的 32 位 Windows（5.1.2600 SP2+）；在 64 位 Windows（WOW64）上会主动拒绝运行并提示改用 x64 版；XP x64（5.2）不支持。
- **NoNode x64 版**：Windows Vista SP2+ x64，且本机已安装 Node.js 20.12 或更高版本（`node:sea`）。
- XP 的 com2com 模式需要管理员账户与 Windows PowerShell 2.0（KB968930）；没有 PowerShell 时可用“本机 TCP”模式，桌面快捷方式回退到 cscript.exe。
- 一个能用的 SIP 账号（不要用主账号，建议单独的 SIP 分机）；访问 60008 下载站需要能联网。
- XP / Vista / 7 未在真机验证，请以发布说明的“验证范围”为准。

## 这个仓库里有什么？

| 目录 | 内容 |
|---|---|
| [`dmodem-ts-installer/`](dmodem-ts-installer/) | TypeScript 安装器、控制面板、NoNode 原生启动器、测试、构建脚本、图标/教程资源、内嵌 `payload/dmodemd.exe` 与 `payload/dmodemd-x86.exe`、com2com x64/x86 驱动文件 |
| [`dmodem-official/`](dmodem-official/) | D-Modem 上游 C++ 源码快照 + 本版改动（不含 `.git`、不含 `dsp/test` 闭源互操作测试二进制） |
| [`patches/`](patches/) | 相对上游 `28debd2` 的 v2.1.1 C++ 补丁；v2.2.0 增量见 `dmodem-official/LOCAL-CHANGES-v2.2.0.md/.patch` |
| [`docs/`](docs/) | 发布说明、构建方法、截图 |
| [`licenses/`](licenses/)、[`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md)、[`LICENSE`](LICENSE) | 许可全文与第三方组件说明 |

**TypeScript 正式源码：20 个 `.ts` 文件**（含生成的 `i18n-catalog.ts` 与 v2.2.0 新增的 winver.ts、legacy-probes.ts、runtime.ts）；测试 4 个 `.mjs` 文件、56 个用例，`npm test` 56/56 通过。

## 许可证

- **D-Modem-WinGUI（TypeScript + NoNode C++ 启动器）和 D-Modem 本体：AGPL-3.0-only**（见 [`LICENSE`](LICENSE)；上游 D-Modem 同时提供商业许可，本发行按 AGPL 选项）。
- **Node Legacy**：BSD-3-Clause（Copyright 2024-2026 Alexander Frick）；其中的 Node.js 运行时是 MIT，并带有完整的第三方 notices（[`licenses/Node.js-LICENSE.txt`](licenses/Node.js-LICENSE.txt)）。
- **Koffi**：MIT（x64 官方预编译 + XP 重编，见 [`vendor/koffi-xp/README.md`](dmodem-ts-installer/vendor/koffi-xp/README.md)）。**com0com**：GPL-2.0-or-later，原样作为独立程序再分发（x64 WHCP 9 文件；x86 i386 CyberCircuits 7 文件，附 GPL 文本与 SOURCE-OFFER）；请保留其许可和源码提供义务。
- 构建期工具（TypeScript / esbuild / postject / rcedit / resedit / pe-library / @types/node）的许可见 [`licenses/build-tools/`](licenses/build-tools/)。
- 分发二进制前请读 [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md)。

## 已知限制（如实）

- **未在真实 Windows XP SP2/SP3、Vista SP2、Windows 7 机器上安装、加载驱动、跑 SIP/RTP 或 T.38**；兼容性依据为源码、PE 导入审计、32 位 SEA / 32 位 dmodemd / 旧探测脚本在当前 Windows 11 x64 主机上的运行验证与纯函数单测。
- XP 的 `setupc install/update`、`SuppressNewHWUI`、PS 2.0 + .NET 2.0 调制解调器自动绑定尚未在 XP 真机实跑；XP 默认无 PowerShell，com2com / 网络探测需安装 KB968930。
- CyberCircuits 签名证书已过期；XP x86 不强制内核驱动签名，XP x64 不支持，Vista+ x64 仍用 WHCP 签名的 x64 驱动。
- NoNode 版需要外部 Node.js ≥20.12，不附带 Node.js 许可文本；x86 版在 64 位 Windows 上按设计拒绝。
- 安装包没有商业 Authenticode 代码签名，SmartScreen 可能提示“未知发布者”；请核对 SHA-256。自动更新只提示并打开下载页，不自动下载安装。
- SEA 的 V8 code cache 使同源码重复构建的 x64/x86 哈希可能变化；请以本版发布说明的哈希为准。

## 致谢

- [D-Modem](https://github.com/D-Modem/D-Modem) — 上游 V.92 softmodem、dmodemd 与文档（D-Modem Authors，AGPL-3.0-only）。
- [Node Legacy](https://github.com/Alex313031/node-legacy) — Alexander Frick 的旧版 Windows Node.js 构建/补丁。
- [Koffi](https://koffi.dev/) — Niels Martignène 的 Node.js FFI。
- [com0com](https://sourceforge.net/projects/com0com/) — Vyacheslav Frolov 的虚拟串口驱动。

*本仓库是 D-Modem 的 Windows 安装器/控制面板封装，并非 D-Modem 上游官方仓库。*
