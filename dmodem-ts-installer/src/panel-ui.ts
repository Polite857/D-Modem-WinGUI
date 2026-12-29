import * as path from 'node:path';
import { NativeWindow } from './ui';
import { C } from './win32';
import { defaultConfig, validateConfig, configHash, publicSummary, blockingIssues, numericField, com2comPairMissing, monitorPortFor } from './config';
import { SpeakerMonitor } from './audio-monitor';
import {
  errorMessage, getPaths, loadConfig, readRuntimeState, readLiveStatusFile, restartModem, runPowerShell,
  safeReadLogTail, saveConfig, startModem, stateSummary, stopModem, isStateActive,
} from './core';
import { probeCom2Com, com2comStatusLines, com2comReadinessProblems, modemReadinessProblems } from './com2com';
import { probeNet, planNetwork, networkAvailabilityText, type NetProbe } from './netpath';
import { APP_VERSION_LABEL, UpdateCheckRunner, appendUpdateLog, buildUpdateAvailableText, buildUpToDateText, openUrlInBrowser } from './update';
import type { UpdateCheckResult } from './update';
import type { DModemConfig } from './types';
import { bundledEngineInfo, detectExternalEngines } from './engine';
import { getUiLang, isEnglishUi, persistUiLang, t } from './i18n';
import { appExecutablePath, isHostedByLauncher } from './runtime';

const W = 1020;
// 控制面板内容在垂直方向紧凑排布，让 1080p 桌面上的系统缩放接近 0.92，
// 而不是旧 1264 高度造成的 0.77 小比例；底部引擎行仍保留独立的一行。
const H = 1074;
const J = {
  start: 1, stop: 2, restart: 3, statusLabel: 4, statusDetail: 5, notice: 6, configSummary: 7,
  log: 10, refreshLog: 11, autoRefresh: 12, logHint: 13,
  save: 20, username: 30, password: 31, server: 32, serverPort: 33, proxyHost: 34, proxyPort: 35,
  sipPort: 36, jitter: 37, logLevel: 38, country: 39, dteMode: 40, dteAddress: 41, sipTcp: 42,
  sipT38: 43, dspK: 44, sipRed: 45, settingsGroup: 50, logGroup: 51, title: 52,
  com2comGroup: 60, com2comStatus: 61, refreshCom2com: 62,
  networkGroup: 70, toggleProxy: 71, togglePpp: 72, toggleVpn: 73, networkState: 74, networkPath: 75, refreshNetwork: 76,
  rateGroup: 80, rateMain: 81, rateDetail: 82, rateHint: 83,
  checkUpdate: 90, versionLabel: 91,
  speakerMonitor: 120, monitorState: 121, monitorGroup: 122,
  engineLabel: 130, engineRefresh: 131, lang: 132,
};
const LOG_LEVELS = ['0', '1', '2', '3'];
const RED_LEVELS = ['0', '1', '2', '3'];

class PanelApp extends NativeWindow {
  private installDir: string;
  private cfg: DModemConfig = defaultConfig();
  private configReady = false;
  private configError = '';
  private lastLogText = '';
  private startGuardUntil = 0;
  private lastNoticeWasPending = false;
  private noticeIsStarting = false;
  private lastExternalWarnHash = '';
  private netProbe: NetProbe | null = null;
  private lastRateKey = '';
  private updater = new UpdateCheckRunner();
  private monitor: SpeakerMonitor | null = null;
  private bootProbeStage = 0;

  constructor(installDir: string) {
    super({ title: 'D-Modem 控制面板 ' + APP_VERSION_LABEL, baseWidth: W, baseHeight: H });
    this.installDir = path.resolve(installDir);
    this.onCommand = (id, notification) => this.handleCommand(id, notification);
    this.onTimer = (id) => {
      if (id === 1) { this.refreshState(); this.refreshLog(false); this.refreshRate(); }
      else if (id === 2) this.pollUpdateCheck();
      else if (id === 3) {
        // 耗时的 PowerShell 探测放到窗口显示之后，并分多次定时器让消息循环先喘息，
        // 避免首屏连续同步探测导致 Windows 把窗口标成“未响应”。
        if (this.bootProbeStage === 0) {
          this.bootProbeStage = 1;
          this.refreshEngineInfo();
          this.setTimer(3, 350);
        } else if (this.bootProbeStage === 1) {
          this.bootProbeStage = 2;
          this.refreshCom2Com();
        } else {
          this.bootProbeStage = 3;
          this.w.KillTimer(this.hwnd, 3);
          this.refreshNetwork();
        }
      }
      else if (id === 4) this.monitor?.tick();
    };
    this.onCloseRequest = () => true;
    this.buildUi();
    this.loadInitialConfig();
    // 扬声器监听：默认打开。端口按安装目录推导，dmodemd 由启动器传入同一个端口。
    this.monitor = new SpeakerMonitor(monitorPortFor(this.installDir, this.cfg), (text, level) => this.onMonitorState(text, level));
    this.onDestroyed = () => {
      try { this.monitor?.dispose(); } catch { /* ignore */ }
      this.updater.dispose();
    };
    this.refreshState();
    this.refreshLog(true);
    this.refreshRate();
    this.setTimer(1, 700);
    this.show();
    this.setTimer(2, 250);
    this.setTimer(3, 50);
    this.setTimer(4, 40);
    this.startUpdateCheck(false);
  }

