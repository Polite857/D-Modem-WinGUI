# D-Modem-WinGUI v2.2.2 发布说明（2026-12-29）

D-Modem-WinGUI 是开源 V.92 软件调制解调器 D-Modem 的 Windows 安装向导与控制面板。本版修复 v2.2.1 引入的启动后界面卡死与“检查更新…”永不恢复问题，并完成资源泄漏与代码质量加固。

## 下载

- `D-Modem-Setup-x64.exe` — 102,085,632 bytes（Vista SP2+ x64，内置 Node Legacy v24.24.0）
- SHA-256: `e6c26cc385cebb0ed6baba0dbb8dbbb64cbb5b905af82297e0953d0be1dab17b`
- `D-Modem-Setup-x86.exe` — 101,997,056 bytes（XP SP2+ x86，内置 Node Legacy v24.24.0）
- SHA-256: `00de4f68ca1500ee7d5843be43344b307721a7ba650cc6057db763735108784f`
- `D-Modem-Setup-NoNode-x64.exe` — 7,794,176 bytes（Vista SP2+ x64，需已有 Node.js ≥ 20.12）
- SHA-256: `b6c9e6d8c6d01fa1775811dbeab111bdcca1cd016bcbd58900c3120ddba60a0d`

构建时间（UTC）：x64 `2026-12-29T01:35:16.058Z`、x86 `2026-12-29T01:35:24.269Z`、NoNode `2026-12-29T01:35:27.189Z`。x64/x86 SEA 含 V8 code cache，同源码重复构建哈希可能变化；请以上述哈希为准。

## 本版更新

1. **WinGUI 启动卡死修复**：v2.2.1 为消除 Koffi 回调重入把消息循环改为 `PeekMessageW + WaitMessage`，但 `WaitMessage` 不会按需合成 `WM_TIMER` / `WM_PAINT`，导致 250 ms 自动更新轮询定时器与窗口重绘全部停摆、按钮永久显示“检查更新…”。现恢复阻塞式 `GetMessageW` 取消息，仍由 JS 直接分派并沿用捕获式拖动（不经 `DispatchMessageW` FFI，保留 0 层拖注重入）；模态期间的 `WM_APP+1` 自投递空转也已消除。
2. **资源泄漏与低质量代码修复**：扬声器监听 `WSAStartup` 配对 `WSACleanup`；窗口销毁时清理更新检查子进程与临时结果文件；NoNode 启动器遍历 PATH 中全部 `node.exe` 候选；修正 XP 管理员提示文案、重复文案与未使用 Win32 绑定。
3. 保留 v2.2.1 / v2.2.0 全部功能：SIP 401/407 多算法 SHA-2 鉴权、Windows XP SP2+ x86、Vista SP2+ x64、NoNode x64 变体、自动语言切换、com0com 复用、早期媒体 DTMF、网络路径三开关、T.38 传真与更新检查。

## 验证与注意

- `npm ci` → `npm run typecheck`（0 error）→ `npm test`（56/56 通过）→ `npm run build`（三目标全部通过）。
- 动态烟测：安装向导自动更新成功/20 s 超时路径按钮均恢复且可继续导航；控制面板响应正常并显示 v2.2.2；x64/NoNode `--check-update` 读到 `current=2.2.2`；x64 `--install-cli` 写入 v2.2.2 中英使用说明；x86 WOW64 门槛按预期拒绝。
- 未在真实 Windows XP / Vista / 7 机器上实跑安装与通话，也未对真实 PBX 拨测；无商业 Authenticode 签名，SmartScreen 可能提示未知发布者，请核对 SHA-256。
