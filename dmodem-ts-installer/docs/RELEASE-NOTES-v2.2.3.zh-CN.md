# D-Modem-WinGUI v2.2.3 发布说明（2026-12-30）

D-Modem-WinGUI 是开源 V.92 软件调制解调器 D-Modem 的 Windows 安装向导与控制面板。本版修复 v2.2.1 引入、v2.2.2 仍残留的“安装程序按钮点不动”，并做了一轮代码质量加固。

## 下载

- `D-Modem-Setup-x64.exe` — 102,091,264 bytes（Vista SP2+ x64，内置 Node Legacy v24.24.0）
- SHA-256: `582e1bd0cb9bc348cac619583f3b1f266a5dc197146da7c2f39c69bc80cc3fcf`
- `D-Modem-Setup-x86.exe` — 102,002,688 bytes（XP SP2+ x86，内置 Node Legacy v24.24.0）
- SHA-256: `54cfbb8f052a1d0d3c041397aad6da47a7b1c0bc6ff8166ba4d07b7cbd07ec13`
- `D-Modem-Setup-NoNode-x64.exe` — 7,799,808 bytes（Vista SP2+ x64，需已有 Node.js ≥ 20.12）
- SHA-256: `2dd11ac55f1876083f4eb69391165138058837873df98db1bd2c46eacaed5ce7`

构建时间（UTC）：x64 `2026-12-30T05:52:57.792Z`、x86 `2026-12-30T05:53:06.600Z`、NoNode `2026-12-30T05:53:09.362Z`。x64/x86 SEA 含 V8 code cache，同源码重复构建哈希可能变化；请以上述哈希为准。

## 本版更新

1. **真正的“按钮点不动”根因修复**：v2.2.1 为规避 Koffi 回调重入，把 `DispatchMessageW` 换成了对全部消息直接调用本程序的 `windowProc`。这个窗口过程只处理主窗口消息，按钮、编辑框等子控件的队列消息被送进 `DefWindowProcW` 而不是控件自己的窗口过程，真实鼠标点击因此永远不会产生 `BN_CLICKED`（页面切不了、按钮没反应）。v2.2.2 的烟测用 `BM_CLICK` 直接 `SendMessage` 给控件，绕过了消息循环，所以没有发现。现在主窗口消息仍直接分派（保留捕获式拖动与非重入），其它 hwnd 的消息交回 `DispatchMessageW`，由系统控件窗口过程处理。
2. **真实交互验证**：用系统鼠标输入点击“开始安装 >”“上一步”“检查更新”均可生效（页面切换、进入“检查更新…”并在成功/失败后恢复），键盘输入与 Tab 焦点也恢复正常。
3. **其它修复**：教程临时 BMP 在 `LoadImageW` 之后立即删除；日志尾部按 `readSync` 实际读到的字节数解码；语言信号 `0` 不再被误判为英文；关闭系统代理开关时摘要显示“直连”；开发态 `--modem-worker` 自启动参数修正；koffi 运行组件缓存按内容哈希校验；worker 锁不再把“刚创建、尚未写入 pid”的空锁当残留锁。
4. 保留 v2.2.2 / v2.2.1 / v2.2.0 全部功能：阻塞式 `GetMessageW` 的定时器/重绘修复、SIP 401/407 多算法 SHA-2 鉴权、Windows XP SP2+ x86、Vista SP2+ x64、NoNode x64 变体、自动语言切换、com0com 复用、早期媒体 DTMF、网络路径三开关、T.38 传真与更新检查。

## 验证与注意

- `npm ci` → `npm run typecheck`（0 error）→ `npm test`（56/56 通过）→ `npm run build`（三目标全部通过）。
- 修复前后对照（同一开发态构建）：修复前真实鼠标点击“下一步 >”后页面标题仍是“欢迎安装 D-Modem”，`BM_CLICK` 才能切页；修复后真实鼠标点击即可切页。
- 动态烟测：安装向导自动更新成功/20 s 超时路径按钮恢复、控制面板响应正常并显示 v2.2.3；x64/NoNode `--check-update`、x64 `--install-cli`、x86 WOW64 门槛按预期。
- 未在真实 Windows XP / Vista / 7 机器上实跑安装与通话，也未对真实 PBX 拨测；无商业 Authenticode 签名，SmartScreen 可能提示未知发布者，请核对 SHA-256。
