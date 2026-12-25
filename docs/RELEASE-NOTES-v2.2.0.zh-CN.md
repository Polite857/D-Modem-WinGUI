# D-Modem-WinGUI v2.2.0 发布说明（2026-12-25）

D-Modem-WinGUI 是开源 V.92 软件调制解调器 D-Modem 的 Windows 安装向导与控制面板。本版把兼容性下放到 Windows XP SP2+ x86 与 Windows Vista SP2+ x64，并新增不内置 Node.js 的 x64 变体。

## 下载与校验

三个独立安装包（精确文件名），均可在 <https://sip.newageos.top:60008/soft.html> 与 GitHub Release 附件获取：

| 文件 | 字节数 | SHA-256 | 适用系统 / 运行条件 |
|---|---:|---|---|
| `D-Modem-Setup-x64.exe` | 101,975,552 | `51ad0a8e388333be9b59c46646f8f1efbd07dad111e77048a8e4682bf712f0c5` | Windows Vista SP2 / 7 / 8 / 8.1 / 10 / 11 x64（6.0.6002+）；内置 Node Legacy v24.24.0 x64 SEA |
| `D-Modem-Setup-x86.exe` | 101,884,416 | `b4ff4e49a782b9d0addf6be6d40dee8e00af5a9e7104405bf4b2b26f243eefcd` | Windows XP SP2+ x86（5.1.2600 SP2/SP3 及之后的 32 位 Windows）；内置 Node Legacy v24.24.0 x86 SEA；**64 位 Windows 上拒绝运行** |
| `D-Modem-Setup-NoNode-x64.exe` | 7,685,120 | `8e10abe02ab1729460881875f1df6b9ae7cf28f17a757545707cd816c1fee052` | Windows Vista SP2+ x64；不内置 Node.js，需本机已安装 Node.js 20.12+ |

更新元数据：`https://sip.newageos.top:60008/download/dmodem.json`（3,272 B，SHA-256 `c08a1fe1d9934bd5b5c19ef5e2ee5a64efbcf71ba48ff4b0343a5bb874e6a945`），顶层 `downloadUrl/size/sha256` 指向 x64 主版本，`downloads` 数组列出全部三个产物。旧的 `D-Modem-Setup.exe` 不是 v2.2.0 发行名（60008 上该路径仅作为兼容别名提供 v2.2.0 x64 同字节内容）。

## 本版更新

