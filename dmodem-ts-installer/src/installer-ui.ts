import { existsSync, statSync } from 'node:fs';
import { spawn } from 'node:child_process';
import * as os from 'node:os';
import * as path from 'node:path';
import { NativeWindow } from './ui';
import { APP_VERSION_LABEL, UpdateCheckRunner, appendUpdateLog, buildUpdateAvailableText, buildUpToDateText, openUrlInBrowser } from './update';
import { C } from './win32';
import {
  defaultInstallDir, detectDependencies, formatDependencyReport, getPaths, loadConfig, performInstall,
  runPowerShell, startModem, testDirectoryWritable, UserFacingError, errorMessage, friendlyFsError,
} from './core';
import { APP_EXE_BASENAME, blockingIssues, defaultConfig, numericField, publicSummary, validateConfig } from './config';
import { formatCom2ComResult } from './com2com';
import { TutorialWindow } from './tutorial-ui';
import type { DependencyReport, InstallResult } from './core';
import type { UpdateCheckResult } from './update';
import type { DModemConfig, DteMode, ValidationIssue } from './types';
import { getUiLang, isEnglishUi, persistUiLang, t } from './i18n';
import { parseWindowsRelease } from './winver';

const W = 840;
const H = 640;
const I = {
  primary: 1, back: 2, cancel: 3, topTitle: 4, step: 5, rule: 6, pageTitle: 7, subtitle: 8, footerNote: 9, footerLine: 10,
  welcomeLead: 110, welcomeGroup: 111, welcomeBody: 112, welcomeNotice: 113, welcomeLicense: 114,
  pathEdit: 120, browse: 121, dirError: 122, dirHint: 123, dirGroup: 124, dirInfo: 125,
  username: 130, password: 131, server: 132, serverPort: 133, proxyHost: 134, proxyPort: 135, sipError: 136,
  sipHint: 137, sipGroup: 138, sipInfo: 139,
  prefSipPort: 140, prefJitter: 141, prefLog: 142, prefCountry: 143, prefDteMode: 144, prefDteAddress: 145,
  prefSipRed: 146, prefSipTcp: 147, prefSipT38: 148, prefDspK: 149, prefError: 150,
  report: 160, recheck: 161, checkSummary: 162,
  progress: 170, installStatus: 171, installHint: 172,
  doneSummary: 180, doneSecondary: 181, doneLead: 182, tutorial: 184,
  checkUpdate: 11, lang: 12,
};

