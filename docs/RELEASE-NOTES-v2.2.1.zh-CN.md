# D-Modem-WinGUI v2.2.1 发布说明（2026-12-28）

D-Modem-WinGUI 是开源 V.92 软件调制解调器 D-Modem 的 Windows 安装向导与控制面板。本版修复两处关键故障：面对服务器同时提供 SHA-256 / SHA-512-256 / MD5 多条 401 质询时的 SIP 鉴权失败，以及 WinGUI 拖动窗口概率卡死/界面崩溃。

## 下载与校验

三个独立安装包（精确文件名），均可在 <https://sip.newageos.top:60008/soft.html> 与 GitHub Release 附件获取（发布由后续部署步骤完成）：

| 文件 | 字节数 | SHA-256 | 适用系统 / 运行条件 |
|---|---:|---|---|
| `D-Modem-Setup-x64.exe` | 102,083,584 | `2d210f0d4859706924a5ac71809ce618fa2b6a194fa6939b63f5fdf2fc1725ef` | Windows Vista SP2 / 7 / 8 / 8.1 / 10 / 11 x64（6.0.6002+）；内置 Node Legacy v24.24.0 x64 SEA |
| `D-Modem-Setup-x86.exe` | 101,995,008 | `24abcd0c73ba06f2f2866785da786813bb4c5abdb88d569bf5248f37b964261c` | Windows XP SP2+ x86（5.1.2600 SP2/SP3 及之后的 32 位 Windows）；内置 Node Legacy v24.24.0 x86 SEA；**64 位 Windows 上拒绝运行** |
| `D-Modem-Setup-NoNode-x64.exe` | 7,791,104 | `270af80180c2006bc4e4b141c280bac7ded2ca6021ca5e7bba4e20210e30cdb6` | Windows Vista SP2+ x64；不内置 Node.js，需本机已安装 Node.js 20.12+ |

构建时间（UTC）：x64 `2026-12-28T12:40:12Z`、x86 `2026-12-28T12:40:20Z`、NoNode `2026-12-28T12:40:23Z`（详见 `dist/build-info*.json`）。x64/x86 SEA 含 V8 code cache，同源码重复构建哈希可能变化；请以上表哈希为准。更新元数据 `dmodem.json` 由 60008 部署步骤生成。

## 本版更新

1. **SIP 401/407 多算法鉴权修复**：libre v4.12.0 的 `sip/auth.c` 遇到任一不支持的 `WWW-Authenticate algorithm`（如 `SHA-512-256`）会用 `ENOSYS` 中断整条 401 响应解析，导致 INVITE 只回 ACK、不重发带 `Authorization` 的请求。现改为跳过不支持的算法、按最强支持算法（优先 `SHA-256`，否则 `MD5`）计算 Digest，每个 realm 只发一条 `Authorization`，并兼容 REGISTER 与 MD5 降级。
2. **WinGUI 拖动卡死/崩溃修复**：原消息循环用 `DispatchMessageW` 把 Win32 消息经 Koffi 回调送入 JS WndProc，且未处理的 `WM_NCLBUTTONDOWN` 交给 `DefWindowProcW` 启动嵌套模态移动/缩放循环，实测拖动一次可产生 4 层 Koffi 回调重入与 79 次嵌套 WndProc 调用（含 `WM_TIMER`、`WM_PAINT`、`WM_ENTERSIZEMOVE/EXITSIZEMOVE`）。现改为 `PeekMessageW` + JS 直接分派、标题栏移动/缩放使用捕获式 `SetWindowPos`、嵌套模态对话框延迟处理，从根上消除重入栈。
3. 保留 v2.2.0 全部功能：Windows XP SP2+ x86、Vista SP2+ x64、NoNode x64 变体、默认英文并自动切换系统语言、com0com 复用、早期媒体 DTMF、网络路径三开关、T.38 传真与更新检查。

## 验证范围

- `npm ci` → `npm run typecheck` → `npm test`（56/56 通过）→ `npm run build`（三目标全部通过）。
- 本地模拟 SIP 401 服务器：6 种 `WWW-Authenticate` 算法顺序（含 `SHA-256, SHA-512-256, MD5`）下 REGISTER 与 INVITE 均带单条 `Authorization` 重发；完整 INVITE → 401 → 带鉴权 INVITE → 200 OK → ACK → BYE 流程通过；SHA-256 Digest 与独立 RFC 7616 计算一致；MD5 降级通过。
- WinGUI 拖动/缩放：实测一次拖动 0 次嵌套 Koffi 回调（修复前 4 层重入 / 79 次嵌套），面板连续拖动 20 轮无卡死、无 UI 错误日志；模态对话框嵌套由无界降为队列延迟。
- x64/x86 内嵌 `dmodemd.exe` 均重建并同步哈希校验；x86 负载 PE 子系统 5.01、242 个唯一导入、零 Vista+ API。
- 未在真实 Windows XP / Vista / 7 机器上实跑安装与通话；未对真实 PBX 或客户分机拨测。

## 已知限制（如实）

- 上游 libre 仍不支持 `SHA-512-256` 算法本身；当服务器只提供 `SHA-512-256` 而无 `SHA-256`/`MD5` 时仍会鉴权失败（现场 Asterisk 同时提供 `SHA-256` 与 `MD5`，不受影响）。
- com0com 在 XP 上的安装/驱动加载、PowerShell 2.0 探测脚本、NoNode 外部 Node.js 启动等旧系统项目仍沿用 v2.2.0 的未真机验证状态。
- 无商业 Authenticode 代码签名，SmartScreen 可能提示“未知发布者”；请核对 SHA-256。

## 许可与源码

安装器/控制面板与 NoNode 启动器、D-Modem 本体为 AGPL-3.0-only；Node Legacy 为 BSD-3-Clause（其 Node.js 运行时 MIT）；Koffi 为 MIT；com0com 为独立 GPL-2.0-or-later 程序。完整对应源码与许可文本见本仓库及 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。