  private buildUi(): void {
    this.addStatic(J.title, 'D-Modem 控制面板', 28, 14, 470, 40, { font: this.fontTitle, color: this.accentColor });
    this.addButton(J.lang, isEnglishUi() ? '中文' : 'English', 508, 14, 96, 30, { font: this.fontSmall });
    this.addStatic(J.versionLabel, '当前版本 ' + APP_VERSION_LABEL, 612, 20, 220, 24, { font: this.fontSmall, align: 'right', color: this.mutedColor });
    this.addButton(J.checkUpdate, '检查更新', 842, 12, 150, 32, { font: this.fontSmall });
    this.addStatic(J.configSummary, '', 28, 52, W - 56, 22, { font: this.fontSmall, color: this.mutedColor });
    this.addStatic(J.statusLabel, '状态：正在检查…', 28, 76, 860, 32, { font: this.fontHeading, color: this.mutedColor });
    this.addStatic(J.statusDetail, '', 28, 108, W - 56, 22, { font: this.fontSmall, color: this.mutedColor });
    this.addStatic(J.notice, '', 28, 130, W - 56, 22, { font: this.fontSmall, color: this.accentColor });
    this.addButton(J.start, '一键启动 D-Modem', 28, 154, 190, 34, { default: true });
    this.addButton(J.stop, '停止 D-Modem', 228, 154, 140, 34);
    this.addButton(J.restart, '重启 D-Modem', 378, 154, 140, 34);

    this.addGroupBox(J.settingsGroup, '常用设置（与安装器共用 config.env）', 28, 196, 500, 430);
    const row = (y: number, label: string, id: number, value: string, w: number, opts: any = {}, labelW = 118) => {
      // 标签用独立的 500 段 ID：100+id 会撞上 J.engineLabel(130)/J.engineRefresh(131)/J.lang(132)。
      this.addStatic(500 + id, label, 44, y + 3, labelW, 22, { font: this.fontSmall });
      this.addEdit(id, value, 168, y, w, 29, opts);
    };
    row(222, 'SIP 用户名', J.username, '', 180);
    row(251, 'SIP 密码', J.password, '', 180, { password: true });
    this.addStatic(104, '留空 = 不修改已存密码', 356, 254, 162, 22, { font: this.fontTiny, color: this.mutedColor });
    row(282, '注册服务器', J.server, '', 160, {}, 118);
    this.addStatic(105, '端口', 336, 285, 38, 22, { font: this.fontSmall });
    this.addEdit(J.serverPort, '5060', 376, 282, 72, 29, { number: true });
    row(311, '手动 SIP 出站代理', J.proxyHost, '', 160, {}, 118);
    this.addStatic(106, '端口', 336, 314, 38, 22, { font: this.fontSmall });
    this.addEdit(J.proxyPort, '5060', 376, 311, 72, 29, { number: true });
    row(340, '本地 SIP 端口', J.sipPort, '5060', 68, { number: true }, 118);
    this.addStatic(107, '抖动 ms', 252, 343, 62, 22, { font: this.fontSmall });
    this.addEdit(J.jitter, '200', 316, 340, 62, 29, { number: true });
    this.addStatic(108, '日志', 398, 343, 36, 22, { font: this.fontSmall });
    this.addCombo(J.logLevel, LOG_LEVELS, 1, 438, 340, 64, 120);
    row(370, '线路国家', J.country, 'USA', 76, {}, 118);
    this.addStatic(109, '如 USA / CHN，作为 -c 参数', 254, 373, 260, 22, { font: this.fontTiny, color: this.mutedColor });
    this.addStatic(110, 'DTE 模式', 44, 402, 118, 22, { font: this.fontSmall });
    this.addCombo(J.dteMode, ['com2com 虚拟串口（默认）', '已有 COM 串口', '本机 TCP'], 0, 168, 399, 260, 140);
    row(430, 'DTE 地址', J.dteAddress, '127.0.0.1:2323', 244, {}, 118);
    this.addStatic(111, 'com2com: 自动\nTCP: host:port', 420, 431, 120, 32, { font: this.fontTiny, color: this.mutedColor });
    this.addCheckbox(J.sipTcp, '允许 SIP over TCP', 44, 463, 182, 24, false, this.fontSmall);
    this.addCheckbox(J.sipT38, '允许 T.38 传真（SIP_T38，默认开启）', 244, 463, 260, 24, true, this.fontSmall);
    this.addStatic(112, 'SIP 冗余', 44, 494, 112, 22, { font: this.fontSmall });
    this.addCombo(J.sipRed, RED_LEVELS, 2, 168, 491, 66, 120);
    this.addStatic(113, '0–3，默认 2', 244, 494, 260, 22, { font: this.fontTiny, color: this.mutedColor });
    this.addStatic(114, 'V.91 限速 K', 44, 524, 112, 22, { font: this.fontSmall });
    this.addEdit(J.dspK, '', 168, 521, 68, 29, { number: true });
    this.addStatic(115, '留空=默认，1–41；数值越小越稳', 244, 524, 270, 22, { font: this.fontTiny, color: this.mutedColor });
    this.addButton(J.save, '保存设置', 44, 558, 140, 34);
    this.addStatic(116, '密码留空不修改。保存后若 D-Modem 正在运行，会询问是否立即重启。', 196, 557, 322, 42, { font: this.fontTiny, color: this.mutedColor });

    this.addGroupBox(J.logGroup, '运行日志（自动刷新）', 540, 196, 452, 430);
    this.addStatic(J.logHint, '当前日志（最多显示末尾 64 KB；密码已脱敏）', 556, 220, 420, 22, { font: this.fontSmall, color: this.mutedColor });
    this.addEdit(J.log, '', 552, 244, 428, 330, { multiline: true, readOnly: true, verticalScroll: true, font: this.fontLog });
    this.addCheckbox(J.autoRefresh, '自动刷新', 556, 586, 140, 24, true, this.fontSmall);
    this.addButton(J.refreshLog, '刷新日志', 852, 582, 124, 30, { font: this.fontSmall });

    // 网络路径：三个开关默认关闭 = 强制直连（SIP/RTP 只绑定直连网卡接口）。
    this.addGroupBox(J.networkGroup, '网络路径（三个开关默认关闭 = 强制直连，仅绑定直连网卡接口）', 28, 632, W - 56, 132);
    this.addCheckbox(J.toggleProxy, '使用 Windows 系统代理服务器', 44, 658, 244, 24, false, this.fontSmall);
    this.addCheckbox(J.togglePpp, '允许 PPP / 拨号连接', 294, 658, 208, 24, false, this.fontSmall);
    this.addCheckbox(J.toggleVpn, '允许 VPN 隧道', 512, 658, 170, 24, false, this.fontSmall);
    this.addButton(J.refreshNetwork, '刷新网络状态', 838, 654, 152, 30, { font: this.fontSmall });
    this.addStatic(J.networkState, '', 44, 684, W - 88, 40, { font: this.fontTiny, color: this.mutedColor });
    this.addStatic(J.networkPath, '当前实际生效的网络路径：正在检测…', 44, 728, W - 88, 30, { font: this.fontSmall });

    // 连接速率：来自 dmodemd 的实时连接统计（DMODEM_STATUS_FILE），每 0.7 秒刷新。
    this.addGroupBox(J.rateGroup, '连接速率（D-Modem 实时连接统计 · 每 0.7 秒刷新）', 28, 770, W - 56, 100);
    this.addStatic(J.rateMain, '未连接 / 0 Kbps', 44, 794, 470, 34, { font: this.fontHeading, color: this.mutedColor });
    this.addStatic(J.rateDetail, '', 520, 786, W - 560, 46, { font: this.fontSmall });
    this.addStatic(J.rateHint, '速率来自 dmodemd 核心的实时状态（与 ATI11 同源）：上行=本机发送 tx，下行=接收 rx，单位 Kbps；协议显示当前调制、纠错与压缩。', 44, 833, W - 88, 34, { font: this.fontTiny, color: this.mutedColor });

    // 扬声器监听：默认打开。D-Modem 摘机通话时，dmodemd 把双向音频发到本地面板端口；
    // 勾选时用 waveOut 播放握手音，取消勾选立即停声（无需重启 D-Modem）。
    this.addGroupBox(J.monitorGroup, '扬声器监听（默认打开）', 28, 876, W - 56, 74);
    this.addCheckbox(J.speakerMonitor, '打开扬声器监听', 44, 900, 180, 24, true, this.fontSmall);
    this.addStatic(J.monitorState, '监听已开启：D-Modem 摘机后，将用扬声器实时播放握手音。', 232, 900, 740, 24, { font: this.fontTiny, color: this.mutedColor });
    this.addStatic(123, 'D-Modem 摘机通话时，扬声器实时播放握手音：左声道=对方，右声道=D-Modem。取消勾选立即静音（无需重启）。', 44, 926, 920, 20, { font: this.fontTiny, color: this.mutedColor });

    const com2comSigner = process.arch === 'ia32' ? 'CyberCircuits i386' : 'Microsoft WHCP';
    this.addGroupBox(J.com2comGroup, t('com2com 状态（com0com 3.0.0.0 · ' + com2comSigner + ' 签名）', 'com2com status (com0com 3.0.0.0 · ' + com2comSigner + ' signed)'), 28, 956, W - 56, 86);
    this.addStatic(J.com2comStatus, 'com2com 状态：正在检查…', 44, 976, W - 190, 62, { font: this.fontSmall, color: this.mutedColor });
    this.addButton(J.refreshCom2com, '刷新 com2com 状态', 838, 976, 152, 30, { font: this.fontSmall });

    // JavaScript 启动方式：内置保底引擎（Node Legacy）+ 本机外部 Node.js/Bun 检测（只读展示）。
    this.addStatic(J.engineLabel, 'JavaScript 启动方式：正在检测…', 28, 1045, 820, 20, { font: this.fontTiny, color: this.mutedColor });
    this.addButton(J.engineRefresh, '检测外部 JS 引擎', 860, 1041, 132, 24, { font: this.fontTiny, });
  }

