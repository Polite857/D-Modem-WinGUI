import { isIP } from 'node:net';
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import type { DModemConfig, ValidationIssue } from './types';

export const CONFIG_BASENAME = 'config.env';
export const APP_EXE_BASENAME = 'D-Modem.exe';
export const MODEMD_BASENAME = 'dmodemd.exe';

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

export function defaultConfig(): DModemConfig {
  return {
    username: '',
    password: '',
    serverHost: '',
    serverPort: 5060,
    proxyHost: '',
    proxyPort: null,
    sipPort: 5060,
    jitterMs: 200,
    logLevel: 1,
    country: 'USA',
    // 默认走 com2com（com0com 3.0.0.0，Microsoft WHCP 签名）虚拟串口。
    dteMode: 'com2com',
    dteAddress: '',
    com2comPeerPort: '',
    sipTcp: false,
    sipT38: true,
    sipRed: 2,
    dspV91K: '',
    instanceName: 'dmodemts',
    netUseSystemProxy: false,
    netAllowPpp: false,
    netAllowVpn: false,
    faxEnabled: true,
  };
}

export function cloneConfig(c: DModemConfig): DModemConfig {
  return { ...c };
}

/** com2com 已选定但端口对还没有分配：安装前允许留空，真正启动前必须有实际端口。 */
export function com2comPairMissing(c: Pick<DModemConfig, 'dteMode' | 'dteAddress' | 'com2comPeerPort'>): boolean {
  return c.dteMode === 'com2com' && (!c.dteAddress.trim() || !c.com2comPeerPort.trim());
}

export function configHash(c: DModemConfig): string {
  return createHash('sha256').update(serializeConfig(c), 'utf8').digest('hex');
}

function isIntegerInRange(v: unknown, lo: number, hi: number): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
}

