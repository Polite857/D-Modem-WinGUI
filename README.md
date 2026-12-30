<p align="center"><img src="dmodem-ts-installer/assets/dmodem.ico" width="96" alt="D-Modem-WinGUI"></p>

# D-Modem-WinGUI

**给开源的 V.92 软件调制解调器 D-Modem 装上 Windows 安装向导和控制面板。** 不用自己编译、不用敲命令行，装好、填上 SIP 账号、点“一键启动”就能用。

> 最新版：**v2.2.3**（2026-12-30）· 支持 Windows XP SP2+ x86 / Vista SP2+ x64 / 7 / 8 / 8.1 / 10 / 11 · [GitHub Release 与安装包](https://github.com/Polite857/D-Modem-WinGUI/releases/tag/v2.2.3) · [60008 下载页](https://sip.newageos.top:60008/soft.html)
> [English README](README.en.md) · [发布说明](dmodem-ts-installer/docs/RELEASE-NOTES-v2.2.3.zh-CN.md) · [English release notes](dmodem-ts-installer/docs/RELEASE-NOTES-v2.2.3.en.md) · [从源码构建](docs/BUILDING.md)

## 这是什么？

传统的“猫”（调制解调器）接电话线；**D-Modem 是一款纯软件的 V.92 调制解调器，把电话线换成了 SIP 网络电话**。对 Windows 和老软件来说它就是一个普通的串口调制解调器：用 AT 命令拨号，可以传数据，也可以发传真。

**D-Modem-WinGUI** 是 D-Modem 的 Windows 外壳，负责：

- 用中文 / English 的图形向导装好 `dmodemd` 主程序和配置（`config.env`），默认按系统语言自动切换界面语言；
- 一键启动 / 停止 D-Modem，显示实时状态、实时连接速率和日志；
- 自动装好 com0com 虚拟串口驱动（x64 为 Microsoft WHCP 签名，x86 为 i386 签名包），把 Windows 的“标准 56000 bps 调制解调器”绑到对端串口；
- 管理网络路径（直连 / 系统代理 / PPP / VPN 三开关）、扬声器监听、T.38 传真和自动更新检查；
- 支持 SIP 401/407 多算法（SHA-256 / MD5）鉴权，显示当前 JavaScript 引擎（内置 Node Legacy），并可只读检测本机 Node.js / Bun。

![中文控制面板](docs/images/panel-zh-v2.1.1.png)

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

## 下载与快速开始

按系统选择 **一个** 发行版（不要混用 32/64 位），并核对 SHA-256：

| 文件 | 大小（字节） | SHA-256 | 适用系统 |
|---|---:|---|---|
| `D-Modem-Setup-x64.exe` | 102,091,264 | `582e1bd0cb9bc348cac619583f3b1f266a5dc197146da7c2f39c69bc80cc3fcf` | Windows Vista SP2+ x64（内置 Node Legacy v24.24.0） |
| `D-Modem-Setup-x86.exe` | 102,002,688 | `54cfbb8f052a1d0d3c041397aad6da47a7b1c0bc6ff8166ba4d07b7cbd07ec13` | Windows XP SP2+ x86（内置 Node Legacy v24.24.0 与 32 位负载） |
| `D-Modem-Setup-NoNode-x64.exe` | 7,799,808 | `2dd11ac55f1876083f4eb69391165138058837873df98db1bd2c46eacaed5ce7` | Windows Vista SP2+ x64，需本机已有 Node.js ≥ 20.12 |

下载地址：[GitHub Release v2.2.3](https://github.com/Polite857/D-Modem-WinGUI/releases/tag/v2.2.3) 或 [60008 下载页](https://sip.newageos.top:60008/soft.html)。

1. 双击运行安装向导，右上角可切换中文 / English（默认按系统语言自动选择）。填入 SIP 用户名、密码、注册服务器和端口。
2. 默认 DTE 模式是 **com2com 虚拟串口**：安装时会请求管理员权限，安装 com0com 驱动并自动绑定“标准 56000 bps 调制解调器”。不想要驱动也可以在向导里改选“本机 TCP”或已有 COM 口。
3. 安装完成后打开桌面的 **D-Modem 控制面板**，点 **一键启动 D-Modem**。
4. 用终端软件连接向导里给出的 DTE 端口 / 对端串口，先发 `ATX3`（SIP 线路没有拨号音），再发 `ATD<号码>`。例如数据拨号 `ATD07623453409`；早期媒体下用连字符延迟分机号 `ATD07623453409-703`；逗号 `,` 在 200 OK 后等 2 秒。

安装目录里的 `使用说明.txt` 和 `使用说明-English.txt` 有完整图文说明（传真、T.38、扬声器监听、网络路径、常见故障）。

## 界面

| 中文 | English |
|---|---|
| ![中文界面](docs/images/panel-zh-v2.1.1.png) | ![English UI](docs/images/panel-en-v2.1.1.png) |

## 系统要求

- **x64 版**：Windows Vista SP2 / 7 / 8 / 8.1 / 10 / 11 x64（6.0.6002+）。Vista SP2 / 7 的 com2com 与网络探测走 PowerShell 2.0 兼容分支。
- **x86 版**：Windows XP SP2 / SP3 及之后的 32 位 Windows。XP 的 com2com 模式需要管理员账户与 Windows PowerShell 2.0（KB968930）；没有 PowerShell 时可选“本机 TCP”，桌面快捷方式改用系统自带 cscript.exe。**x86 版在 64 位 Windows 的 WOW64 下会拒绝运行**（避免把 i386 内核驱动装到 x64 系统）。
- **NoNode x64 版**：Vista SP2+ x64，需外部 Node.js ≥ 20.12（提供 `node:sea`）。
- 一个能用的 SIP 账号（不要在 `SIP_LOGIN` 里用主账号，建议单独的 SIP 分机）；下载与更新检查需要联网。
- 默认 com2com 模式需要管理员权限（UAC）；不想装驱动可用 TCP / 现有 COM 口。

## v2.2.3 更新亮点

- 修复 v2.2.1 起残留、v2.2.2 仍存在的“安装程序按钮点不动”：v2.2.1 把 `DispatchMessageW` 换成对全部消息直接调用本程序的 `windowProc`，按钮、编辑框等子控件的队列消息落入 `DefWindowProcW` 而不是控件自己的窗口过程，真实鼠标点击永远不产生 `BN_CLICKED`（v2.2.2 的烟测用 `BM_CLICK` 直接发消息，绕过了消息循环而假通过）。现在主窗口消息仍直接分派（保留捕获式拖动与非重入），其它 hwnd 的消息交回 `DispatchMessageW`。已用真实鼠标点击验证页面可切换、键盘输入与 Tab 焦点正常。
- 其它修复：教程临时 BMP 加载后立即删除、日志尾部按 `readSync` 实际字节数解码、语言信号 `0` 不再误判英文、关闭系统代理开关时摘要显示“直连”、开发态 `--modem-worker` 自启动参数、koffi 缓存按内容哈希校验、worker 空锁窗口处理。
- 保留 v2.2.2 / v2.2.1 / v2.2.0 全部功能。详见 [v2.2.3 发布说明](dmodem-ts-installer/docs/RELEASE-NOTES-v2.2.3.zh-CN.md) 与 [CHANGELOG.md](CHANGELOG.md)。

## 这个仓库里有什么？

| 目录 | 内容 |
|---|---|
| [`dmodem-ts-installer/`](dmodem-ts-installer/) | TypeScript 安装器、控制面板、NoNode 启动器、测试、构建脚本、图标/教程资源、内嵌的 `payload/dmodemd.exe` 与 com2com 驱动文件 |
| [`dmodem-official/`](dmodem-official/) | D-Modem 上游 C++ 源码快照 + 本地改动（不含 `.git`、不含 `dsp/test` 闭源互操作测试二进制） |
| [`patches/`](patches/) | 相对上游的精确 C++ 补丁与本地改动说明 |
| [`docs/`](docs/) | 发布说明、构建方法、截图 |
| [`licenses/`](licenses/)、[`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md)、[`LICENSE`](LICENSE) | 许可全文与第三方组件说明 |

## 许可证

- **D-Modem-WinGUI（TypeScript）和 D-Modem 本体：AGPL-3.0-only**（见 [`LICENSE`](LICENSE)；上游 D-Modem 同时提供商业许可，本发行按 AGPL 选项）。
- **Node Legacy**：BSD-3-Clause（Copyright 2024-2026 Alexander Frick）；其中的 Node.js 运行时是 MIT，并带有完整的第三方 notices（[`licenses/Node.js-LICENSE.txt`](licenses/Node.js-LICENSE.txt)）。
- **Koffi**：MIT。**com0com**：GPL-2.0-or-later，原样作为独立程序再分发（驱动 + setupc.exe / setup.dll）；请保留其许可和源码提供义务。
- 构建期工具的许可见 [`licenses/build-tools/`](licenses/build-tools/)；分发二进制前请读 [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md)。

## 已知限制

- 未在真实 Windows XP / Vista / 7 机器上安装、加载驱动或跑 SIP/RTP/T.38 通话；兼容性基于源码、PE 导入审计与 Windows 11 x64 主机上的验证，需真机复验。
- 无商业 Authenticode 代码签名，SmartScreen 可能提示未知发布者；请核对 SHA-256。更新检查只提示并打开下载页，不自动下载/安装。
- x64/x86 SEA 含 V8 code cache，同源码重复构建哈希可能变化；请以上表哈希为准。

## 致谢

- [D-Modem](https://github.com/D-Modem/D-Modem) — 上游 V.92 软件调制解调器、dmodemd 与文档（D-Modem Authors，AGPL-3.0-only）。
- [Node Legacy](https://github.com/Alex313031/node-legacy) — Alexander Frick 的旧版 Windows Node.js 构建/补丁。
- [Koffi](https://koffi.dev/) — Niels Martignène 的 Node.js FFI。
- [com0com](https://sourceforge.net/projects/com0com/) — Vyacheslav Frolov 的虚拟串口驱动。

*本仓库是 D-Modem 的 Windows 安装向导/控制面板封装，不是上游 D-Modem 仓库。*