  /** 显示当前内置 JS 引擎（Node Legacy 保底引擎）与本机检测到的外部 Node.js / Bun（只读展示，不会替换本进程）。 */
  private refreshEngineInfo(force = false): void {
    try {
      const info = bundledEngineInfo();
      const exts = detectExternalEngines(force);
      const builtinText = isHostedByLauncher()
        ? t('JavaScript 启动方式：外部 Node.js（NoNode 启动器，不内置 Node） ', 'JavaScript launch mode: external Node.js (NoNode launcher, no bundled Node) ') + info.label
        : t('JavaScript 启动方式：内置 ', 'JavaScript launch mode: built-in ') + info.label + t('（保底引擎）', ' (fallback engine)');
      const extText = exts.length
        ? t(' · 外部引擎：', ' · External engines: ') + exts.map((e) => e.name + ' ' + e.version).join(', ')
        : t(' · 未检测到外部 Node.js / Bun（内置引擎即可运行）', ' · No external Node.js / Bun detected (the built-in engine is enough)');
      this.setControlText(J.engineLabel, builtinText + extText);
    } catch {
      try { this.setControlText(J.engineLabel, t('JavaScript 启动方式：', 'JavaScript launch mode: ') + bundledEngineInfo().label); } catch { /* ignore */ }
    }
  }

