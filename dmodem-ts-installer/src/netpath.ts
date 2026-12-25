/**
 * Windows 网络路径探测与策略：系统代理 / PPP 拨号 / VPN 隧道。
 *
 * 关闭任何相关开关（默认）时，本模块给启动器一个「直连网卡」的 ifIndex 与
 * 本地地址：dmodemd 只在这些地址（及回环）上建立 SIP transport，并用
 * IP_UNICAST_IF / IPV6_UNICAST_IF 把 RTP/UDPTL/SPRT 的出站绑定到该接口。
 * 这样即使 PPP/拨号把默认路由改成低 metric，SIP/RTP 也不会离开直连网卡。
 *
 * 开启某一开关后，才允许把对应的接口作为 dmodemd 的绑定接口；系统代理
 * 则映射到 D-Modem 原生的 SIP 出站代理（SIP_PROXY）。
 */
import * as os from 'node:os';
import type { DModemConfig } from './types';
import { t } from './i18n';
import { windowsNeedsLegacyProbes } from './winver';
import { LEGACY_NET_PROBE_SCRIPT } from './legacy-probes';

export type PowerShellRunner = (script: string, timeoutMs?: number) => { ok: boolean; stdout: string; stderr: string; error?: string };
export type AdapterKind = 'direct' | 'vpn' | 'ppp' | 'other';

export interface NetAdapter {
  alias: string;
  description: string;
  guid: string;
  ifIndex: number;
  status: string;
  hardware: boolean;
  virtual: boolean;
  media: string;
  physical: string;
  ndis: number;
  ipv4: string[];
  ipv6: string[];
  routeMetric: number | null;
  kind: AdapterKind;
}

export interface NetProxy {
  enabled: boolean;
  server: string;
  pac: string;
  autoDetect: boolean;
}

export interface NetProbe {
  adapters: NetAdapter[];
  proxy: NetProxy;
  error?: string;
}

export const NET_MARK_BEGIN = '---DMODEM-NET-JSON---';
export const NET_MARK_END = '---DMODEM-NET-END---';

export function emptyNetProbe(error?: string): NetProbe {
  return { adapters: [], proxy: { enabled: false, server: '', pac: '', autoDetect: false }, error };
}

/** 只读探测：Get-NetAdapter/Get-NetRoute/Get-NetIPAddress + 当前用户 WinINET 代理设置。 */
export const NET_PROBE_SCRIPT = [
  "$ErrorActionPreference = 'SilentlyContinue'",
  "$r = [ordered]@{ adapters = @(); proxy = [ordered]@{ enabled = $false; server = ''; pac = ''; autoDetect = $false }; error = '' }",
  "try {",
  "  $metrics = @{}",
  "  foreach ($rt in @(Get-NetRoute -AddressFamily IPv4 -DestinationPrefix '0.0.0.0/0')) { if ($rt.State -eq 'Alive' -and $rt.NextHop -ne '0.0.0.0') { $m = 0; try { $m = [int]$rt.RouteMetric + [int]$rt.InterfaceMetric } catch { $m = [int]$rt.RouteMetric }; $ix = [int]$rt.InterfaceIndex; if ((-not $metrics.ContainsKey($ix)) -or $m -lt $metrics[$ix]) { $metrics[$ix] = $m } } }",
  "  foreach ($a in @(Get-NetAdapter -IncludeHidden)) { if ($a.Status -ne 'Up') { continue }; $ix = [int]$a.ifIndex; $v4 = @(Get-NetIPAddress -InterfaceIndex $ix -AddressFamily IPv4 | Where-Object { $_.AddressState -eq 'Preferred' } | ForEach-Object { [string]$_.IPAddress }); $v6 = @(Get-NetIPAddress -InterfaceIndex $ix -AddressFamily IPv6 | Where-Object { $_.AddressState -eq 'Preferred' } | ForEach-Object { [string]$_.IPAddress }); $metric = $null; if ($metrics.ContainsKey($ix)) { $metric = [int]$metrics[$ix] }; $r.adapters += @{ alias = [string]$a.Name; description = [string]$a.InterfaceDescription; guid = [string]$a.InterfaceGuid; ifIndex = $ix; status = [string]$a.Status; hardware = [bool]$a.HardwareInterface; virtual = [bool]$a.Virtual; media = [string]$a.MediaType; physical = [string]$a.PhysicalMediaType; ndis = [int]$a.NdisPhysicalMedium; ipv4 = @($v4); ipv6 = @($v6); routeMetric = $metric } }",
  "  $ies = Get-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'",
  "  $r.proxy.enabled = ([int]$ies.ProxyEnable -eq 1)",
  "  $r.proxy.server = [string]$ies.ProxyServer",
  "  $r.proxy.pac = [string]$ies.AutoConfigURL",
  "  $r.proxy.autoDetect = ([int]$ies.AutoDetect -eq 1)",
  "} catch { $r.error = [string]$_.Exception.Message }",
  "Write-Output '" + NET_MARK_BEGIN + "'",
  "$r | ConvertTo-Json -Depth 6 -Compress",
  "Write-Output '" + NET_MARK_END + "'",
].join('\n');