/** 校验主机名或 IPv4 地址。D-Modem 文档明确建议 SIP 服务器用 IPv4 字面量。 */
export function hostError(raw: string, label: string): string | null {
  const host = raw.trim();
  if (!host) return '请填写' + label + '。';
  if (/^sips?:/i.test(host)) return label + '请去掉 sip: 前缀，只填主机名或 IPv4 地址。';
  if (/[\s/\\?#@]/.test(host) || host.includes(':')) {
    return label + '格式不正确，请只填主机名或 IPv4 地址，不要带端口、协议前缀或路径。';
  }
  const ipVersion = isIP(host);
  if (ipVersion === 6) {
    return label + '请不要填写 IPv6 地址；文档建议使用 IPv4 地址或域名。';
  }
  if (ipVersion === 4) return null;
  const labels = host.split('.');
  const bad = host.length > 253 || !labels.every((part) => part.length >= 1 && part.length <= 63 && /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(part));
  if (bad) return label + '不是有效的 IPv4 地址或域名，请检查拼写。';
  return null;
}

export function validateConfig(c: DModemConfig, options: { requirePassword?: boolean } = {}): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const requirePassword = options.requirePassword !== false;
  const user = typeof c.username === 'string' ? c.username : '';
  if (!user) issues.push({ field: 'username', message: '请填写 SIP 用户名（分机号或账号）。', blocking: true });
  else if (user.length > 64) issues.push({ field: 'username', message: 'SIP 用户名不能超过 64 个字符。', blocking: true });
  else if (/[\s:@/\\]/.test(user) || /[\x00-\x1f]/.test(user)) {
    issues.push({ field: 'username', message: 'SIP 用户名不能包含空格、冒号、@、斜杠或控制字符。', blocking: true });
  }
  const password = typeof c.password === 'string' ? c.password : '';
  if (requirePassword && !password) issues.push({ field: 'password', message: '请填写 SIP 密码。', blocking: true });
  else if (password.includes(':')) issues.push({ field: 'password', message: 'SIP 密码不能包含英文冒号（:）；D-Modem 用冒号分隔用户名和密码。', blocking: true });
  else if (password.length > 256) issues.push({ field: 'password', message: 'SIP 密码不能超过 256 个字符。', blocking: true });
  else if (/[\r\n\x00]/.test(password)) issues.push({ field: 'password', message: 'SIP 密码不能包含换行或控制字符。', blocking: true });

  const serverHostError = hostError(c.serverHost, 'SIP 注册服务器');
  if (serverHostError) issues.push({ field: 'serverHost', message: serverHostError, blocking: true });
  if (!isIntegerInRange(c.serverPort, 1, 65535)) issues.push({ field: 'serverPort', message: 'SIP 注册端口必须是 1–65535 的数字。', blocking: true });

  if (c.proxyHost.trim()) {
    const proxyError = hostError(c.proxyHost, 'SIP 代理服务器');
    if (proxyError) issues.push({ field: 'proxyHost', message: proxyError, blocking: true });
    if (!isIntegerInRange(c.proxyPort, 1, 65535)) issues.push({ field: 'proxyPort', message: '填写 SIP 代理时，代理端口必须是 1–65535 的数字（常用 5060）。', blocking: true });
  } else if (c.proxyPort !== null && c.proxyPort !== undefined) {
    issues.push({ field: 'proxyPort', message: '未填写 SIP 代理主机时，代理端口会被忽略。', blocking: false });
  }

  if (!isIntegerInRange(c.sipPort, 1024, 65535)) issues.push({ field: 'sipPort', message: '本地 SIP 端口必须在 1024–65535 之间（低端口需要管理员权限）。', blocking: true });
  if (!isIntegerInRange(c.jitterMs, 20, 1000)) issues.push({ field: 'jitterMs', message: '抖动缓冲必须是 20–1000 的整数（毫秒）。', blocking: true });
  if (!isIntegerInRange(c.logLevel, 0, 3)) issues.push({ field: 'logLevel', message: '日志等级必须是 0、1、2 或 3。', blocking: true });
  const country = typeof c.country === 'string' ? c.country.trim() : '';
  if (!/^[A-Za-z]{2,8}$/.test(country)) issues.push({ field: 'country', message: '线路国家请填写 2–8 位英文字母的代码，例如 USA 或 CHN。', blocking: true });
  if (c.dteMode !== 'tcp' && c.dteMode !== 'com' && c.dteMode !== 'com2com') issues.push({ field: 'dteMode', message: 'DTE 模式只能是 com2com 虚拟串口、“COM 串口”或“本机 TCP”。', blocking: true });
  const dte = typeof c.dteAddress === 'string' ? c.dteAddress.trim() : '';
  if (c.dteMode === 'com2com') {
    // 安装前端口对由安装器在安装时分配，所以允许留空；一旦有值就必须是成对的合法 COM 端口。
    const peer = typeof c.com2comPeerPort === 'string' ? c.com2comPeerPort.trim() : '';
    const comRe = /^COM(?:[1-9]|[1-9]\d|1\d\d|2[0-5]\d)$/i;
    if (dte && !comRe.test(dte.toUpperCase())) issues.push({ field: 'dteAddress', message: 'com2com 的 D-Modem 端点请填写 COM1–COM255 的形式，例如 COM9。', blocking: true });
    if (peer && !comRe.test(peer.toUpperCase())) issues.push({ field: 'com2comPeerPort', message: 'com2com 的对端（调制解调器侧）请填写 COM1–COM255 的形式，例如 COM10。', blocking: true });
    if (dte && peer && dte.toUpperCase() === peer.toUpperCase()) issues.push({ field: 'com2comPeerPort', message: 'com2com 的两个端点不能是同一个 COM 口。', blocking: true });
    if (!!dte !== !!peer) issues.push({ field: 'com2comPeerPort', message: 'com2com 端口对不完整（两个端点必须同时存在）；请重新运行安装器完成分配。', blocking: true });
  } else if (c.dteMode === 'com') {
    if (!/^COM(?:[1-9]|[1-9]\d|1\d\d|2[0-5]\d)$/i.test(dte)) issues.push({ field: 'dteAddress', message: 'COM 端口请填写 COM1–COM255 的形式，例如 COM5。', blocking: true });
  } else {
    const m = /^([^:\s]+):(\d+)$/.exec(dte);
    if (!m) issues.push({ field: 'dteAddress', message: 'DTE TCP 地址请填写“主机:端口”，例如 127.0.0.1:2323。', blocking: true });
    else {
      const hostMsg = hostError(m[1], 'DTE 监听主机');
      if (hostMsg) issues.push({ field: 'dteAddress', message: hostMsg, blocking: true });
      if (!isIntegerInRange(Number(m[2]), 1, 65535)) issues.push({ field: 'dteAddress', message: 'DTE TCP 端口必须是 1–65535 的数字。', blocking: true });
      else if (Number(m[2]) === c.sipPort) issues.push({ field: 'dteAddress', message: 'DTE TCP 端口不能和本地 SIP 端口相同（同为 ' + c.sipPort + '）。请改用其他端口。', blocking: true });
      if (dte.startsWith('0.0.0.0:')) issues.push({ field: 'dteAddress', message: 'DTE 监听地址不是本机回环地址；局域网其他设备也可能连接 AT 接口。', blocking: false });
    }
  }
  if (!isIntegerInRange(c.sipRed, 0, 3)) issues.push({ field: 'sipRed', message: 'SIP 冗余等级必须是 0–3 的整数。', blocking: true });
  if (c.dspV91K !== '' && (!/^\d+$/.test(c.dspV91K) || !isIntegerInRange(Number(c.dspV91K), 1, 41))) {
    issues.push({ field: 'dspV91K', message: 'V.91 降速系数留空或填写 1–41 的整数。', blocking: true });
  }
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(c.instanceName || '')) issues.push({ field: 'instanceName', message: 'D-Modem 实例名只能是 1–32 位英文字母、数字、下划线或连字符。', blocking: true });
  if (c.serverHost && isIP(c.serverHost.trim()) === 0) {
    issues.push({ field: 'serverHost', message: '提示：文档建议 SIP 注册服务器优先填写 IPv4 地址；域名可能被解析到 IPv6，导致注册包被对端忽略。', blocking: false });
  }
  return issues;
}