  /** 读取 com2com 驱动 / 虚拟串口 / 调制解调器的当前状态（只读探测，不需要管理员权限）。 */
  private refreshCom2Com(): void {
    try {
      const env = probeCom2Com();
      const lines = com2comStatusLines(env, this.cfg);
      this.setControlText(J.com2comStatus, lines.join('\r\n'));
      // 不能只看有没有 '→'：有待修正项的调制解调器行同样带箭头。用和安装器相同的
      // 就绪判定，绿色只代表驱动、端口对和系统调制解调器全部通过。
      const dte = (this.cfg.dteAddress || '').trim();
      const peer = (this.cfg.com2comPeerPort || '').trim();
      const allGood = env.whcpInstalled && env.ports.length >= 2 &&
        com2comReadinessProblems(env, dte, peer).length === 0 &&
        modemReadinessProblems(env, peer).length === 0;
      this.setColor(J.com2comStatus, allGood ? this.greenColor : this.mutedColor);
    } catch (err) {
      this.setControlText(J.com2comStatus, 'com2com 状态：读取失败 — ' + errorMessage(err));
      this.setColor(J.com2comStatus, this.redColor);
    }
  }

  /** 探测 Windows 网络：直连网卡、活动 VPN/PPP 接口、系统代理设置。 */
  private applyNetProbe(probe: NetProbe): void {
    this.netProbe = probe;
    if (probe.error) {
      // probeNet 自己会吞掉异常、返回带 error 的空探测；不能把它当成“没找到任何网卡”来显示。
      this.setControlText(J.networkState, '网络路径探测失败：' + probe.error);
      this.setColor(J.networkState, this.redColor);
    } else {
      this.setControlText(J.networkState, networkAvailabilityText(probe));
      this.setColor(J.networkState, this.mutedColor);
    }
    this.updateNetworkPathDisplay();
  }

  private refreshNetwork(): void {
    try {
      this.applyNetProbe(probeNet(runPowerShell, 30000));
    } catch (err) {
      this.setControlText(J.networkState, '网络路径探测失败：' + errorMessage(err));
      this.setColor(J.networkState, this.redColor);
      this.updateNetworkPathDisplay();
    }
  }

  /** 运行中显示监督进程写进 state.json 的“实际生效”路径；未运行时显示按当前配置与探测结果预演的路径。 */
  private updateNetworkPathDisplay(): void {
    if (!this.configReady) return;
    try {
      const state = readRuntimeState(this.installDir);
      const active = isStateActive(state);
      if (active && state?.network) {
        const pending = !!state.configHash && state.configHash !== configHash(this.cfg);
        this.setControlText(J.networkPath, '当前实际生效的网络路径：' + state.network.detail + (pending ? '（配置已改，重启后生效）' : ''));
        this.setColor(J.networkPath, pending ? this.orangeColor : this.greenColor);
        return;
      }
      const plan = this.netProbe ? planNetwork(this.cfg, this.netProbe) : null;
      if (plan && !plan.ok) {
        this.setControlText(J.networkPath, '当前网络路径不可用：' + (plan.message || '未知原因'));
        this.setColor(J.networkPath, this.redColor);
      } else if (plan) {
        const warn = plan.warnings.length ? '\r\n提示：' + plan.warnings.join(' ') : '';
        this.setControlText(J.networkPath, '当前实际生效的网络路径：尚未启动 → 启动后将生效：' + plan.detail + warn);
        this.setColor(J.networkPath, this.mutedColor);
      } else {
        this.setControlText(J.networkPath, '当前实际生效的网络路径：正在等待网络检测…');
        this.setColor(J.networkPath, this.mutedColor);
      }
    } catch (err) {
      this.setControlText(J.networkPath, '读取网络路径失败：' + errorMessage(err));
      this.setColor(J.networkPath, this.redColor);
    }
  }