function asArr(v: any): any[] { return Array.isArray(v) ? v : (v === null || v === undefined ? [] : [v]); }

export function parseNetProbeOutput(raw: string): NetProbe | null {
  const a = raw.indexOf(NET_MARK_BEGIN);
  const b = raw.indexOf(NET_MARK_END);
  if (a < 0 || b <= a) return null;
  try {
    const j: any = JSON.parse(raw.slice(a + NET_MARK_BEGIN.length, b).trim());
    const adapters: NetAdapter[] = asArr(j.adapters).map((x: any) => {
      const base: Omit<NetAdapter, 'kind'> = {
        alias: String(x.alias || ''), description: String(x.description || ''), guid: String(x.guid || ''),
        ifIndex: Number(x.ifIndex) || 0, status: String(x.status || ''), hardware: x.hardware === true,
        virtual: x.virtual === true, media: String(x.media || ''), physical: String(x.physical || ''),
        ndis: Number(x.ndis) || 0,
        ipv4: asArr(x.ipv4).map((v: any) => String(v)).filter(Boolean),
        ipv6: asArr(x.ipv6).map((v: any) => String(v)).filter(Boolean),
        routeMetric: x.routeMetric === null || x.routeMetric === undefined ? null : Number(x.routeMetric),
      };
      return { ...base, kind: classifyAdapter(base) };
    });
    const p = j.proxy || {};
    const proxy: NetProxy = { enabled: p.enabled === true, server: String(p.server || ''), pac: String(p.pac || ''), autoDetect: p.autoDetect === true };
    return { adapters, proxy, error: j.error ? String(j.error) : undefined };
  } catch { return null; }
}

/** XP/Vista/7（及 32 位版本）用 PowerShell 2.0 兼容的 WMI 探测脚本；Windows 8+ x64 保持现代脚本。 */
export function netProbeScriptFor(arch: string = process.arch, release: string = os.release()): string {
  return windowsNeedsLegacyProbes(release, arch) ? LEGACY_NET_PROBE_SCRIPT : NET_PROBE_SCRIPT;
}

export function probeNet(runner: PowerShellRunner, timeoutMs = 30000, legacy: boolean = windowsNeedsLegacyProbes(os.release())): NetProbe {
  try {
    const r = runner(legacy ? LEGACY_NET_PROBE_SCRIPT : NET_PROBE_SCRIPT, timeoutMs);
    if (r.stdout) {
      const parsed = parseNetProbeOutput(r.stdout);
      if (parsed) return parsed;
    }
    return emptyNetProbe(r.error || r.stderr || '网络路径探测没有返回可解析的结果');
  } catch (err) {
    return emptyNetProbe('网络路径探测失败：' + (err instanceof Error ? err.message : String(err)));
  }
}

/** 把一块 Windows 网卡分到直连 / VPN / PPP / 其他。名字、描述、介质都看，避免漏掉本地化的名字。 */
export function classifyAdapter(a: Pick<NetAdapter, 'alias' | 'description' | 'media' | 'physical'>): AdapterKind {
  const text = (a.alias + ' ' + a.description + ' ' + a.media + ' ' + a.physical).toLowerCase();
  if (/isatap|teredo|6to4|ipv6 transition/.test(text)) return 'other';
  if (/wan miniport/.test(text)) {
    if (/pppoe|\bppp\b/.test(text)) return 'ppp';
    if (/pptp|l2tp|ikev2|sstp/.test(text)) return 'vpn';
    return 'other';
  }
  if (/pppoe|point[- ]to[- ]point|\bppp\b|宽带连接|拨号|dial[- ]?up|rasdial/.test(text)) return 'ppp';
  if (/vpn|tunnel|wireguard|openvpn|tap-windows|\btap\b|\btun\b|wintun|anyconnect|zerotier|tailscale|nordlynx|oray|sangfor|easyconnect|fortinet|forticlient|globalprotect|pulse secure|clash|mihomo|sing-box|nekoray|\bwarp\b/.test(text)) return 'vpn';
  return 'direct';
}