export function blockingIssues(issues: ValidationIssue[]): ValidationIssue[] {
  return issues.filter((i) => i.blocking);
}

export function issueText(issues: ValidationIssue[]): string {
  return issues.map((i) => (i.blocking ? '错误：' : '提示：') + i.message).join('\n');
}

/**
 * D-Modem 配置以环境变量 KEY=VALUE 的形式保存。这个文件就是安装器、控制面板、
 * 启动器共用的唯一配置源；启动时由 TypeScript 启动器映射为 dmodemd.exe 的进程环境。
 */
export function serializeConfig(c: DModemConfig): string {
  const login = c.username + ':' + c.password + '@' + c.serverHost.trim() + ':' + c.serverPort;
  const proxy = c.proxyHost.trim() ? c.proxyHost.trim() + ':' + (c.proxyPort ?? 5060) : '';
  const lines = [
    '# D-Modem-WinGUI 配置文件（由 D-Modem-WinGUI / 控制面板维护）',
    '# 格式：KEY=VALUE，一行一项。留空的可选项表示不设置。',
    '# 警告：SIP_LOGIN 按 D-Modem 约定包含明文 SIP 密码，请勿分享本文件或截图。',
    'SIP_LOGIN=' + login,
    'SIP_PROXY=' + proxy,
    'SIP_PORT=' + c.sipPort,
    'SIP_JITTER=' + c.jitterMs,
    'SIP_TCP=' + (c.sipTcp ? 'yes' : 'no'),
    'SIP_T38=' + (c.sipT38 ? 'yes' : 'no'),
    'SIP_RED=' + c.sipRed,
    'DSP_V91_K=' + c.dspV91K.trim(),
    '# 网络路径开关：只有 yes 才允许对应路径；全部 no = 强制直连（绑定直连网卡接口）',
    'NET_USE_SYSTEM_PROXY=' + (c.netUseSystemProxy ? 'yes' : 'no'),
    'NET_ALLOW_PPP=' + (c.netAllowPpp ? 'yes' : 'no'),
    'NET_ALLOW_VPN=' + (c.netAllowVpn ? 'yes' : 'no'),
    'FAX_ENABLED=' + (c.faxEnabled ? 'yes' : 'no'),
    'DTE_MODE=' + c.dteMode,
    'DTE_ADDRESS=' + c.dteAddress.trim(),
    'COM2COM_PEER_PORT=' + (c.com2comPeerPort || '').trim(),
    'COUNTRY=' + c.country.trim().toUpperCase(),
    'LOG_LEVEL=' + c.logLevel,
    'INSTANCE_NAME=' + c.instanceName,
  ];
  return lines.join('\n') + '\n';
}