  /** 每 0.7 秒读取 dmodemd 写出的实时连接统计文件（纯读文件，不做 PowerShell 探测）。 */
  private refreshRate(): void {
    const state = readRuntimeState(this.installDir);
    const active = isStateActive(state) && state?.status === 'running';
    const server = (this.cfg.serverHost || '未配置') + ':' + (this.cfg.serverPort || '');
    let live = active ? readLiveStatusFile(getPaths(this.installDir).liveStatus) : null;
    if (live && Date.now() - live.ts > 8000) live = null; // 文件太旧：视为无连接
    let main: string;
    let detail: string;
    let color: number;
    if (active && live && live.link === 'online') {
      const up = (live.txRate / 1000).toFixed(1);
      const down = (live.rxRate / 1000).toFixed(1);
      main = '↑ 上行 ' + up + ' Kbps　↓ 下行 ' + down + ' Kbps';
      const parts = [live.modulation || '未知调制', live.protocol, live.compression].filter((s) => s && !/^none$/i.test(s));
      detail = '连接状态：' + (live.fax ? '传真中' : '已连接') + ' · 对端服务器：' + server + '\r\n协议：' + (parts.join(' · ') || '—');
      color = this.greenColor;
    } else {
      main = active && live?.link === 'connecting' ? '正在连接… / 0 Kbps' : '未连接 / 0 Kbps';
      const labels: Record<string, string> = { idle: '未连接', connecting: '正在连接', online: '已连接', hangingup: '正在挂断' };
      const st = active ? (live ? (labels[live.link] || live.link) : '正在等待统计…') : '未连接（D-Modem 未运行）';
      detail = '连接状态：' + st + ' · 对端服务器：' + server;
      color = this.mutedColor;
    }
    const key = main + '|' + detail + '|' + color;
    if (key === this.lastRateKey) return;
    this.lastRateKey = key;
    this.setControlText(J.rateMain, main);
    this.setControlText(J.rateDetail, detail);
    this.setColor(J.rateMain, color);
  }

  // ---- 更新检查：每次启动自动检查一次；右上角“检查更新”可手动检查 ----
  private setUpdateButtonBusy(busy: boolean): void {
    this.setEnabled(J.checkUpdate, !busy);
    this.setControlText(J.checkUpdate, busy ? '检查更新…' : '检查更新');
  }

  private startUpdateCheck(manual: boolean): void {
    if (!this.updater.request(manual)) {
      if (manual) this.messageBox('无法启动更新检查。请稍后重试。', 'D-Modem 检查更新', C.MB_OK | C.MB_ICONWARNING);
      return;
    }
    this.setUpdateButtonBusy(true);
    this.setControlText(J.versionLabel, '当前版本 ' + APP_VERSION_LABEL);
    this.setColor(J.versionLabel, this.mutedColor);
  }

  private pollUpdateCheck(): void {
    const done = this.updater.poll();
    if (!done) return;
    this.setUpdateButtonBusy(false);
    this.handleUpdateResult(done.result, done.manual);
  }

  private handleUpdateResult(result: UpdateCheckResult, manual: boolean): void {
    try { appendUpdateLog(path.join(getPaths(this.installDir).logsDir, 'update-check.log'), result, manual); } catch { /* ignore */ }
    if (!result.ok || !result.info) {
      if (manual) this.messageBox('检查更新失败：' + (result.error || '未知错误') + '\n\n请检查网络连接后重试。', 'D-Modem 检查更新', C.MB_OK | C.MB_ICONWARNING);
      return;
    }
    const info = result.info;
    if (result.updateAvailable) {
      this.setControlText(J.versionLabel, '发现新版本 v' + info.version);
      this.setColor(J.versionLabel, this.orangeColor);
      const answer = this.messageBox(buildUpdateAvailableText(info), 'D-Modem 发现新版本 v' + info.version, C.MB_YESNO | C.MB_ICONINFORMATION);
      if (answer === C.IDYES && !openUrlInBrowser(info.downloadUrl)) {
        this.messageBox('无法自动打开浏览器。请手动打开下面的地址下载新版安装器：\n' + info.downloadUrl, 'D-Modem 检查更新', C.MB_OK | C.MB_ICONINFORMATION);
      }
    } else {
      this.setControlText(J.versionLabel, APP_VERSION_LABEL + ' · 已是最新');
      this.setColor(J.versionLabel, this.greenColor);
      if (manual) this.messageBox(buildUpToDateText(info), 'D-Modem 检查更新', C.MB_OK | C.MB_ICONINFORMATION);
    }
  }

  private loadInitialConfig(): void {
    try {
      this.cfg = loadConfig(this.installDir);
      this.configReady = true;
      this.configError = '';
    } catch (err) {
      this.cfg = defaultConfig();
      this.configReady = false;
      this.configError = errorMessage(err);
    }
    this.applyConfigToFields();
    this.setControlText(J.configSummary, this.configReady ? publicSummary(this.cfg) : '配置不可用：请检查并重新保存设置');
    if (!this.configReady) {
      this.setControlText(J.statusLabel, '状态：配置读取失败');
      this.setColor(J.statusLabel, this.redColor);
      this.setControlText(J.statusDetail, this.configError);
      this.setControlText(J.notice, '请修复下方设置并点击“保存设置”，或重新运行安装程序。');
      this.setColor(J.notice, this.redColor);
    }
  }