export function activeVpn(adapters: NetAdapter[]): NetAdapter[] {
  return adapters.filter((a) => a.kind === 'vpn' && a.status.toLowerCase() === 'up' && a.ipv4.length > 0);
}
export function activePpp(adapters: NetAdapter[]): NetAdapter[] {
  return adapters.filter((a) => a.kind === 'ppp' && a.status.toLowerCase() === 'up' && a.ipv4.length > 0);
}

/** 直连网卡：非 VPN/PPP、Up、有 IPv4。优先默认路由 metric 小、硬件网卡。 */
export function pickDirectAdapter(adapters: NetAdapter[]): NetAdapter | null {
  const c = adapters.filter((a) => a.kind === 'direct' && a.status.toLowerCase() === 'up' && a.ipv4.length > 0);
  if (!c.length) return null;
  c.sort((x, y) => {
    const mx = x.routeMetric === null ? 1e9 : x.routeMetric;
    const my = y.routeMetric === null ? 1e9 : y.routeMetric;
    if (mx !== my) return mx - my;
    if (x.hardware !== y.hardware) return x.hardware ? -1 : 1;
    return x.ifIndex - y.ifIndex;
  });
  return c[0];
}

function bestByRoute(list: NetAdapter[]): NetAdapter {
  return list.slice().sort((x, y) => {
    const mx = x.routeMetric === null ? 1e9 : x.routeMetric;
    const my = y.routeMetric === null ? 1e9 : y.routeMetric;
    if (mx !== my) return mx - my;
    return x.ifIndex - y.ifIndex;
  })[0];
}

/** 从 Windows 的 ProxyServer 值取 host:port；支持 'host:port' 与 'http=..;https=..;socks=..'。 */
export function windowsProxyEndpoint(p: NetProxy): string | null {
  if (!p.enabled || !p.server.trim()) return null;
  const s = p.server.trim();
  let value = s;
  if (s.includes('=')) {
    const parts = s.split(';').map((x) => x.trim()).filter(Boolean).map((x) => { const i = x.indexOf('='); return { k: i < 0 ? '' : x.slice(0, i).toLowerCase(), v: i < 0 ? x : x.slice(i + 1) }; });
    const pick = parts.find((x) => x.k.startsWith('socks')) || parts.find((x) => x.k.startsWith('https')) || parts.find((x) => x.k.startsWith('http')) || parts[0];
    if (pick) value = pick.v;
  }
  value = value.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/\/.*$/, '').trim();
  if (!value) return null;
  if (!/^[^\s:]+:\d+$/.test(value)) {
    if (/^[^\s:]+$/.test(value)) return value + ':80';
    return null;
  }
  return value;
}

export function manualProxyEndpoint(c: Pick<DModemConfig, 'proxyHost' | 'proxyPort'>): string | null {
  const h = c.proxyHost.trim();
  if (!h) return null;
  return h + ':' + (c.proxyPort ?? 5060);
}

export interface NetPlan {
  ok: boolean;
  message?: string;
  mode: 'direct' | 'vpn' | 'ppp';
  adapter?: NetAdapter;
  ifIndex?: number;
  addresses?: string[];
  sipProxy: string | null;
  label: string;
  detail: string;
  warnings: string[];
}

export function modeLabel(mode: NetPlan['mode']): string {
  return mode === 'vpn' ? 'VPN 隧道' : mode === 'ppp' ? 'PPP/拨号' : '直连';
}

function failPlan(message: string): NetPlan {
  return { ok: false, message, mode: 'direct', sipProxy: null, label: '', detail: '', warnings: [] };
}

/**
 * 计算 dmodemd 该绑定哪一块网卡 / 是否使用 SIP 代理。纯函数，可在测试里直接调用。
 * 规则：开关全关 = 只直连；开了 VPN/PPP 时必须真的有对应活动接口，否则明确报错；
 * 两者都开且有活动接口时，取默认路由 metric 较小的那个。
 */
