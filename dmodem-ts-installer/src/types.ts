export type DteMode = 'com2com' | 'com' | 'tcp';

/** 一份配置同时驱动安装器、控制面板和 D-Modem 启动器。 */
export interface DModemConfig {
  username: string;
  password: string;
  serverHost: string;
  serverPort: number;
  proxyHost: string;
  proxyPort: number | null;
  sipPort: number;
  jitterMs: number;
  logLevel: number;
  country: string;
  dteMode: DteMode;
  dteAddress: string;
  /** com2com 端口对的另一个端点（Windows 调制解调器 / 终端侧）。com2com 模式下与 dteAddress 配对。 */
  com2comPeerPort: string;
  sipTcp: boolean;
  sipT38: boolean;
  sipRed: number;
  dspV91K: string;
  instanceName: string;
  /** 使用 Windows 系统代理（映射到 D-Modem 原生的 SIP 出站代理）。默认关闭。 */
  netUseSystemProxy: boolean;
  /** 允许 D-Modem 的 SIP/RTP 走活动的 PPP / 拨号接口。默认关闭。 */
  netAllowPpp: boolean;
  /** 允许 D-Modem 的 SIP/RTP 走活动的 VPN 隧道接口。默认关闭。 */
  netAllowVpn: boolean;
  /** 旧 config.env 的兼容字段：dmodemd 没有传真总开关（AT+FCLASS 切换），此字段不参与 buildModemEnv。 */
  faxEnabled: boolean;
}

export interface ValidationIssue {
  field: string;
  message: string;
  blocking: boolean;
}

export interface DetectionItem {
  level: 'ok' | 'warn' | 'fail';
  title: string;
  detail: string;
}

export interface RuntimeState {
  schema: 1;
  status: 'starting' | 'running' | 'stopping' | 'stopped' | 'error';
  workerPid: number | null;
  modemPid: number | null;
  startedAt: string | null;
  updatedAt: string;
  configHash: string | null;
  dte: string | null;
  exitCode?: number | null;
  message?: string;
  /** 本次运行真正生效的网络路径（由监督进程在启动前解析并写入）。 */
  network?: NetworkStateInfo;
}

export interface NetworkStateInfo {
  mode: 'direct' | 'vpn' | 'ppp';
  label: string;
  detail: string;
  ifIndex: number;
  addresses: string[];
  sipProxy: string | null;
}

/** dmodemd 通过 DMODEM_STATUS_FILE 写出的实时连接统计（来自 modem 核心，与 ATI11 同源）。 */
export interface LiveStatus {
  schema: number;
  ts: number;
  link: 'idle' | 'connecting' | 'online' | 'hangingup' | string;
  offhook: boolean;
  txRate: number;
  rxRate: number;
  modulation: string;
  protocol: string;
  compression: string;
  fax: boolean;
}

export interface StartResult {
  ok: boolean;
  message: string;
}