  private applyConfigToFields(): void {
    const c = this.cfg;
    this.setControlText(J.username, c.username);
    this.setControlText(J.password, '');
    this.setControlText(J.server, c.serverHost);
    this.setControlText(J.serverPort, String(c.serverPort));
    this.setControlText(J.proxyHost, c.proxyHost);
    this.setControlText(J.proxyPort, c.proxyPort === null ? '5060' : String(c.proxyPort));
    this.setControlText(J.sipPort, String(c.sipPort));
    this.setControlText(J.jitter, String(c.jitterMs));
    this.setComboSelection(J.logLevel, Math.max(0, Math.min(3, c.logLevel)));
    this.setControlText(J.country, c.country);
    this.setComboSelection(J.dteMode, c.dteMode === 'com2com' ? 0 : c.dteMode === 'com' ? 1 : 2);
    if (c.dteMode === 'com2com') {
      this.setControlText(J.dteAddress, c.dteAddress ? (c.dteAddress + (c.com2comPeerPort ? '  ⇄  ' + c.com2comPeerPort : '')) : '安装时自动分配');
      this.setEnabled(J.dteAddress, false);
    } else {
      this.setControlText(J.dteAddress, c.dteAddress);
      this.setEnabled(J.dteAddress, true);
    }
    this.setChecked(J.sipTcp, c.sipTcp);
    this.setChecked(J.sipT38, c.sipT38);
    this.setComboSelection(J.sipRed, Math.max(0, Math.min(3, c.sipRed)));
    this.setControlText(J.dspK, c.dspV91K);
    this.setChecked(J.toggleProxy, !!c.netUseSystemProxy);
    this.setChecked(J.togglePpp, !!c.netAllowPpp);
    this.setChecked(J.toggleVpn, !!c.netAllowVpn);
    // 设置里的 SIP / DTE 端口若与监听端口相撞会自动挪一位：让监听跟随新端口。
    if (this.monitor) this.monitor.setPort(monitorPortFor(this.installDir, this.cfg));
  }

  private collectForm(): DModemConfig {
    const proxyHost = this.getControlText(J.proxyHost).trim();
    const newPass = this.getControlText(J.password);
    const lv = this.getComboSelection(J.logLevel);
    const dm = this.getComboSelection(J.dteMode);
    const mode = dm === 0 ? 'com2com' : dm === 1 ? 'com' : 'tcp';
    const com2com = mode === 'com2com';
    const red = this.getComboSelection(J.sipRed);
    return {
      ...this.cfg,
      username: this.getControlText(J.username).trim(),
      password: newPass || this.cfg.password,
      serverHost: this.getControlText(J.server).trim(),
      serverPort: numericField(this.getControlText(J.serverPort)),
      proxyHost,
      proxyPort: proxyHost ? numericField(this.getControlText(J.proxyPort)) : null,
      sipPort: numericField(this.getControlText(J.sipPort)),
      jitterMs: numericField(this.getControlText(J.jitter)),
      logLevel: lv,
      country: this.getControlText(J.country).trim().toUpperCase(),
      dteMode: mode,
      dteAddress: com2com ? (this.cfg.dteMode === 'com2com' ? this.cfg.dteAddress : '') : this.getControlText(J.dteAddress).trim(),
      com2comPeerPort: com2com ? (this.cfg.dteMode === 'com2com' ? this.cfg.com2comPeerPort : '') : '',
      sipTcp: this.getChecked(J.sipTcp),
      sipT38: this.getChecked(J.sipT38),
      sipRed: red,
      dspV91K: this.getControlText(J.dspK).trim(),
      netUseSystemProxy: this.getChecked(J.toggleProxy),
      netAllowPpp: this.getChecked(J.togglePpp),
      netAllowVpn: this.getChecked(J.toggleVpn),
    };
  }

  /** 安装器或另一个控制面板改了 config.env 时：表单没有被改过就自动重读；有未保存修改则只提醒，不覆盖。 */
  private syncConfigFromDisk(): void {
    let disk: DModemConfig;
    try { disk = loadConfig(this.installDir); } catch { return; }
    if (this.configReady && configHash(disk) === configHash(this.cfg)) return;
    const formEqualsCfg = JSON.stringify(this.collectForm()) === JSON.stringify(this.cfg);
    if (!formEqualsCfg) {
      const h = configHash(disk);
      if (this.lastExternalWarnHash !== h) {
        this.lastExternalWarnHash = h;
        this.setControlText(J.notice, '配置文件已被其他程序修改；当前表单的修改尚未保存，未自动覆盖。');
        this.setColor(J.notice, this.orangeColor);
        this.lastNoticeWasPending = false;
      }
      return;
    }
    this.cfg = disk;
    this.configReady = true;
    this.configError = '';
    this.applyConfigToFields();
    this.setControlText(J.configSummary, publicSummary(this.cfg));
    this.setControlText(J.notice, '配置文件已由其他程序更新，已自动重新读取。');
    this.setColor(J.notice, this.accentColor);
    this.lastNoticeWasPending = false;
    this.lastExternalWarnHash = '';
  }