export function planNetwork(cfg: DModemConfig, probe: NetProbe): NetPlan {
  const warnings: string[] = [];
  if (probe.error) return failPlan('网络路径探测失败：' + probe.error + '。请检查 Windows 网络服务（Get-NetAdapter / Get-NetRoute）是否可用后重试。');
  const vpn = cfg.netAllowVpn ? activeVpn(probe.adapters) : [];
  if (cfg.netAllowVpn && vpn.length === 0) return failPlan('已勾选“允许 VPN 隧道”，但当前没有已连接的 VPN 接口（需 Up 且有 IPv4 地址）。请先连接 VPN，或取消勾选这个选项。');
  const ppp = cfg.netAllowPpp ? activePpp(probe.adapters) : [];
  if (cfg.netAllowPpp && ppp.length === 0) return failPlan('已勾选“允许 PPP/拨号连接”，但当前没有活动的 PPP / 拨号接口（需 Up 且有 IPv4 地址）。请先连接拨号，或取消勾选这个选项。');
  let chosen: NetAdapter | null;
  if (vpn.length || ppp.length) chosen = bestByRoute([...vpn, ...ppp]);
  else chosen = pickDirectAdapter(probe.adapters);
  if (!chosen) return failPlan('找不到可用的直连网络接口：需要一个已连接（Up）且有 IPv4 地址的物理网卡。请检查网线/Wi‑Fi 后重试。');
  const mode: NetPlan['mode'] = chosen.kind === 'vpn' ? 'vpn' : chosen.kind === 'ppp' ? 'ppp' : 'direct';
  let sipProxy: string | null = null;
  if (cfg.netUseSystemProxy) {
    const viaWin = windowsProxyEndpoint(probe.proxy);
    const viaManual = manualProxyEndpoint(cfg);
    sipProxy = viaWin || viaManual;
    if (!sipProxy) {
      const why = probe.proxy.enabled && !viaWin
        ? 'Windows 系统代理的地址无法解析（' + probe.proxy.server + '）。'
        : probe.proxy.pac
          ? 'Windows 当前使用自动配置脚本（PAC：' + probe.proxy.pac + '），D-Modem 不支持 PAC。'
          : 'Windows 系统代理未启用（ProxyEnable=0）。';
      return failPlan('已勾选“使用系统代理服务器”，但没有可用的代理路径。' + why + '请在 Windows 设置里配置固定的代理服务器和端口，或在控制面板填写“手动 SIP 出站代理”后重试；也可以取消勾选，改用强制直连。');
    }
    warnings.push('系统代理路径通过 D-Modem 原生的 SIP 出站代理（SIP_PROXY）生效；Windows 的 HTTP/PAC 代理无法承载 SIP/RTP。若该地址不是 SIP 出站代理，注册会失败，请改用手动 SIP 出站代理或关闭此选项。');
  }
  const addrs = chosen.ipv4.slice();
  if (!addrs.length) return failPlan('选中的网络接口没有 IPv4 地址，无法绑定 SIP/RTP。');
  const label = modeLabel(mode) + ' · ' + chosen.alias;
  const detail = modeLabel(mode) + ' · ' + chosen.alias + '（ifIndex ' + chosen.ifIndex + '，' + addrs.join(', ') + '）· 接口绑定已生效' + (sipProxy ? ' · SIP 代理 ' + sipProxy : '');
  return { ok: true, mode, adapter: chosen, ifIndex: chosen.ifIndex, addresses: addrs, sipProxy, label, detail, warnings };
}

/** 控制面板上的可用性文字（读取探测结果，不改动任何设置）。 */
export function networkAvailabilityText(probe: NetProbe): string {
  const win = windowsProxyEndpoint(probe.proxy);
  let proxyLine: string;
  if (win) proxyLine = t('Windows 系统代理：', 'Windows system proxy: ') + win;
  else if (probe.proxy.pac) proxyLine = t('Windows 系统代理：PAC 自动配置（D-Modem 不支持）', 'Windows system proxy: PAC auto-config (not supported by D-Modem)');
  else proxyLine = t('Windows 系统代理：未启用或未配置', 'Windows system proxy: off or not configured');
  const vpn = activeVpn(probe.adapters);
  const ppp = activePpp(probe.adapters);
  const direct = pickDirectAdapter(probe.adapters);
  const pppLine = t('PPP/拨号接口：', 'PPP / dial-up: ') + (ppp.length ? ppp.map((a) => a.alias + ' (' + a.ipv4[0] + ')').join(t('、', ', ')) : t('未检测到活动连接', 'none active'));
  const vpnLine = t('VPN 隧道：', 'VPN tunnels: ') + (vpn.length ? vpn.map((a) => a.alias + ' (' + a.ipv4[0] + ')').join(t('、', ', ')) : t('未检测到活动隧道', 'none active'));
  const directLine = t('直连网卡：', 'Direct adapter: ') + (direct ? direct.alias + t('（ifIndex ', ' (ifIndex ') + direct.ifIndex + t('，', ', ') + direct.ipv4.join(', ') + t('）', ')') : t('未找到', 'not found'));
  return proxyLine + ' · ' + pppLine + '\n' + directLine + ' · ' + vpnLine;
}