1. **Windows XP SP2+ x86 支持**：新增 32 位发行版，内置 Node Legacy v24.24.0 win-x86 SEA、32 位 dmodemd.exe（PE 子系统 5.01，导入审计零 Vista+ API）、XP 兼容重编 koffi.node（Koffi 3.5.1 源码）与 com0com 3.0.0.0 i386 CyberCircuits 签名包（7 文件）。XP 用 `setupc.exe install` + `setupc.exe update` 安装驱动（无 pnputil / DriverStore），临时设置 `SuppressNewHWUI` 并在之后恢复。x86 版在 64 位 Windows（WOW64）下主动拒绝并提示改用 x64 版。
2. **Windows Vista SP2+ x64 支持**：x64 门槛降为 6.0.6002；Vista / 7 的 com2com 与网络探测改用 PowerShell 2.0 兼容脚本（Get-WmiObject / 注册表 / 手写 JSON，不使用 ConvertTo-Json、[ordered]、Get-CimInstance、Get-PnpDevice、Get-NetAdapter），pnputil 使用 `-i -a` 旧语法，驱动键从注册表读取，设备重启用 WMI 回退。Windows 8+ 保持原有现代探测。
3. **NoNode x64 变体**：原生 C++ x64 启动器，不内置 Node.js，把内嵌 main.cjs、dmodemd、Koffi、com0com x64 与教程图释放到 `%LOCALAPPDATA%\D-Modem\hosted\2.2.0-b27cf9c245de\`，按 `DMODEM_NODE_EXE` → PATH → 常见安装目录的顺序检测已安装的 Node.js（需 ≥20.12，因为依赖 `node:sea`）。
4. **默认英文 + 按系统语言自动切换**：`DMODEM_LANG` → `%LOCALAPPDATA%\D-Modem\ui-lang.txt` → 注册表 Locale / InstallLanguage / Default 的 LCID，再回退 Intl.DateTimeFormat。中文系（zh-CN / zh-TW / zh-HK / zh-SG / zh-MO 及中文 LCID）→ 简体中文；其它非空语言与无法检测 → 英文。手动 English / 中文 按钮与 `DMODEM_LANG` 仍最优先。
5. **XP 无 PowerShell 的降级**：桌面快捷方式改用系统自带 cscript.exe（VBScript），COM 端口枚举回退到 `reg.exe` 读 SERIALCOMM；依赖检测把 PowerShell 缺失从失败降为警告并提示安装 Windows PowerShell 2.0（KB968930）。com2com / 网络路径探测与自动绑定调制解调器仍需要 PowerShell 2.0；本机 TCP 模式可无 PowerShell 使用。
6. **更新检查与元数据**：默认下载地址改为 `D-Modem-Setup-x64.exe`；`dmodem.json` 支持可选 `downloads` 多产物数组，旧解析器字段保持兼容。保留 v2.1.1 全部功能（手动语言切换、com0com 复用、早期媒体 DTMF、网络路径三开关、T.38 传真、更新检查）。

## 验证范围

- `npm ci` → `npm run typecheck` → `npm test`（56/56 通过）→ `npm run build`（三目标全部通过）。
- 三产物 PE 头与子系统版本验证：x64 0x8664 / 5.2；x86 0x14c / 5.1；NoNode 0x8664 / 6.0 / RCDATA 14 项。
- x64 与 NoNode `--install-cli` exit 0，落盘 D-Modem.exe 与安装器哈希一致；三产物 `--check-update` 均读到 2.2.0；x86 在 64 位 Windows 上按设计被门槛拒绝。
- 面板中/英 smoke 标题均为 v2.2.0；旧系统探测脚本在 Windows PowerShell 5.1 实跑返回可解析 JSON，静态检查无 PowerShell 3+ cmdlet。
- 60008 上三产物与 `dmodem.json`、`soft.html` 已匿名下载复验字节数与 SHA-256；新 exe 显示已是最新，旧版 v2.1.1 exe 显示 `updateAvailable: true`。

## 已知限制（如实）

- **未在真实 Windows XP SP2/SP3、Vista SP2、Windows 7 机器上安装、加载 com0com 驱动、跑 SIP/RTP/T.38 通话。** 兼容性依据为源码、PE 导入审计、32 位 SEA / 32 位 dmodemd / 旧探测脚本在当前 Windows 11 x64 主机上的测试与纯函数单测；XP 真机验收（尤其 com2com 安装、驱动加载与自动绑定调制解调器）仍待完成。
- XP 的 `setupc install/update`、`SuppressNewHWUI` 操作与 Add-Type 调制解调器绑定（PS 2.0 + .NET 2.0）未在 XP 实跑；失败时安装完成页提供图文教程回退。
- XP 默认无 PowerShell；com2com 与网络路径探测需安装 KB968930。
- CyberCircuits 签名证书已过期；XP x86 不强制内核驱动签名，XP x64 不支持，Vista+ x64 仍用 WHCP 签名的 x64 驱动。
- NoNode 版需要用户自备 Node.js ≥20.12；未做商业 Authenticode 签名，SmartScreen 可能提示“未知发布者”，请核对 SHA-256。
- x64/x86 SEA 的 V8 code cache 使同源码重复构建的哈希可能变化；请以本发布说明的哈希为准。

## 许可与源码

安装器/控制面板与 NoNode 启动器、D-Modem 本体为 AGPL-3.0-only；Node Legacy 为 BSD-3-Clause（其 Node.js 运行时 MIT）；Koffi 为 MIT；com0com 为独立 GPL-2.0-or-later 程序。完整对应源码与许可文本见本仓库及 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。