  private refreshState(): void {
    this.syncConfigFromDisk();
    if (!this.configReady) {
      this.setEnabled(J.start, false); this.setEnabled(J.stop, false); this.setEnabled(J.restart, false);
      return;
    }
    const cfgHash = configHash(this.cfg);
    const state = readRuntimeState(this.installDir);
    const active = isStateActive(state);
    const sum = stateSummary(state, cfgHash);
    const guard = !active && Date.now() < this.startGuardUntil && (!state || state.status !== 'error');
    let label = '状态：' + sum.label;
    let detail = sum.detail;
    let color: number = this.mutedColor;
    if (guard) { label = '状态：正在启动…'; detail = '正在等待 D-Modem 启动并读取配置。'; color = this.orangeColor; label = '● ' + label.replace('状态：', ''); }
    else if (!active) {
      label = (!state || state.status === 'stopped' ? '○ 状态：' : '✕ 状态：') + sum.label;
      detail = sum.detail; color = state?.status === 'error' ? this.redColor : this.mutedColor;
    } else if (sum.pendingRestart) {
      label = '● 状态：' + sum.label; color = this.orangeColor;
    } else if (state?.status === 'starting' || state?.status === 'stopping') {
      label = '● 状态：' + sum.label; color = this.orangeColor;
    } else {
      label = '● 状态：运行中'; color = this.greenColor;
    }
    this.setControlText(J.statusLabel, label);
    this.setColor(J.statusLabel, color);
    this.setControlText(J.statusDetail, detail);
    this.setControlText(J.configSummary, publicSummary(this.cfg));
    const runningActive = active && (state?.status === 'running' || state?.status === 'starting' || state?.status === 'stopping');
    this.setEnabled(J.start, !active && !guard);
    this.setEnabled(J.stop, active && state?.status !== 'stopping');
    this.setEnabled(J.restart, active && state?.status === 'running');
    if (this.noticeIsStarting) {
      if (active && state?.status === 'running') {
        this.noticeIsStarting = false;
        this.setControlText(J.notice, 'D-Modem 已启动并正在运行。');
        this.setColor(J.notice, this.greenColor);
      } else if (!guard && state && (state.status === 'error' || state.status === 'stopped')) {
        this.noticeIsStarting = false;
        this.setControlText(J.notice, state.status === 'error' ? '启动失败，请查看右侧日志。' : 'D-Modem 已停止。');
        this.setColor(J.notice, state.status === 'error' ? this.redColor : this.mutedColor);
      }
    }
    if (sum.pendingRestart) {
      this.setControlText(J.notice, '设置已更改：点击“重启 D-Modem”后，新配置才会生效。');
      this.setColor(J.notice, this.orangeColor);
      this.lastNoticeWasPending = true;
    } else if (this.lastNoticeWasPending) {
      this.lastNoticeWasPending = false;
      if (runningActive && state?.status === 'running') {
        this.setControlText(J.notice, '新配置已生效：D-Modem 正在运行。');
        this.setColor(J.notice, this.greenColor);
      } else {
        this.setControlText(J.notice, '');
      }
    }
    this.updateNetworkPathDisplay();
  }

  private refreshLog(force: boolean): void {
    if (!force && !this.getChecked(J.autoRefresh)) return;
    const p = getPaths(this.installDir);
    const raw = safeReadLogTail(p.log, 64 * 1024, this.cfg);
    const text = raw.trim() ? raw.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n') : '（暂无日志。点击“一键启动 D-Modem”后，这里会显示运行日志。）';
    if (text === this.lastLogText) return;
    this.lastLogText = text;
    this.setLogText(J.log, text);
  }

  private persistSettings(): void {
    const candidate = this.collectForm();
    const issues = validateConfig(candidate, { requirePassword: false });
    if (!candidate.password) issues.unshift({ field: 'password', message: '请填写 SIP 密码（已保存的密码为空）。', blocking: true });
    if (blockingIssues(issues).length) {
      this.messageBox(blockingIssues(issues).map((i) => i.message).join('\n'), '设置未保存', C.MB_OK | C.MB_ICONWARNING);
      return;
    }
    if (com2comPairMissing(candidate)) {
      this.messageBox('当前 DTE 模式是 com2com 虚拟串口，但还没有分配端口对。\n请重新运行安装器完成 com2com 安装，或把 DTE 模式改为“本机 TCP”后再保存。', '设置未保存', C.MB_OK | C.MB_ICONWARNING);
      return;
    }
    // 网络路径开关：保存前按当前 Windows 状态验证所选路径是否真的可用。
    const probeForSave = probeNet(runPowerShell, 30000);
    this.applyNetProbe(probeForSave);
    const netPlan = planNetwork(candidate, probeForSave);
    if (!netPlan.ok) {
      this.messageBox('设置未保存：' + (netPlan.message || '网络路径不可用'), '网络路径不可用', C.MB_OK | C.MB_ICONWARNING);
      return;
    }
    let diskCfg: DModemConfig | null = null;
    try { diskCfg = loadConfig(this.installDir); } catch { /* ignore */ }
    if (diskCfg && configHash(diskCfg) !== configHash(this.cfg)) {
      const proceed = this.confirm('配置文件已被其他程序（例如重新运行的安装器或另一个控制面板）修改。\n继续保存会用当前表单里的值覆盖这些修改。\n\n是否继续保存？', '配置已被外部修改');
      if (!proceed) return;
    }
    const oldHash = configHash(this.cfg);
    const newHash = configHash(candidate);
    const stateBefore = readRuntimeState(this.installDir);
    const wasRunning = isStateActive(stateBefore) && stateBefore?.status === 'running';
    try {
      saveConfig(this.installDir, candidate);
    } catch (err) {
      this.messageBox('保存失败，设置没有写入：' + errorMessage(err), 'D-Modem 控制面板', C.MB_OK | C.MB_ICONERROR);
      return;
    }
    this.cfg = candidate;
    this.configReady = true;
    this.configError = '';
    this.applyConfigToFields();
    this.setControlText(J.configSummary, publicSummary(this.cfg));
    if (wasRunning && oldHash !== newHash) {
      this.lastNoticeWasPending = true;
      this.noticeIsStarting = false;
      this.setControlText(J.notice, '设置已保存，但 D-Modem 正在运行：点击“重启 D-Modem”后新配置才会生效。');
      this.setColor(J.notice, this.orangeColor);
      const doRestart = this.confirm('设置已保存。\nD-Modem 正在运行，需要重启后新配置才会生效。\n是否现在重启 D-Modem？', 'D-Modem 控制面板');
      if (doRestart) { this.lastNoticeWasPending = false; this.restartAndNotice(); }
    } else if (wasRunning) {
      this.messageBox('设置已保存。当前运行中的配置不需要重启。', 'D-Modem 控制面板', C.MB_OK | C.MB_ICONINFORMATION);
      this.noticeIsStarting = false;
      this.setControlText(J.notice, '设置已保存；当前运行中的配置无需重启。');
      this.setColor(J.notice, this.greenColor);
    } else {
      this.messageBox('设置已保存。\n点击“一键启动 D-Modem”即可使用新配置。', 'D-Modem 控制面板', C.MB_OK | C.MB_ICONINFORMATION);
      this.noticeIsStarting = false;
      this.setControlText(J.notice, '设置已保存。点击“一键启动 D-Modem”即可使用新配置。');
      this.setColor(J.notice, this.greenColor);
      this.lastNoticeWasPending = false;
    }
    this.refreshState();
    this.refreshLog(true);
  }