function parseBoolean(raw: string, key: string): boolean {
  const v = raw.trim().toLowerCase();
  if (['yes', 'true', '1', 'on'].includes(v)) return true;
  if (['no', 'false', '0', 'off'].includes(v)) return false;
  throw new ConfigError('配置项 ' + key + ' 的值“' + raw + '”无效，应为 yes 或 no。');
}

function parseNumber(raw: string, key: string): number {
  const v = raw.trim();
  if (!/^\d+$/.test(v)) throw new ConfigError('配置项 ' + key + ' 必须是数字。');
  return Number(v);
}

function splitHostPort(text: string, key: string, defaultPort: number): { host: string; port: number } {
  const value = text.trim();
  if (!value) return { host: '', port: defaultPort };
  const at = value.lastIndexOf(':');
  if (at < 0) return { host: value, port: defaultPort };
  if (value.indexOf(':') !== at) throw new ConfigError('配置项 ' + key + ' 暂不支持 IPv6 地址，请使用 IPv4 地址或域名。');
  return { host: value.slice(0, at), port: Number(value.slice(at + 1)) };
}

export function parseConfig(text: string): DModemConfig {
  const values = new Map<string, string>();
  const rawLines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  rawLines.forEach((line, idx) => {
    if (!line.trim() || line.trimStart().startsWith('#')) return;
    const eq = line.indexOf('=');
    if (eq < 1) throw new ConfigError('配置文件第 ' + (idx + 1) + ' 行格式错误：应为 KEY=VALUE。');
    const key = line.slice(0, eq).trim().toUpperCase();
    values.set(key, line.slice(eq + 1));
  });
  const login = values.get('SIP_LOGIN');
  if (!login) throw new ConfigError('配置文件缺少 SIP_LOGIN（SIP 用户名、密码和注册服务器）。');
  const at = login.lastIndexOf('@');
  const colon = login.indexOf(':');
  if (at < 0 || colon < 0 || colon > at) throw new ConfigError('SIP_LOGIN 格式错误，应为“用户名:密码@注册服务器:端口”。');
  const username = login.slice(0, colon);
  const password = login.slice(colon + 1, at);
  const server = splitHostPort(login.slice(at + 1), 'SIP_LOGIN', 5060);
  if (!Number.isInteger(server.port) || server.port < 1 || server.port > 65535) throw new ConfigError('SIP_LOGIN 的注册端口无效。');
  const cfg = defaultConfig();
  cfg.username = username;
  cfg.password = password;
  cfg.serverHost = server.host;
  cfg.serverPort = server.port;
  if (values.has('SIP_PROXY')) {
    const p = (values.get('SIP_PROXY') ?? '').trim();
    if (p) {
      const parsed = splitHostPort(p, 'SIP_PROXY', 5060);
      cfg.proxyHost = parsed.host;
      cfg.proxyPort = parsed.port;
      if (!Number.isInteger(parsed.port) || parsed.port < 1 || parsed.port > 65535) throw new ConfigError('SIP_PROXY 的代理端口无效。');
    }
  }
  if (values.has('SIP_PORT')) cfg.sipPort = parseNumber(values.get('SIP_PORT') ?? '', 'SIP_PORT');
  if (values.has('SIP_JITTER')) cfg.jitterMs = parseNumber(values.get('SIP_JITTER') ?? '', 'SIP_JITTER');
  if (values.has('SIP_TCP')) cfg.sipTcp = parseBoolean(values.get('SIP_TCP') ?? '', 'SIP_TCP');
  if (values.has('SIP_T38')) cfg.sipT38 = parseBoolean(values.get('SIP_T38') ?? '', 'SIP_T38');
  if (values.has('SIP_RED')) cfg.sipRed = parseNumber(values.get('SIP_RED') ?? '', 'SIP_RED');
  if (values.has('DSP_V91_K')) cfg.dspV91K = (values.get('DSP_V91_K') ?? '').trim();
  if (values.has('NET_USE_SYSTEM_PROXY')) cfg.netUseSystemProxy = parseBoolean(values.get('NET_USE_SYSTEM_PROXY') ?? '', 'NET_USE_SYSTEM_PROXY');
  else if (cfg.proxyHost.trim()) cfg.netUseSystemProxy = true; // 旧配置里显式填过 SIP_PROXY：迁移为打开系统代理开关
  if (values.has('NET_ALLOW_PPP')) cfg.netAllowPpp = parseBoolean(values.get('NET_ALLOW_PPP') ?? '', 'NET_ALLOW_PPP');
  if (values.has('NET_ALLOW_VPN')) cfg.netAllowVpn = parseBoolean(values.get('NET_ALLOW_VPN') ?? '', 'NET_ALLOW_VPN');
  if (values.has('FAX_ENABLED')) cfg.faxEnabled = parseBoolean(values.get('FAX_ENABLED') ?? '', 'FAX_ENABLED');
  if (values.has('DTE_MODE')) {
    const mode = (values.get('DTE_MODE') ?? '').trim().toLowerCase();
    if (mode !== 'tcp' && mode !== 'com' && mode !== 'com2com') throw new ConfigError('配置项 DTE_MODE 只能是 com2com、tcp 或 com。');
    cfg.dteMode = mode;
  }
  if (values.has('DTE_ADDRESS')) cfg.dteAddress = (values.get('DTE_ADDRESS') ?? '').trim();
  else if (cfg.dteMode === 'com') cfg.dteAddress = 'COM5';
  if (values.has('COM2COM_PEER_PORT')) cfg.com2comPeerPort = (values.get('COM2COM_PEER_PORT') ?? '').trim();
  if (values.has('COUNTRY')) cfg.country = (values.get('COUNTRY') ?? '').trim().toUpperCase();
  if (values.has('LOG_LEVEL')) cfg.logLevel = parseNumber(values.get('LOG_LEVEL') ?? '', 'LOG_LEVEL');
  if (values.has('INSTANCE_NAME')) cfg.instanceName = (values.get('INSTANCE_NAME') ?? '').trim();
  const errors = blockingIssues(validateConfig(cfg));
  if (errors.length) throw new ConfigError(errors.map((e) => e.message).join('；'));
  return cfg;
}

