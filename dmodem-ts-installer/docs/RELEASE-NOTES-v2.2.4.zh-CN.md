# D-Modem-WinGUI v2.2.4 发布说明（2026-12-31）

D-Modem-WinGUI 是开源 V.92 软件调制解调器 D-Modem 的 Windows 安装向导与控制面板。本版修复 Windows 客户端 V.91 连接成功后约 5.7 s 开始反复重训练、直至 10 s 后 `retrain timeout` → `NO CARRIER` 的故障。

## 下载

- `D-Modem-Setup-x64.exe` — 102,094,848 bytes（Vista SP2+ x64，内置 Node Legacy v24.24.0）
- SHA-256: `85b8f1c65e56c7f911c69efc4295c7cf38bff4b59abaa2a80a4efd1be892f201`
- `D-Modem-Setup-x86.exe` — 102,006,784 bytes（XP SP2+ x86，内置 Node Legacy v24.24.0）
- SHA-256: `ef6c247ed2acaa9b5177efeb6bd530851d6c97db04e4e6baaad1a59d38918f52`
- `D-Modem-Setup-NoNode-x64.exe` — 7,803,904 bytes（Vista SP2+ x64，需已有 Node.js ≥ 20.12）
- SHA-256: `ea5255ce750ebff5771a224007c719164c72c38d66b11ff2f83e18d8be7defed`

构建时间（UTC）：x64 `2026-12-31T12:25:53.395Z`、x86 `2026-12-31T12:26:03.494Z`、NoNode `2026-12-31T12:26:06.873Z`。x64/x86 SEA 含 V8 code cache，同源码重复构建哈希可能变化；请以上述哈希为准。

## 本版更新

1. **根因**：Windows 客户端本地改动把两样阻塞操作放进了 20 ms 采样主循环——实时状态文件（`DMODEM_STATUS_FILE`）每 500 ms 同步 fopen/fwrite/fclose 一次；扬声器监听每帧对阻塞 UDP 套接字 `sendto` 一次。文件 I/O 或监听接收缓冲被拖住时，采样线程错过自己的 20 ms 时钟（`LATE_NS` 重排），RTP 时间戳落后于真实时间；对端 200 ms 抖动缓冲（`SIP_JITTER=200`）被抽干后补静音，V.91 命中 `same >= MS(6)` → `retrain: no signal`，重训练 INFO 落在静音窗口里解不出 → 10 s `retrain timeout` → `NO CARRIER`（在 +5.74 s 附近）。服务器用的上游构建没有这两处本地改动，所以两个服务端实例互拨一直正常。
2. **修复**：实时状态文件改由独立线程写入，采样循环只交接不含时间戳的快照；扬声器监听 UDP 套接字设为非阻塞，`sendto` 不可能再挡住音频线程。
3. **重建 dmodemd**：x64 4,281,856 B / `f44b70e519fc1485a36a52340652f59e1bdcb97cc1e0a12000f415eeb2c60019`；x86 3,944,448 B / `81c1038bec32d769265ab1c69912743f80d089ba20a660c1927400a55f460bb2`。
4. 保留 v2.2.3 / v2.2.2 / v2.2.1 / v2.2.0 全部功能。

## 验证与注意

- `npm ci` → `npm run typecheck`（0 error）→ `npm test`（56/56 通过）→ `npm run build`（三目标全部通过）。
- 没有在真实设备上重试拨号；根因依据是故障报告中的服务端日志（`dsp: v91: retrain: no signal` → `retrain timeout` → `NO CARRIER`，CONNECT 后 +5.74 s）、客户端日志（同一时刻 `the remote retrains`）与源码位置（`frontend/dmodemd/sip_modem.cpp` 的 `write_live_status`、`frontend/dmodemd/sip.cpp` 的 `monitor_send`）。
- 未在真实 Windows XP / Vista / 7 机器上实跑安装与通话；无商业 Authenticode 签名，SmartScreen 可能提示未知发布者，请核对 SHA-256。