  private startAndNotice(): void {
    const r = startModem(this.installDir, appExecutablePath());
    if (!r.ok) { this.messageBox(r.message, '启动失败', C.MB_OK | C.MB_ICONERROR); this.setControlText(J.notice, r.message); this.setColor(J.notice, this.redColor); return; }
    this.startGuardUntil = Date.now() + 3000;
    this.lastNoticeWasPending = false;
    this.noticeIsStarting = true;
    this.setControlText(J.notice, r.message); this.setColor(J.notice, this.accentColor);
    this.refreshState();
  }

  private stopAndNotice(): void {
    this.startGuardUntil = 0;
    this.noticeIsStarting = false;
    const r = stopModem(this.installDir);
    if (!r.ok) { this.messageBox(r.message, '停止失败', C.MB_OK | C.MB_ICONERROR); this.setControlText(J.notice, r.message); this.setColor(J.notice, this.redColor); return; }
    this.setControlText(J.notice, r.message); this.setColor(J.notice, this.greenColor);
    this.refreshState(); this.refreshLog(true);
  }

  private restartAndNotice(): void {
    this.startGuardUntil = 0;
    const r = restartModem(this.installDir, appExecutablePath());
    if (!r.ok) { this.messageBox(r.message, '重启失败', C.MB_OK | C.MB_ICONERROR); this.setControlText(J.notice, r.message); this.setColor(J.notice, this.redColor); return; }
    this.startGuardUntil = Date.now() + 3000;
    this.noticeIsStarting = true;
    this.setControlText(J.notice, '正在重启 D-Modem…'); this.setColor(J.notice, this.accentColor);
    this.refreshState();
  }

  private onMonitorState(text: string, level: 'idle' | 'active' | 'error'): void {
    this.setControlText(J.monitorState, text);
    this.setColor(J.monitorState, level === 'error' ? this.redColor : level === 'active' ? this.greenColor : this.mutedColor);
  }

  /** 写入全局界面语言偏好；当前窗口不重建，重新打开后生效。 */
  private toggleLanguage(): void {
    const next = getUiLang() === 'en' ? 'zh' : 'en';
    persistUiLang(next);
    this.setControlTextRaw(J.lang, next === 'en' ? '中文' : 'English');
    this.messageBox(
      next === 'en' ? '界面语言已设为 English。关闭并重新打开本窗口后生效。' : 'Interface language set to 中文. Close and reopen this window to apply.',
      this.title,
      C.MB_OK | C.MB_ICONINFORMATION,
    );
  }

  private handleCommand(id: number, notification: number): void {
    if (id === J.lang) { this.toggleLanguage(); return; }
    if (id === J.speakerMonitor) { this.monitor?.setEnabled(this.getChecked(J.speakerMonitor)); return; }
    if (id === J.checkUpdate) { this.startUpdateCheck(true); return; }
    if (id === J.start) { this.startAndNotice(); return; }
    if (id === J.stop) { this.stopAndNotice(); return; }
    if (id === J.restart) { this.restartAndNotice(); return; }
    if (id === J.refreshLog) { this.refreshLog(true); return; }
    if (id === J.autoRefresh) { if (this.getChecked(J.autoRefresh)) this.refreshLog(true); return; }
    if (id === J.save) { this.persistSettings(); return; }
    if (id === J.refreshCom2com) { this.refreshCom2Com(); return; }
    if (id === J.refreshNetwork) { this.refreshNetwork(); return; }
    if (id === J.engineRefresh) { this.refreshEngineInfo(true); return; }
    if (id === J.dteMode && notification === C.CBN_SELCHANGE) {
      const cur = this.getControlText(J.dteAddress).trim();
      const sel = this.getComboSelection(J.dteMode);
      if (sel === 0) { this.setControlText(J.dteAddress, '安装时自动分配'); this.setEnabled(J.dteAddress, false); }
      else if (sel === 1) { this.setEnabled(J.dteAddress, true); if (!/^COM\d+$/i.test(cur)) this.setControlText(J.dteAddress, 'COM5'); }
      else { this.setEnabled(J.dteAddress, true); if (!/^[^:\s]+:\d+$/.test(cur)) this.setControlText(J.dteAddress, '127.0.0.1:2323'); }
    }
  }
}

export function runPanel(installDir: string): void {
  const app = new PanelApp(installDir);
  app.runMessageLoop();
}