/** 由 netpath.planNetwork() 解析出来的运行时网络路径。 */
export interface ModemNetEnv {
  ifIndex: number | null;
  addresses: string[];
  sipProxy: string | null;
  statusFile?: string | null;
  /** 控制面板扬声器监听的本地 UDP 端口（dmodemd 的 DMODEM_MONITOR_PORT）。 */
  monitorPort?: number | null;
}

/**
 * 控制面板扬声器监听的本地 UDP 端口：按安装目录哈希到 43100–44099，避开
 * 本机 SIP 端口与 DTE TCP 端口。启动器与面板对同一安装目录得到同一端口。
 */
export function monitorPortFor(installDir: string, c?: Pick<DModemConfig, 'sipPort' | 'dteMode' | 'dteAddress'>): number {
  const digest = createHash('sha256').update(path.resolve(installDir).toLowerCase()).digest();
  let port = 43100 + (digest.readUInt16BE(0) % 1000);
  const dte = c && c.dteMode === 'tcp' ? /^[^:\s]+:(\d+)$/.exec(c.dteAddress.trim()) : null;
  const dtePort = dte ? Number(dte[1]) : -1;
  for (let i = 0; i < 1000; i++) {
    if (port !== (c?.sipPort ?? -1) && port !== dtePort) return port;
    port = port === 44099 ? 43100 : port + 1;
  }
  return port;
}

/**
 * 启动 D-Modem 时使用的环境。先去掉外部环境里的 SIP_/DSP_ 旧值，避免悄悄覆盖共享配置。
 * 网络开关关闭时，绝不写入 SIP_PROXY / 代理环境变量，并把外部遗留的代理环境变量清掉。
 * net 传入时（监督进程/启动器），额外写入接口绑定与实时统计文件的环境。
 */