function psQuote(s: string): string { return "'" + s.replace(/'/g, "''") + "'"; }

class InstallerApp extends NativeWindow {
  private cfg: DModemConfig = defaultConfig();
  private installDir = defaultInstallDir();
  private defaultDir = defaultInstallDir();
  private page = 0;
  private pageIds = new Map<number, number[]>();
  private report: DependencyReport | null = null;
  private installState: 'idle' | 'installing' | 'failed' | 'done' = 'idle';
  private installed: InstallResult | null = null;
  /** 已经自动读入过 config.env 的目录；换到别的已有配置的目录时要重新读，而不是沿用默认目录的旧值。 */
  private loadedConfigDir: string | null = null;
  private updater = new UpdateCheckRunner();

  constructor() {
    super({ title: 'D-Modem-WinGUI ' + APP_VERSION_LABEL, baseWidth: W, baseHeight: H });
    this.onCommand = (id, notification) => this.handleCommand(id, notification);
    this.onTimer = (id) => { if (id === 2) this.pollUpdateCheck(); };
    this.onCloseRequest = () => true;
    this.onDestroyed = () => this.updater.dispose();
    try { if (existsSync(getPaths(this.defaultDir).config)) { this.cfg = loadConfig(this.defaultDir); this.loadedConfigDir = path.resolve(this.defaultDir); } } catch { this.cfg = defaultConfig(); }
    this.buildUi();
    this.applyConfigToFields();
    this.showPage(0);
    this.show();
    this.setTimer(2, 250);
    this.startUpdateCheck(false);
  }

  private addPageControl(page: number, hwnd: number): number {
    const ids = this.pageIds.get(page) ?? [];
    ids.push(hwnd);
    this.pageIds.set(page, ids);
    return hwnd;
  }
  private byId(id: number): number { return this.getControlHwnd(id); }
  private staticPage(page: number, id: number, text: string, x: number, y: number, w: number, h: number, opts: { font?: number; color?: number } = {}): number {
    const hwnd = this.addStatic(id, text, x, y, w, h, opts);
    this.addPageControl(page, id);
    return hwnd;
  }
  private group(page: number, id: number, text: string, x: number, y: number, w: number, h: number): number {
    this.addGroupBox(id, text, x, y, w, h); this.addPageControl(page, id); return id;
  }
  private edit(page: number, id: number, text: string, x: number, y: number, w: number, h: number, opts: any = {}): number {
    this.addEdit(id, text, x, y, w, h, opts); this.addPageControl(page, id); return id;
  }
  private check(page: number, id: number, text: string, x: number, y: number, w: number, h: number, checked: boolean): number {
    this.addCheckbox(id, text, x, y, w, h, checked); this.addPageControl(page, id); return id;
  }

  private buildUi(): void {
    this.addStatic(I.topTitle, 'D-Modem-WinGUI ' + APP_VERSION_LABEL, 28, 18, 440, 42, { font: this.fontTitle, color: this.accentColor });
    this.addButton(I.lang, isEnglishUi() ? '中文' : 'English', 480, 23, 108, 30, { font: this.fontSmall });
    this.addStatic(I.step, '', W - 28 - 212, 29, 212, 24, { font: this.fontSmall, align: 'right', color: this.mutedColor });
    this.addControl('STATIC', I.rule, '', 28, 72, W - 56, 2, C.SS_ETCHEDHORZ, 0);
    this.addStatic(I.pageTitle, '', 28, 90, W - 56, 34, { font: this.fontHeading, color: this.accentColor });
    this.addStatic(I.subtitle, '', 28, 128, W - 56, 40, { font: this.fontBody, color: this.mutedColor });
    this.addControl('STATIC', I.footerLine, '', 28, 565, W - 56, 2, C.SS_ETCHEDHORZ, 0);
    this.addStatic(I.footerNote, '安装 com2com 驱动时通过 UAC 请求管理员权限 · 不设置开机自启', 132, 582, 304, 36, { font: this.fontSmall, color: this.mutedColor });
    this.addButton(I.checkUpdate, '检查更新', 28, 577, 96, 32, { font: this.fontSmall });
    this.addButton(I.primary, '下一步 >', W - 28 - 150, 577, 150, 34, { default: true });
    this.addButton(I.back, '< 上一步', 548, 577, 104, 34);
    this.addButton(I.cancel, '取消', 442, 577, 96, 34);
    this.addButton(I.doneSecondary, '仅打开控制面板', 482, 577, 170, 34);

    // 0 欢迎
    this.staticPage(0, I.welcomeLead, 'D-Modem 是开源的软件调制解调器：通过 SIP 语音通道收发数据、传真和文本电话，无需调制解调器硬件。\n接下来会检查运行条件、配置 SIP，并把程序、配置和桌面控制面板安装到这台电脑。', 28, 172, W - 56, 56);
    this.group(0, I.welcomeGroup, '将安装到这台电脑', 28, 242, W - 56, 148);
    const com2comSigner = process.arch === 'ia32' ? 'CyberCircuits i386' : 'Microsoft WHCP';
    const welcomeBodyZh = ['•  D-Modem 原版主程序 dmodemd.exe（不修改核心程序）',
      '•  D-Modem 控制面板和启动器（共用同一份 config.env）',
      '•  com2com 虚拟串口驱动（com0com 3.0.0.0，' + com2comSigner + ' 签名，默认启用）',
      '•  桌面快捷方式“D-Modem”与随附使用说明',
      '•  共享配置、运行日志和安装记录'].join('\n');
    const welcomeBodyEn = ['•  D-Modem original main program dmodemd.exe (unmodified)',
      '•  D-Modem Control Panel and launcher (sharing the same config.env)',
      '•  com2com virtual serial port driver (com0com 3.0.0.0, ' + com2comSigner + ' signed, enabled by default)',
      '•  Desktop shortcut "D-Modem" and accompanying instructions',
      '•  Shared configuration, operation log and installation log'].join('\n');
    this.staticPage(0, I.welcomeBody, t(welcomeBodyZh, welcomeBodyEn), 48, 270, W - 80, 110);
    const xpOs = process.platform === 'win32' && parseWindowsRelease(os.release()).major === 5;
    this.staticPage(0, I.welcomeNotice, t('本安装器不会设置开机自启，不写注册表启动项，也不创建计划任务。\nD-Modem 只会在你手动打开控制面板并点击“一键启动”后运行。\n默认安装到当前用户目录；安装 com2com 驱动时会', 'This installer does not configure startup, registry run keys or scheduled tasks.\nD-Modem only runs after you open the Control Panel and click One-Click Start.\nIt installs to the current user directory by default; ') + (xpOs
      ? t('在 Windows XP 上需要以管理员账户运行。', 'on Windows XP an administrator account is required to install the com2com driver.')
      : t('通过 UAC 请求管理员权限。', 'it will request administrator privileges via UAC when installing the com2com driver.')), 28, 398, W - 56, 76, { color: this.accentColor });
    this.staticPage(0, I.welcomeLicense, 'D-Modem 是 AGPL-3.0-only 开源软件。安装程序只负责检测、配置、复制和启动，不修改主程序。', 28, 488, W - 56, 44, { font: this.fontSmall, color: this.mutedColor });

    // 1 安装目录
    this.staticPage(1, 100, '安装目录', 28, 188, 200, 24, { font: this.fontBold });
    this.edit(1, I.pathEdit, this.defaultDir, 28, 214, 628, 32);
    this.addButton(I.browse, '浏览…', 668, 214, 144, 34); this.addPageControl(1, I.browse);
    this.staticPage(1, I.dirError, '', 28, 253, W - 56, 36, { color: this.redColor });
    this.staticPage(1, I.dirHint, '默认位置：' + this.defaultDir + '（当前用户可写，无需管理员权限）', 28, 294, W - 56, 30, { font: this.fontSmall, color: this.mutedColor });
    this.group(1, I.dirGroup, '写入内容', 28, 334, W - 56, 184);
    this.staticPage(1, I.dirInfo, '', 48, 366, W - 94, 140, { font: this.fontSmall });

    // 修正占位换行（避免显示反斜杠空格）
    this.setControlText(I.dirInfo, ['• D-Modem.exe（控制面板与启动器）　• dmodemd.exe（D-Modem 主程序）', '• config.env（安装器与控制面板共用的配置）', '• 使用说明.txt、logs 与 runtime 子目录', '', '支持含空格或中文的路径。若目录已有旧的 D-Modem 配置，会按本向导的填写内容更新。', '不会删除目录里的其他文件。'].join('\n'));

    // 2 SIP
    this.staticPage(2, 200, 'SIP 用户名（分机号 / 账号）*', 28, 184, 330, 24);
    this.edit(2, I.username, '', 28, 206, 330, 30);
    this.staticPage(2, 201, 'SIP 密码 *', 390, 184, 350, 24);
    this.edit(2, I.password, '', 390, 206, 350, 30, { password: true });
    this.staticPage(2, 202, 'SIP 注册服务器（IPv4 或域名）*', 28, 248, 330, 24);
    this.edit(2, I.server, '', 28, 270, 330, 30);
    this.staticPage(2, 203, '注册端口 *', 390, 248, 350, 24);
    this.edit(2, I.serverPort, '5060', 390, 270, 350, 30, { number: true });
    this.staticPage(2, 204, 'SIP 代理服务器（可选）', 28, 312, 330, 24);
    this.edit(2, I.proxyHost, '', 28, 334, 330, 30);
    this.staticPage(2, 205, '代理端口', 390, 312, 350, 24);
    this.edit(2, I.proxyPort, '5060', 390, 334, 350, 30, { number: true });
    this.staticPage(2, I.sipHint, '直连注册服务器时，SIP 代理留空即可。若运营商或网络要求出站代理，请填写代理地址和端口（常用 5060）。', 28, 372, W - 56, 36, { font: this.fontSmall, color: this.mutedColor });
    this.group(2, I.sipGroup, '填写说明', 28, 408, W - 56, 100);
    this.staticPage(2, I.sipInfo, '用户名、密码、注册服务器和端口是 D-Modem 的必填 SIP 配置。密码在屏幕上只显示掩码。\n请仅填写主机名或 IPv4 地址，不要带 sip: 或 http:// 前缀。\n文档提示：域名可能被解析为 IPv6 而无法注册，服务端地址优先填写 IPv4。', 48, 430, W - 94, 72, { font: this.fontSmall, color: this.mutedColor });
    this.staticPage(2, I.sipError, '', 28, 514, W - 56, 44, { font: this.fontSmall, color: this.redColor });

    // 3 常用设置
    const prefs: Array<{ label: string; id: number; x?: number; w?: number; kind: 'edit' | 'combo'; hint: string; items?: string[]; selected?: number; text?: string; number?: boolean }> = [
      { label: '本地 SIP 端口', id: I.prefSipPort, kind: 'edit', w: 120, hint: '本机接收 SIP 的端口：1024–65535，常用 5060', number: true },
      { label: '抖动缓冲（毫秒）', id: I.prefJitter, kind: 'edit', w: 120, hint: '20–1000；现场文档建议 200，两端都设置效果更好', number: true },
      { label: '日志等级', id: I.prefLog, kind: 'combo', w: 260, hint: '0 最少 · 1 基本 · 2 详细 · 3 调试', items: ['0 – 最少', '1 – 基本（推荐）', '2 – 详细', '3 – 调试'], selected: 1 },
      { label: '线路国家代码', id: I.prefCountry, kind: 'edit', w: 120, hint: '例如 USA、CHN；作为 dmodemd -c 参数使用', text: 'USA' },
      { label: 'DTE 模式', id: I.prefDteMode, kind: 'combo', w: 280, hint: '默认 com2com；COM 需已有串口；TCP 免驱动', items: ['com2com 虚拟串口（默认，推荐）', '已有 COM 串口', '本机 TCP（不使用 com2com）'], selected: 0 },
      { label: 'DTE 地址', id: I.prefDteAddress, kind: 'edit', w: 240, hint: 'com2com 时安装时自动分配；TCP 如 127.0.0.1:2323', text: '127.0.0.1:2323' },
      { label: 'SIP 冗余等级', id: I.prefSipRed, kind: 'combo', w: 120, hint: 'SIP_RED：0–3，默认 2（RFC 2198 冗余）', items: ['0', '1', '2', '3'], selected: 2 },
    ];
    let py = 168;
    for (const f of prefs) {
      this.staticPage(3, 340 + (f.id - I.prefSipPort), f.label, 28, py + 3, 190, 24);
      if (f.kind === 'edit') this.edit(3, f.id, f.text ?? '', 230, py, f.w ?? 140, 30, { number: f.number === true });
      else { this.addCombo(f.id, f.items ?? [], f.selected ?? 0, 230, py, f.w ?? 220, 188); this.addPageControl(3, f.id); }
      const hintX = 230 + (f.w ?? 140) + 14;
      this.staticPage(3, 350 + (f.id - I.prefSipPort), f.hint, hintX, py + 4, W - 28 - hintX, 22, { font: this.fontSmall, color: this.mutedColor });
      py += 38;
    }
    this.staticPage(3, 300, '协议选项', 28, py + 3, 190, 24);
    this.check(3, I.prefSipTcp, '允许 SIP over TCP（默认关闭）', 230, py, 250, 26, false);
    this.check(3, I.prefSipT38, '允许 T.38 传真（默认开启）', 474, py, 260, 26, true);
    py += 38;
    this.staticPage(3, 301, 'V.91 限速系数', 28, py + 3, 190, 24);
    this.edit(3, I.prefDspK, '', 230, py, 100, 30, { number: true });
    this.staticPage(3, 302, '留空=默认；DSP_V91_K 取 1–41，数值越小越稳', 370, py + 4, W - 400, 22, { font: this.fontSmall, color: this.mutedColor });
    this.staticPage(3, I.prefError, '', 28, 514, W - 56, 44, { font: this.fontSmall, color: this.redColor });

    // 4 环境检查
    this.edit(4, I.report, '', 28, 180, W - 56, 302, { multiline: true, readOnly: true, verticalScroll: true, font: this.fontSmall });
    this.addButton(I.recheck, '重新检测', 28, 492, 120, 32); this.addPageControl(4, I.recheck);
    this.staticPage(4, I.checkSummary, '', 160, 494, W - 188, 48, { font: this.fontSmall });

    // 5 安装中 / 安装失败
    this.addProgress(I.progress, 28, 230, W - 56, 24); this.addPageControl(5, I.progress);
    this.staticPage(5, I.installStatus, '准备安装…', 28, 268, W - 56, 34, { font: this.fontBold, color: this.accentColor });
    this.staticPage(5, I.installHint, '请稍候，不要关闭窗口。\n安装器会复制文件、写入共享配置、校验主程序并创建桌面 D-Modem 图标。\n若安全软件询问，请允许创建快捷方式或放行安装程序。', 28, 314, W - 56, 84, { font: this.fontSmall, color: this.mutedColor });

    // 6 完成
    this.edit(6, I.doneSummary, '', 28, 182, W - 56, 230, { multiline: true, readOnly: true, verticalScroll: true, font: this.fontSmall });
    this.staticPage(6, I.doneLead, '安装器已把控制面板、dmodemd.exe、共享配置 config.env 和桌面图标写入并校验。\n点击“立即启动 D-Modem”会启动调制解调器并打开控制面板；也可以只打开控制面板稍后启动。\n以后双击桌面的 D-Modem 图标即可进入控制面板。', 28, 426, W - 56, 76, { font: this.fontBody });
    this.staticPage(6, 183, '本安装不会开机自启。需要停止或重启 D-Modem 时，请打开控制面板操作。', 28, 512, W - 56, 28, { font: this.fontSmall, color: this.mutedColor });
    this.addButton(I.tutorial, '调制解调器设置教程', 28, 540, 200, 24, { font: this.fontSmall });
    this.addPageControl(6, I.tutorial);
  }

  private applyConfigToFields(): void {
    const c = this.cfg;
    this.setControlText(I.username, c.username);
    this.setControlText(I.password, c.password);
    this.setControlText(I.server, c.serverHost);
    this.setControlText(I.serverPort, String(c.serverPort));
    this.setControlText(I.proxyHost, c.proxyHost);
    this.setControlText(I.proxyPort, c.proxyPort === null ? '5060' : String(c.proxyPort));
    this.setControlText(I.prefSipPort, String(c.sipPort));
    this.setControlText(I.prefJitter, String(c.jitterMs));
    this.setComboSelection(I.prefLog, Math.max(0, Math.min(3, c.logLevel)));
    this.setControlText(I.prefCountry, c.country);
    this.setComboSelection(I.prefDteMode, c.dteMode === 'com2com' ? 0 : c.dteMode === 'com' ? 1 : 2);
    if (c.dteMode === 'com2com') {
      this.setControlText(I.prefDteAddress, c.dteAddress ? (c.dteAddress + (c.com2comPeerPort ? '  ⇄  ' + c.com2comPeerPort : '')) : '安装时自动分配');
      this.setEnabled(I.prefDteAddress, false);
    } else {
      this.setControlText(I.prefDteAddress, c.dteAddress);
      this.setEnabled(I.prefDteAddress, true);
    }
    this.setComboSelection(I.prefSipRed, Math.max(0, Math.min(3, c.sipRed)));
    this.setChecked(I.prefSipTcp, c.sipTcp);
    this.setChecked(I.prefSipT38, c.sipT38);
    this.setControlText(I.prefDspK, c.dspV91K);
    const path = this.byId(I.pathEdit);
    if (path) this.setControlText(I.pathEdit, this.installDir);
  }

  private collectConfig(): DModemConfig {
    const proxyHost = this.getControlText(I.proxyHost).trim();
    const idx = this.getComboSelection(I.prefLog);
    const red = this.getComboSelection(I.prefSipRed);
    const modeSel = this.getComboSelection(I.prefDteMode);
    const mode: DteMode = modeSel === 0 ? 'com2com' : modeSel === 1 ? 'com' : 'tcp';
    const com2com = mode === 'com2com';
    return {
      ...this.cfg,
      username: this.getControlText(I.username).trim(),
      password: this.getControlText(I.password),
      serverHost: this.getControlText(I.server).trim(),
      serverPort: numericField(this.getControlText(I.serverPort)),
      proxyHost,
      proxyPort: proxyHost ? numericField(this.getControlText(I.proxyPort)) : null,
      sipPort: numericField(this.getControlText(I.prefSipPort)),
      jitterMs: numericField(this.getControlText(I.prefJitter)),
      logLevel: idx,
      country: this.getControlText(I.prefCountry).trim().toUpperCase(),
      dteMode: mode,
      dteAddress: com2com ? (this.cfg.dteMode === 'com2com' ? this.cfg.dteAddress : '') : this.getControlText(I.prefDteAddress).trim(),
      com2comPeerPort: com2com ? (this.cfg.dteMode === 'com2com' ? this.cfg.com2comPeerPort : '') : '',
      sipTcp: this.getChecked(I.prefSipTcp),
      sipT38: this.getChecked(I.prefSipT38),
      netUseSystemProxy: !!proxyHost || this.cfg.netUseSystemProxy, // 在向导里填了 SIP 代理 = 显式启用代理路径
      sipRed: red,
      dspV91K: this.getControlText(I.prefDspK).trim(),
    };
  }

  private applyPageChrome(): void {
    const xpOs = process.platform === 'win32' && parseWindowsRelease(os.release()).major === 5;
    const adminHint = xpOs
      ? t('安装 com2com 虚拟串口驱动时需要以管理员账户运行。', 'Installing the com2com driver requires an administrator account.')
      : t('安装 com2com 虚拟串口驱动时会通过 UAC 请求管理员权限。', 'Installing the com2com driver requests administrator privileges via UAC.');
    const titles = [
      ['欢迎安装 D-Modem', '安装前请先确认下面三件事；' + adminHint, ''],
      ['选择安装位置', '选择 D-Modem 的主程序、配置、日志和控制面板要放到的文件夹。', '第 1 步，共 4 步'],
      ['配置 SIP 账号', '带 * 的项为必填；SIP 代理可选。安装器会把这些值写入共享的 config.env。', '第 2 步，共 4 步'],
      ['常用运行设置', '按需要调整；使用默认值也可以。安装后可在控制面板里继续修改。', '第 3 步，共 4 步'],
      ['检查环境并开始安装', '安装器会检查运行条件、端口和目录权限；需要处理的问题会直接说明。', '第 4 步，共 4 步'],
      ['', '', '正在安装'],
      ['安装完成，可以开始使用', 'D-Modem 已安装并校验通过，控制面板已经可以使用。', '安装完成'],
    ];
    let idx = this.page;
    if (this.page === 5 && this.installState === 'failed') {
      this.setControlText(I.pageTitle, '安装未完成');
      this.setControlText(I.subtitle, '安装过程中出现问题。D-Modem 还没有安装成功，请按下面的提示处理后重试。');
      this.setControlText(I.step, '安装未完成');
    } else if (this.page === 5) {
      this.setControlText(I.pageTitle, '正在安装 D-Modem');
      this.setControlText(I.subtitle, '安装器正在写入文件并核对结果。此过程通常只需要几秒钟。');
      this.setControlText(I.step, '正在安装');
    } else {
      this.setControlText(I.pageTitle, titles[idx][0]);
      this.setControlText(I.subtitle, titles[idx][1]);
      this.setControlText(I.step, titles[idx][2]);
    }
    const done = this.page === 6;
    const footerNote = done ? '以后可双击桌面的 D-Modem 图标进入控制面板'
      : (xpOs ? t('安装 com2com 驱动时需要以管理员账户运行 · 不设置开机自启', 'Installing the com2com driver requires an administrator account · no startup entry')
        : t('安装 com2com 驱动时通过 UAC 请求管理员权限 · 不设置开机自启', 'Installing the com2com driver requests administrator privileges via UAC · no startup entry'));
    this.setControlText(I.footerNote, footerNote);
    this.setVisible(I.doneSecondary, done);
    if (done) {
      this.setVisible(I.back, false);
      this.moveControl(I.cancel, 376, 577, 96, 34);
      this.setControlText(I.cancel, '关闭');
      this.setEnabled(I.cancel, true);
      this.setControlText(I.primary, '立即启动 D-Modem');
      this.setEnabled(I.primary, true);
      this.setVisible(I.primary, true);
    } else {
      this.moveControl(I.cancel, 442, 577, 96, 34);
      this.setControlText(I.cancel, this.page === 5 && this.installState === 'failed' ? '关闭' : '取消');
      this.setVisible(I.back, this.page > 0 && !(this.page === 5 && this.installState === 'installing'));
      this.setControlText(I.back, '< 上一步');
      const installing = this.page === 5 && this.installState === 'installing';
      this.setVisible(I.primary, !installing);
      this.setVisible(I.cancel, !installing);
      if (this.page === 4) { this.setControlText(I.primary, '开始安装'); this.setEnabled(I.primary, !!this.report?.ok); }
      else if (this.page === 5) { this.setControlText(I.primary, '重试安装'); this.setEnabled(I.primary, true); }
      else { this.setControlText(I.primary, this.page === 0 ? '开始安装 >' : '下一步 >'); this.setEnabled(I.primary, true); }
    }
  }

  private showPage(page: number): void {
    this.page = page;
    for (const [p, ids] of this.pageIds) {
      for (const id of ids) this.setVisible(id, p === page);
    }
    this.applyPageChrome();
    if (page === 1) this.focus(I.pathEdit);
    else if (page === 2) this.focus(I.username);
    else if (page === 3) this.focus(I.prefSipPort);
  }

  private fieldFor(name: string): number {
    const map: Record<string, number> = {
      username: I.username, password: I.password, serverHost: I.server, serverPort: I.serverPort,
      proxyHost: I.proxyHost, proxyPort: I.proxyPort, sipPort: I.prefSipPort, jitterMs: I.prefJitter,
      country: I.prefCountry, dteAddress: I.prefDteAddress, dspV91K: I.prefDspK, logLevel: I.prefLog, sipRed: I.prefSipRed,
    };
    return map[name] ?? 0;
  }

  private showValidation(labelId: number, issues: ValidationIssue[], pageForFocus = true): void {
    const blockers = blockingIssues(issues);
    const lines = blockers.map((i) => '错误：' + i.message);
    this.setControlText(labelId, lines.join('\n'));
    if (pageForFocus && blockers.length) { const id = this.fieldFor(blockers[0].field); if (id) this.focus(id); }
  }

  private validateDirectory(): boolean {
    let raw = this.getControlText(I.pathEdit).trim();
    if (!raw) { this.setControlText(I.dirError, '错误：请填写安装目录。'); this.focus(I.pathEdit); return false; }
    if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) raw = raw.slice(1, -1).trim();
    if (!path.win32.isAbsolute(raw)) { this.setControlText(I.dirError, '错误：请填写完整的绝对路径，例如 C:\\Users\\你\\AppData\\Local\\Programs\\D-Modem。'); this.focus(I.pathEdit); return false; }
    const dir = path.resolve(raw.replace(/\//g, '\\'));
    if (path.parse(dir).root.toLowerCase() === dir.toLowerCase()) { this.setControlText(I.dirError, '错误：不能直接安装到磁盘根目录，请填写一个文件夹，例如 C:\\D-Modem。'); this.focus(I.pathEdit); return false; }
    try {
      if (existsSync(dir) && !statSync(dir).isDirectory()) throw new Error('目标路径已存在且不是文件夹');
      testDirectoryWritable(dir);
    } catch (err) {
      this.setControlText(I.dirError, '错误：这个目录无法写入（' + friendlyFsError(err) + '）。请改用当前用户可写的文件夹，例如默认位置。');
      this.focus(I.pathEdit);
      return false;
    }
    this.setControlText(I.dirError, '');
    this.installDir = dir;
    this.setControlText(I.pathEdit, dir);
    const alreadyLoaded = this.loadedConfigDir !== null && this.loadedConfigDir.toLowerCase() === dir.toLowerCase();
    if (!alreadyLoaded && existsSync(path.join(dir, 'config.env'))) {
      try { this.cfg = loadConfig(dir); this.applyConfigToFields(); } catch { /* 保留用户正在填写的值 */ }
    }
    this.loadedConfigDir = dir;
    return true;
  }

  private browseFolder(): void {
    const initial = this.getControlText(I.pathEdit).trim() || this.defaultDir;
    const script = [
      "Add-Type -AssemblyName System.Windows.Forms",
      '$d = New-Object System.Windows.Forms.FolderBrowserDialog',
      '$d.Description = ' + psQuote(isEnglishUi() ? 'Choose the D-Modem installation folder' : '选择 D-Modem 的安装目录'),
      '$d.ShowNewFolderButton = $true',
      '$d.SelectedPath = ' + psQuote(initial),
      'if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.SelectedPath) }',
    ].join('\n');
    try {
      const r = runPowerShell(script, 300000);
      if (r.ok && r.stdout.trim()) { this.setControlText(I.pathEdit, r.stdout.trim()); this.setControlText(I.dirError, ''); }
      else if (!r.ok) this.messageBox('无法打开文件夹选择窗口。\n' + (r.stderr || r.error || '') + '\n可以手动在输入框中填写完整路径。', this.title, C.MB_OK | C.MB_ICONWARNING);
    } catch (err) { this.messageBox('无法打开文件夹选择窗口：' + errorMessage(err) + '\n请直接手动填写完整路径。', this.title, C.MB_OK | C.MB_ICONWARNING); }
  }

  private runDetection(): void {
    this.report = null;
    this.setDisplayText(I.report, '正在检测 Windows、主程序、目录权限和端口，请稍候…');
    this.setControlText(I.checkSummary, '正在检查…');
    this.setColor(I.checkSummary, this.mutedColor);
    this.setEnabled(I.primary, false);
    try {
      const rep = detectDependencies(this.cfg, this.installDir);
      this.report = rep;
      this.cfg = { ...rep.config };
      this.applyConfigToFields();
      let text = formatDependencyReport(rep);
      if (rep.validationWarnings.length) text += '\r\n\r\n[提示] ' + rep.validationWarnings.map((w) => w.message).join('\r\n[提示] ');
      this.setDisplayText(I.report, text);
      this.setControlText(I.checkSummary, rep.ok ? '所有必需项通过，可以开始安装。' : '发现必须先处理的问题。请返回上一步修改后重新检测。');
      this.setColor(I.checkSummary, rep.ok ? this.greenColor : this.redColor);
      this.setEnabled(I.primary, rep.ok);
    } catch (err) {
      this.setDisplayText(I.report, '检测没有完成：' + errorMessage(err));
      this.setControlText(I.checkSummary, '检测失败，请点击“重新检测”或返回上一步。');
      this.setColor(I.checkSummary, this.redColor);
      this.setEnabled(I.primary, false);
    }
  }

  private startInstall(): void {
    if (this.page === 4 && !this.report?.ok) return;
    const cfg = this.report?.ok ? this.report.config : this.collectConfig();
    this.installState = 'installing';
    this.installed = null;
    this.showPage(5);
    this.setVisible(I.progress, true);
    this.setVisible(I.installHint, true);
    this.moveControl(I.installStatus, 28, 268, W - 56, 34);
    this.setControlText(I.installStatus, '准备安装…');
    this.setColor(I.installStatus, this.accentColor);
    this.setProgress(I.progress, 0);
    this.setEnabled(I.cancel, false);
    try {
      const result = performInstall({
        installDir: this.installDir,
        config: cfg,
        progress: (fraction, message) => {
          this.setProgress(I.progress, fraction * 100);
          this.setControlText(I.installStatus, Math.round(fraction * 100) + '%  ' + message);
          this.w.UpdateWindow(this.byId(I.progress));
          this.w.UpdateWindow(this.byId(I.installStatus));
        },
      });
      this.installed = result;
      this.installState = 'done';
      this.cfg = result.config;
      this.buildDoneSummary(result);
      this.showPage(6);
      // 自动绑定/配置系统调制解调器失败（权限、驱动、系统差异等）时：安装已完成，立即弹出图文教程。
      if (result.com2com?.tutorialRequired) this.showTutorial(result);
    } catch (err) {
      const message = err instanceof UserFacingError ? err.message : ('安装未完成：' + errorMessage(err));
      this.installState = 'failed';
      this.showPage(5);
      this.setVisible(I.progress, false);
      this.setVisible(I.installHint, false);
      this.moveControl(I.installStatus, 28, 180, W - 56, 300);
      this.setColor(I.installStatus, this.redColor);
      this.setControlText(I.installStatus, message + '\n\n这次安装没有成功，安装器没有把它当作成功。\n请按上面的提示处理后点击“重试安装”；需要改设置时点击“上一步”。');
      this.setEnabled(I.cancel, true);
      this.setEnabled(I.primary, true);
    }
  }

  private buildDoneSummary(result: InstallResult): void {
    const p = getPaths(result.installDir);
    const lines = [
      '安装结果：成功（主程序、配置和快捷方式均已校验）',
      '',
      '安装目录：' + result.installDir,
      '控制面板：' + p.appExe,
      'D-Modem 主程序：' + p.dmodemd,
      '共享配置：' + p.config,
      '运行日志：' + p.log,
      '桌面图标：' + result.shortcut,
      '',
      '配置摘要：' + publicSummary(result.config),
      '配置 SHA-256：' + result.configHash,
    ];
    if (result.com2com) {
      lines.push('', 'com2com 安装结果：' + (result.com2com.ok ? '成功' : '失败'));
      lines.push(...formatCom2ComResult(result.com2com));
    }
    lines.push('', 'D-Modem 传真：Class 1/2/2.0 由传真软件发 AT+FCLASS 切换；T.38（SIP_T38）=' + (result.config.sipT38 ? 'yes' : 'no'));
    lines.push('D-Modem 网络路径：默认强制直连（三个网络开关默认关闭）');
    this.setDisplayText(I.doneSummary, lines.join('\r\n'));
  }

  /** 弹出独立的“系统调制解调器设置教程”窗口（模态的嵌套消息循环；关闭后回到完成页）。 */
  private showTutorial(result: InstallResult): void {
    try {
      const tw = new TutorialWindow({ installDir: result.installDir, reasons: result.com2com?.tutorialReasons || [] });
      tw.show();
      tw.runMessageLoop();
    } catch (err) {
      this.messageBox('无法打开“系统调制解调器设置教程”窗口：' + errorMessage(err) + '\n请查看安装目录的 使用说明.txt 或 logs\\install.log。', 'D-Modem-WinGUI', C.MB_OK | C.MB_ICONWARNING);
    }
  }

  private openPanel(startFirst: boolean): void {
    if (!this.installed) return;
    const dir = this.installed.installDir;
    const exePath = path.join(dir, APP_EXE_BASENAME);
    if (startFirst) {
      const result = startModem(dir, exePath);
      if (!result.ok) { this.messageBox(result.message, 'D-Modem 启动失败', C.MB_OK | C.MB_ICONERROR); return; }
    }
    try {
      const child = spawn(exePath, ['--panel'], { cwd: dir, env: process.env, detached: true, stdio: 'ignore', windowsHide: true });
      child.on('error', () => { /* 面板启动失败由后续重新打开日志诊断 */ });
      child.unref();
    } catch (err) {
      this.messageBox('无法打开控制面板：' + errorMessage(err) + '\n请双击桌面的 D-Modem 图标再试。', this.title, C.MB_OK | C.MB_ICONERROR);
      return;
    }
    this.close();
  }

  // ---- 更新检查：每次启动自动检查一次；也可点“检查更新”手动检查 ----
  private setUpdateButtonBusy(busy: boolean): void {
    this.setEnabled(I.checkUpdate, !busy);
    this.setControlText(I.checkUpdate, busy ? '检查更新…' : '检查更新');
  }

  private startUpdateCheck(manual: boolean): void {
    if (!this.updater.request(manual)) {
      if (manual) this.messageBox('无法启动更新检查。请稍后重试。', 'D-Modem 检查更新', C.MB_OK | C.MB_ICONWARNING);
      return;
    }
    this.setUpdateButtonBusy(true);
  }

  private pollUpdateCheck(): void {
    const done = this.updater.poll();
    if (!done) return;
    this.setUpdateButtonBusy(false);
    this.handleUpdateResult(done.result, done.manual);
  }

  private handleUpdateResult(result: UpdateCheckResult, manual: boolean): void {
    try { appendUpdateLog(path.join(os.tmpdir(), 'D-Modem-update-check.log'), result, manual); } catch { /* ignore */ }
    if (!result.ok || !result.info) {
      if (manual) this.messageBox('检查更新失败：' + (result.error || '未知错误') + '\n\n请检查网络连接后重试。', 'D-Modem 检查更新', C.MB_OK | C.MB_ICONWARNING);
      return;
    }
    const info = result.info;
    if (result.updateAvailable) {
      const answer = this.messageBox(buildUpdateAvailableText(info), 'D-Modem 发现新版本 v' + info.version, C.MB_YESNO | C.MB_ICONINFORMATION);
      if (answer === C.IDYES && !openUrlInBrowser(info.downloadUrl)) {
        this.messageBox('无法自动打开浏览器。请手动打开下面的地址下载新版安装器：\n' + info.downloadUrl, 'D-Modem 检查更新', C.MB_OK | C.MB_ICONINFORMATION);
      }
    } else if (manual) {
      this.messageBox(buildUpToDateText(info), 'D-Modem 检查更新', C.MB_OK | C.MB_ICONINFORMATION);
    }
  }

  /** 写入全局界面语言偏好；当前向导不重建，重新打开安装向导后生效。 */
  private toggleLanguage(): void {
    const next = getUiLang() === 'en' ? 'zh' : 'en';
    persistUiLang(next);
    this.setControlTextRaw(I.lang, next === 'en' ? '中文' : 'English');
    this.messageBox(
      next === 'en' ? '界面语言已设为 English。关闭并重新打开安装向导后生效。' : 'Interface language set to 中文. Close and reopen the installer to apply.',
      this.title,
      C.MB_OK | C.MB_ICONINFORMATION,
    );
  }

  private handleCommand(id: number, notification: number): void {
    if (id === I.lang) { this.toggleLanguage(); return; }
    if (id === I.primary) { this.handlePrimary(); return; }
    if (id === I.checkUpdate) { this.startUpdateCheck(true); return; }
    if (id === I.back) { this.handleBack(); return; }
    if (id === I.cancel) { this.handleCancel(); return; }
    if (id === I.browse) { this.browseFolder(); return; }
    if (id === I.recheck) { this.runDetection(); return; }
    if (id === I.doneSecondary) { this.openPanel(false); return; }
    if (id === I.tutorial) { if (this.installed) this.showTutorial(this.installed); return; }
    if (id === I.prefDteMode && notification === C.CBN_SELCHANGE) {
      const current = this.getControlText(I.prefDteAddress).trim();
      const sel = this.getComboSelection(I.prefDteMode);
      if (sel === 0) {
        this.setControlText(I.prefDteAddress, '安装时自动分配');
        this.setEnabled(I.prefDteAddress, false);
      } else if (sel === 1) {
        this.setEnabled(I.prefDteAddress, true);
        if (!/^COM\d+$/i.test(current)) this.setControlText(I.prefDteAddress, 'COM5');
      } else {
        this.setEnabled(I.prefDteAddress, true);
        if (!/^[^:\s]+:\d+$/.test(current)) this.setControlText(I.prefDteAddress, '127.0.0.1:2323');
      }
    }
  }

  private handlePrimary(): void {
    if (this.page === 0) { this.showPage(1); return; }
    if (this.page === 1) {
      if (this.validateDirectory()) { this.showPage(2); }
      return;
    }
    if (this.page === 2) {
      const cfg = this.collectConfig();
      const issues = validateConfig(cfg);
      if (blockingIssues(issues).length) { this.showValidation(I.sipError, issues); return; }
      this.setControlText(I.sipError, ''); this.cfg = cfg; this.showPage(3); return;
    }
    if (this.page === 3) {
      const cfg = this.collectConfig();
      const issues = validateConfig(cfg);
      if (blockingIssues(issues).length) { this.showValidation(I.prefError, issues); return; }
      this.setControlText(I.prefError, ''); this.cfg = cfg; this.showPage(4); this.runDetection(); return;
    }
    if (this.page === 4) { if (this.report?.ok) this.startInstall(); return; }
    if (this.page === 5) { if (this.installState === 'failed') this.startInstall(); return; }
    if (this.page === 6) { this.openPanel(true); return; }
  }

  private handleBack(): void {
    if (this.page <= 0) return;
    if (this.page === 5 && this.installState !== 'failed') return;
    if (this.page === 4) { this.cfg = this.collectConfig(); this.showPage(3); return; }
    if (this.page === 5) { this.showPage(4); this.runDetection(); return; }
    if (this.page === 2 || this.page === 3) { const cfg = this.collectConfig(); const valid = cfg; this.cfg = { ...this.cfg, ...valid }; if (this.page === 2) { this.setControlText(I.sipError, ''); this.showPage(1); } else { this.setControlText(I.prefError, ''); this.showPage(2); } return; }
    if (this.page === 1) { this.showPage(0); return; }
  }

  private handleCancel(): void {
    if (this.page === 6) { this.close(); return; }
    if (this.installState === 'installing') return;
    if (this.confirm('确定要退出安装吗？D-Modem 尚未完成安装。')) this.close();
  }
}

export function runInstaller(): void {
  const app = new InstallerApp();
  app.runMessageLoop();
}
