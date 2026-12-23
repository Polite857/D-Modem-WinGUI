<p align="center"><img src="dmodem-ts-installer/assets/dmodem.ico" width="96" alt="D-Modem-WinGUI"></p>

# D-Modem-WinGUI

**给开源的 V.92 软件调制解调器 D-Modem 装上 Windows 安装向导和控制面板。** 不用自己编译、不用敲命令行，装好、填上 SIP 账号、点“一键启动”就能用。

> 最新版：**v2.1.1**（2026-12-23）· 支持 64 位 Windows 8 / 8.1 / 10 / 11 · [下载安装包](https://sip.newageos.top:60008/download/D-Modem-Setup.exe)
> [English README](README.en.md) · [发布说明](docs/RELEASE-NOTES-v2.1.1.zh-CN.md) · [English release notes](docs/RELEASE-NOTES-v2.1.1.en.md) · [从源码构建](docs/BUILDING.md)

## 这是什么？

传统的“猫”（调制解调器）接电话线；**D-Modem 是一款纯软件的 V.92 调制解调器，把电话线换成了 SIP 网络电话**。对 Windows 和老软件来说它就是一个普通的串口调制解调器：用 AT 命令拨号，可以传数据，也可以发传真。

**D-Modem-WinGUI** 是 D-Modem 的 Windows 外壳，负责：

- 用中文 / English 的图形向导装好 `dmodemd` 主程序和配置（`config.env`）；
- 一键启动 / 停止 D-Modem，显示实时状态、实时连接速率和日志；
- 自动装好 com0com 虚拟串口驱动（Microsoft WHCP 签名），把 Windows 的“标准 56000 bps 调制解调器”绑到对端串口；
- 管理网络路径（直连 / 系统代理 / PPP / VPN 三开关）、扬声器监听、T.38 传真和自动更新检查；
- 显示当前用的 JavaScript 引擎（内置 Node Legacy），并可只读检测本机 Node.js / Bun。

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

1. 到 60008 下载站下载 **D-Modem-Setup.exe**：<https://sip.newageos.top:60008/download/D-Modem-Setup.exe>。
   可以在 [发布说明](docs/RELEASE-NOTES-v2.1.1.zh-CN.md) 核对大小 101,905,920 B 和 SHA-256 `b51464c6…73fd087`。
2. 双击运行安装向导，右上角可切换中文 / English；填入 SIP 用户名、密码、注册服务器和端口。
3. 默认 DTE 模式是 **com2com 虚拟串口**：安装时会通过 UAC 请求管理员权限，装 Microsoft WHCP 签名的 com0com 3.0.0.0 驱动，并自动绑定“标准 56000 bps 调制解调器”。
   不想要驱动也可以在向导里改选“本机 TCP”或已有 COM 口。
4. 安装完成后打开桌面的 **D-Modem 控制面板**，点 **一键启动 D-Modem**。
5. 用终端软件连接向导里给出的 DTE 端口 / 对端串口，先发 `ATX3`（SIP 线路没有拨号音），再发 `ATD<号码>`。
   例如数据拨号 `ATD07623453409`；早期媒体下用连字符延迟分机号 `ATD07623453409-703`；逗号 `,` 在 200 OK 后等 2 秒。

安装目录里的 `使用说明.txt` 和 `使用说明-English.txt` 有完整图文说明（传真、T.38、扬声器监听、网络路径、常见故障）。

## 界面

| 中文 | English |
|---|---|
| ![中文界面](docs/images/panel-zh-v2.1.1.png) | ![English UI](docs/images/panel-en-v2.1.1.png) |

## 系统要求

- **64 位 Windows 8 / 8.1 / 10 / 11**。
- **不支持 Windows 7 和 Windows XP**，安装向导会检查并拒绝。Win7 的网络路径和 com2com 探测依赖 Windows 8+ 的 PowerShell 命令，Win7 支持留待后续版本（v2.1.1 不做）。
- 一个能用的 SIP 账号（不要在 SIP_LOGIN 里用主账号，建议单独的 SIP 分机）；访问 60008 下载站需要能联网。
- com2com 默认模式需要管理员权限（UAC）；不想装驱动可用 TCP / 现有 COM 口。
- Windows 8 / 8.1 目前只有门槛逻辑的单测，**发布验收在 Windows 11 x64 上进行**；请以发布说明的“验证范围”为准。

## 这个仓库里有什么？

| 目录 | 内容 |
|---|---|
| [`dmodem-ts-installer/`](dmodem-ts-installer/) | TypeScript 安装器、控制面板、启动器、测试、构建脚本、图标/教程资源、内嵌的 `payload/dmodemd.exe` 与 com2com 驱动文件 |
| [`dmodem-official/`](dmodem-official/) | D-Modem 上游 C++ 源码快照 + 本版改动（不含 `.git`、不含 `dsp/test` 闭源互操作测试二进制） |
| [`patches/`](patches/) | 相对上游 `28debd2` 的精确 C++ 补丁（12 文件，+916/−39 行） |
| [`docs/`](docs/) | 发布说明、构建方法、截图 |
| [`licenses/`](licenses/)、[`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md)、[`LICENSE`](LICENSE) | 许可全文与第三方组件说明 |

**TypeScript 正式源码：17 个 `.ts` 文件，6,791 行**（含生成的 `i18n-catalog.ts` 849 行；去空行与纯注释后 6,079 行）。
测试是 4 个 `.mjs` 文件（859 行），`npm test` 48/48 通过。

## 许可证

- **D-Modem-WinGUI（TypeScript）和 D-Modem 本体：AGPL-3.0-only**（见 [`LICENSE`](LICENSE)；上游 D-Modem 同时提供商业许可，本发行按 AGPL 选项）。
- **Node Legacy**：BSD-3-Clause（Copyright 2024-2026 Alexander Frick）；其中的 Node.js 运行时是 MIT，并带有完整的第三方 notices（[`licenses/Node.js-LICENSE.txt`](licenses/Node.js-LICENSE.txt)）。
- **Koffi**：MIT。**com0com**：GPL-2.0-or-later，原样作为独立程序再分发（驱动 + setupc.exe / setup.dll）；请保留其许可和源码提供义务。
- 构建期工具（TypeScript / esbuild / postject / rcedit / resedit / pe-library / @types/node）的许可见 [`licenses/build-tools/`](licenses/build-tools/)。
- 分发二进制前请读 [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md)。

## 已知限制（如实）

- 不支持 Win7 / XP；Win8 / 8.1 未在真机验证；本版只在 Windows 11 x64 上完成了发布验收。
- 安装包没有商业 Authenticode 代码签名，SmartScreen 可能提示“未知发布者”；请核对 SHA-256。
- 自动更新只提示并打开下载页，不自动下载安装。
- 真实运营商 IVR 外线、真实传真收发、非管理员 com2com 完整提权路径未复验。
- 更多未改的低风险静态审查项见发布说明。

## 致谢

- [D-Modem](https://github.com/D-Modem/D-Modem) — 上游 V.92 softmodem、dmodemd 与文档（D-Modem Authors，AGPL-3.0-only）。
- [Node Legacy](https://github.com/Alex313031/node-legacy) — Alexander Frick 的旧版 Windows Node.js 构建/补丁。
- [Koffi](https://koffi.dev/) — Niels Martignène 的 Node.js FFI。
- [com0com](https://sourceforge.net/projects/com0com/) — Vyacheslav Frolov 的虚拟串口驱动。

*本仓库是 D-Modem 的 Windows 安装器/控制面板封装，并非 D-Modem 上游官方仓库。*