export function buildModemEnv(c: DModemConfig, base: NodeJS.ProcessEnv = process.env, net?: ModemNetEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base };
  for (const key of Object.keys(env)) {
    if (/^(SIP_|DSP_)/i.test(key) || /^DMODEM_NET_/i.test(key) || ['DMODEM_STATUS_FILE', 'DMODEM_MONITOR_PORT'].includes(key.toUpperCase())) delete env[key];
    if (['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY'].includes(key.toUpperCase())) delete env[key];
  }
  env.SIP_LOGIN = c.username + ':' + c.password + '@' + c.serverHost.trim() + ':' + c.serverPort;
  // 系统代理开关关闭 = 强制直连，不设置 SIP_PROXY（旧的手动 SIP 代理字段也暂不生效）。
  let sipProxy = '';
  if (c.netUseSystemProxy) {
    sipProxy = net ? (net.sipProxy || '') : (c.proxyHost.trim() ? c.proxyHost.trim() + ':' + (c.proxyPort ?? 5060) : '');
  }
  if (sipProxy) env.SIP_PROXY = sipProxy;
  env.SIP_PORT = String(c.sipPort);
  env.SIP_JITTER = String(c.jitterMs);
  env.SIP_TCP = c.sipTcp ? 'yes' : 'no';
  // SIP_T38 由同名开关单独控制；faxEnabled 仅为旧 config.env 的兼容字段，dmodemd 不读它。
  env.SIP_T38 = c.sipT38 ? 'yes' : 'no';
  env.SIP_RED = String(c.sipRed);
  if (c.dspV91K.trim()) env.DSP_V91_K = c.dspV91K.trim();
  if (net?.ifIndex && net.addresses.length) {
    env.DMODEM_NET_IFINDEX = String(net.ifIndex);
    env.DMODEM_NET_ADDRS = net.addresses.join(',');
  }
  if (net?.statusFile) env.DMODEM_STATUS_FILE = net.statusFile;
  // 控制面板的扬声器监听：给 dmodemd 的本地 UDP 端口（由启动器按安装目录推导）。
  if (net?.monitorPort) env.DMODEM_MONITOR_PORT = String(net.monitorPort);
  return env;
}

export function buildModemArgs(c: DModemConfig): string[] {
  // com2com 模式下 dteAddress 就是 D-Modem 要打开的虚拟 COM 端点（由安装器分配）。
  return ['-L', '-n', '-d' + c.logLevel, '-c', c.country.trim().toUpperCase(), c.dteMode === 'tcp' ? '--tcp' : '--com', c.dteAddress.trim(), c.instanceName || 'dmodemts'];
}

function maskLiteral(text: string, secret: string): string {
  if (!secret) return text;
  return text.split(secret).join('[已隐藏]');
}

/** 在写入日志文件之前脱敏，控制面板读到的内容也永远是脱敏后的。 */
export function redactLog(text: string, c?: Pick<DModemConfig, 'password'> | null): string {
  let out = text;
  if (c?.password) out = maskLiteral(out, c.password);
  out = out.replace(/(SIP_LOGIN\s*[=:]\s*)([^\s]+)/gi, '$1[已隐藏]');
  out = out.replace(/\b(password|passwd|pwd)\b(\s*[=:]\s*)("[^"]*"|'[^']*'|\S+)/gi, '$1$2[已隐藏]');
  out = out.replace(/(sips?:[^:\s<>]+):[^@\s<>]+@/gi, '$1:[已隐藏]@');
  return out;
}

/** 对用户可见的安全配置摘要：不含用户名、密码或 SIP_LOGIN。 */
export function publicSummary(c: DModemConfig): string {
  const reg = c.serverHost.trim() + ':' + c.serverPort;
  const proxy = c.netUseSystemProxy && c.proxyHost.trim() ? ' · 代理 ' + c.proxyHost.trim() + ':' + (c.proxyPort ?? 5060) : ' · 直连';
  const dteText = c.dteMode === 'com2com'
    ? ('com2com ' + (c.dteAddress.trim() || '自动分配') + (c.com2comPeerPort ? ' ⇄ ' + c.com2comPeerPort : ''))
    : c.dteAddress.trim();
  return '注册服务器 ' + reg + proxy + ' · 本地 SIP ' + c.sipPort + ' · 抖动 ' + c.jitterMs + ' ms · DTE ' + dteText;
}

/** 仅用于 UI 收集端口字段的字符串解析；校验仍由 validateConfig 统一完成。 */
export function numericField(raw: string): number {
  const t = raw.trim();
  return /^\d+$/.test(t) ? Number(t) : Number.NaN;
}
