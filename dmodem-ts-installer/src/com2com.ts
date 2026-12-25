import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import * as os from 'node:os';
import * as path from 'node:path';
import * as sea from 'node:sea';
import type { DModemConfig } from './types';
import { t, translate } from './i18n';
import { appExecutablePath } from './runtime';
import { parseWindowsRelease, windowsNeedsLegacyProbes } from './winver';
import { legacyCom2ComProbeScript } from './legacy-probes';

/**
 * com2com / com0com 3.0.0.0 支持。
 *
 * 选用的驱动文件来自 Microsoft Update Catalog 的 "Vyacheslav Frolov - CNCPorts / Ports"
 * 3.0.0.0 驱动更新（AMD64，2015-10-10）。DriverStore 目录签名签发者为
 * "Microsoft Windows Hardware Compatibility Publisher"（WHCP），签名有效。
 * Windows 11 开启 Secure Boot 时仍可加载；不必关闭 Secure Boot / 驱动签名强制 / HVCI。
 * 详见 docs/com2com-research.md。
 */

export const COM2COM_VERSION = '3.0.0.0';
export const COM2COM_STAGE_DIRNAME = 'com2com';

/** 内嵌的 com2com 负载（文件名、SHA-256、字节数）。构建时与 vendor/com2com/payload 比对。 */
export const COM2COM_FILES: Record<string, { sha256: string; bytes: number }> = {
  'com0com.sys': { sha256: 'ad88ac144ea83aad589a89c9b24a13ec541997e0fa2270bf5d86b6c85e21e4f4', bytes: 97800 },
  'com0com.cat': { sha256: 'faac35d4e5f28eda2a4863743ebcc603243505af71e8b259061c3ddbb4cd0d06', bytes: 11947 },
  'com0com.inf': { sha256: '0b67398da48325030d66d41cd24f4e61b3b7e75ca60a58b99fb620c41b0ccc4e', bytes: 3637 },
  'cncport.cat': { sha256: 'a67243b9b4f06396360b5a43d846db2b39689b42d243cb9b0fb9f51c549c5de7', bytes: 11947 },
  'cncport.inf': { sha256: '2bd7278d5a36d4f4b9e48655acde0a4ccf531e608616d201dd6a66eb4d043839', bytes: 3577 },
  'comport.cat': { sha256: 'eb4c1a86b082dd3076e5f5bd2ce8d668624b97ec280d31a944f2c3df345d9b32', bytes: 11948 },
  'comport.inf': { sha256: '7664cedd0796262dec039b6676ff4a9e589ec53207e2b5c55f5748e8eb4e233b', bytes: 3657 },
  'setupc.exe': { sha256: 'cf007dd1154b1b0e1190dad7840b448d1cfae2abbdd2a80cb8ee3c700cfd42d3', bytes: 17328 },
  'setup.dll': { sha256: 'eaf2da64a93bb65bf27f8c1bcf4d5dd7f0aaaea4e64373dac248146e2912ac02', bytes: 73136 },
};

/** Windows XP / 32 位专用 com0com 3.0.0.0 i386 签名包（CyberCircuits 签名，7 个文件；3 个 INF 共用 com0com.cat）。 */
export const COM2COM_XP_FILES: Record<string, { sha256: string; bytes: number }> = {
  'com0com.sys': { sha256: '5f6b3f03160cd4a539337c79b44242dfad6095d1752dae94271dd6e20d733c02', bytes: 71088 },
  'com0com.cat': { sha256: '4e7a71c21e867190ed8c02d41bcc224682ca1162eb20193160c6fef21b1a2bad', bytes: 10595 },
  'com0com.inf': { sha256: 'd4e49d561800d1dad11dacd803b21d85e04523eb15c85a28cf7c94e5867231ec', bytes: 3635 },
  'cncport.inf': { sha256: '2485cf4073418d6051c16289dab47663c0d6d7fd1b02a1b7f7f4241b97f5a2ed', bytes: 3100 },
  'comport.inf': { sha256: 'e901239f3b05a952d2bb63fd9f30b6898521c4e943bbc1d03219cf09ee42a517', bytes: 3182 },
  'setupc.exe': { sha256: '201e3ce5f2fbe501fb8ca125e1874d7d2d757761eb3a86dddaf324704fca7da3', bytes: 17840 },
  'setup.dll': { sha256: '6dd5b57c7236f3c5170eb40825505fc8d1327c7a5098eec8267a3b2b8cec4649', bytes: 63408 },
};

export type Com2ComArch = 'x64' | 'ia32';

export function com2comFilesForArch(arch: string = process.arch): Record<string, { sha256: string; bytes: number }> {
  return arch === 'ia32' ? COM2COM_XP_FILES : COM2COM_FILES;
}

export function com2comExpectedSigner(arch: string = process.arch): string {
  return arch === 'ia32' ? 'CyberCircuits' : 'Microsoft Windows Hardware Compatibility Publisher';
}

/** 按 OS 与架构选择探测脚本：XP/Vista/7（以及 32 位版）用 PowerShell 2.0 兼容脚本，Win8+ x64 用现代脚本。 */
export function com2comProbeScriptFor(arch: string = process.arch, release: string = os.release()): string {
  if (windowsNeedsLegacyProbes(release, arch)) return legacyCom2ComProbeScript(com2comExpectedSigner(arch));
  return COM2COM_PROBE_SCRIPT;
}

export function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function isSeaApp(): boolean {
  try { return sea.isSea(); } catch { return false; }
}

/** 开发运行时从 vendor 读取；SEA 成品从内嵌资产读取。 */
export function com2comAsset(name: string, arch: string = process.arch): Buffer {
  const files = com2comFilesForArch(arch);
  if (!files[name]) throw new Error('未知的 com2com 负载文件：' + name);
  if (isSeaApp()) return Buffer.from(sea.getRawAsset('com2com/' + name));
  if (arch === 'ia32') return readFileSync(path.resolve(__dirname, '..', 'vendor', 'com2com', 'xp-i386', 'payload', name));
  return readFileSync(path.resolve(__dirname, '..', 'vendor', 'com2com', 'payload', name));
}

export function com2comStageDir(installDir: string): string {
  return path.join(path.resolve(installDir), COM2COM_STAGE_DIRNAME);
}

// ---------------------------------------------------------------------------
// 只读探测（不需要管理员权限）
// ---------------------------------------------------------------------------

export interface Com2ComProbe {
  isAdmin: boolean;
  osBuild: number;
  osCaption: string;
  secureBoot: boolean | null;
  vbsStatus: number | null;
  hvciRunning: boolean;
  hvciConfigured: boolean;
  hvciEnabled: boolean | null;
  driverState: string;
  driverPath: string;
  whcpInstalled: boolean;
  whcpSigner: string;
  whcpDir: string;
  busStatus: string;
  ports: Array<{ instanceId: string; friendlyName: string; port: string; status: string; problem: number }>;
  modems: Array<{ name: string; instanceId: string; status: string; problem: number; service: string }>;
  modemAttach: Array<{
    key: string; attachedTo: string; friendlyName: string; driverDesc: string; infPath: string;
    instanceId: string; init: string; dcbHex: string;
  }>;
  probeError?: string;
}

export function emptyProbe(error?: string): Com2ComProbe {
  return {
    isAdmin: false, osBuild: 0, osCaption: '', secureBoot: null, vbsStatus: null,
    hvciRunning: false, hvciConfigured: false, hvciEnabled: null,
    driverState: '', driverPath: '', whcpInstalled: false, whcpSigner: '', whcpDir: '', busStatus: '',
    ports: [], modems: [], modemAttach: [], probeError: error,
  };
}

export const PROBE_MARK_BEGIN = '---DMODEM-COM2COM-JSON---';
export const PROBE_MARK_END = '---DMODEM-COM2COM-END---';

/** 该 PowerShell 脚本只读取注册表 / CIM / PnP 信息，不修改任何系统状态。 */
export const COM2COM_PROBE_SCRIPT = [
  "$ErrorActionPreference = 'SilentlyContinue'",
  "$r = [ordered]@{}",
  "$r.isAdmin = $false",
  "try { $r.isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) } catch {}",
  "$r.osBuild = 0",
  "try { $r.osBuild = [int][Environment]::OSVersion.Version.Build } catch {}",
  "$r.osCaption = ''",
  "try { $r.osCaption = [string](Get-CimInstance Win32_OperatingSystem).Caption } catch {}",
  "$r.secureBoot = $null",
  "try { $sb = Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\SecureBoot\\State'; if ($null -ne $sb.UEFISecureBootEnabled) { $r.secureBoot = ([int]$sb.UEFISecureBootEnabled -eq 1) } } catch {}",
  "$r.vbsStatus = $null; $r.hvciRunning = $false; $r.hvciConfigured = $false",
  "try { $dg = Get-CimInstance Win32_DeviceGuard -Namespace root\\Microsoft\\Windows\\DeviceGuard; $r.vbsStatus = [int]$dg.VirtualizationBasedSecurityStatus; $r.hvciRunning = (@($dg.SecurityServicesRunning) -contains 2); $r.hvciConfigured = (@($dg.SecurityServicesConfigured) -contains 2) } catch {}",
  "$r.hvciEnabled = $null",
  "try { $hk = Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\DeviceGuard\\Scenarios\\HypervisorEnforcedCodeIntegrity'; if ($null -ne $hk.Enabled) { $r.hvciEnabled = ([int]$hk.Enabled -eq 1) } } catch {}",
  "$r.driverState = ''; $r.driverPath = ''",
  "try { $sd = Get-CimInstance Win32_SystemDriver -Filter \"Name='com0com'\"; if ($sd) { $r.driverState = [string]$sd.State; $r.driverPath = [string]$sd.PathName } } catch {}",
  "$r.whcpInstalled = $false; $r.whcpSigner = ''; $r.whcpDir = ''",
  "try {",
  "  foreach ($d in @(Get-ChildItem (Join-Path $env:SystemRoot 'System32\\DriverStore\\FileRepository') -Directory -Filter 'com0com.inf_*')) {",
  "    $cat = @(Get-ChildItem $d.FullName -Filter '*.cat' | Select-Object -First 1)",
  "    if ($cat.Count -gt 0) { $okw = $false; try { $sig = Get-AuthenticodeSignature -LiteralPath $cat[0].FullName -ErrorAction Stop; if ($sig.Status -eq 'Valid' -and ([string]$sig.SignerCertificate.Subject) -match 'Microsoft Windows Hardware Compatibility Publisher') { $okw = $true } } catch {}; if (-not $okw) { try { $cert = [System.Security.Cryptography.X509Certificates.X509Certificate]::CreateFromSignedFile($cat[0].FullName); if ($cert -and ([string]$cert.Subject) -match 'Microsoft Windows Hardware Compatibility Publisher') { $okw = $true } } catch {} }; if ($okw) { $r.whcpInstalled = $true; $r.whcpSigner = 'Microsoft Windows Hardware Compatibility Publisher'; $r.whcpDir = [string]$d.Name } }",
  "  }",
  "} catch {}",
  "$r.busStatus = ''; $r.ports = @(); $r.modems = @(); $r.modemAttach = @()",
  "try { $bus = @(Get-PnpDevice -Class CNCPorts -PresentOnly:$true | Where-Object { $_.InstanceId -like 'ROOT\\COM0COM*' } | Select-Object -First 1); if ($bus.Count -gt 0) { $r.busStatus = [string]$bus[0].Status } } catch {}",
  "try { foreach ($p in @(Get-PnpDevice -Class Ports -PresentOnly:$true | Where-Object { $_.InstanceId -like 'COM0COM\\PORT\\*' } | Sort-Object InstanceId)) { $m = [regex]::Match([string]$p.FriendlyName, '\\((COM\\d+)\\)'); $port = ''; if ($m.Success) { $port = $m.Groups[1].Value }; $r.ports += @{ instanceId = [string]$p.InstanceId; friendlyName = [string]$p.FriendlyName; port = $port; status = [string]$p.Status; problem = [int]$p.Problem } } } catch {}",
  "try { foreach ($pe in @(Get-CimInstance Win32_PnPEntity | Where-Object { $_.PNPClass -eq 'Modem' })) { $r.modems += @{ name = [string]$pe.Name; instanceId = [string]$pe.DeviceID; status = [string]$pe.Status; problem = [int]$pe.ConfigManagerErrorCode; service = [string]$pe.Service } } } catch {}",
  "$r.modemDriverKeys = @{}",
  "try { foreach ($mm in @($r.modems)) { $dk = [string](Get-PnpDeviceProperty -InstanceId $mm.instanceId -KeyName 'DEVPKEY_Device_Driver' -ErrorAction SilentlyContinue).Data; $mt = ([string]$dk).Split([char]92)[-1]; if ($mt) { $r.modemDriverKeys[$mt] = [string]$mm.instanceId } } } catch {}",
  "try { $rk = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SYSTEM\\CurrentControlSet\\Control\\Class\\{4D36E96D-E325-11CE-BFC1-08002BE10318}', $false); if ($rk) { foreach ($kn in @($rk.GetSubKeyNames())) { $k = $rk.OpenSubKey($kn); if ($k) { $at = [string]$k.GetValue('AttachedTo'); if ($at) { $inits = @(); try { $ik = $k.OpenSubKey('Init'); if ($ik) { foreach ($vn in $ik.GetValueNames()) { $inits += [string]$ik.GetValue($vn) }; $ik.Close() } } catch {}; $dcbx = ''; try { $dv = $k.GetValue('DCB'); if ($dv -and $dv.Length -ge 28) { $dcbx = (($dv | ForEach-Object { $_.ToString('X2') }) -join ' ') } } catch {}; $r.modemAttach += @{ key = [string]$kn; attachedTo = $at; friendlyName = [string]$k.GetValue('FriendlyName'); driverDesc = [string]$k.GetValue('DriverDesc'); infPath = [string]$k.GetValue('InfPath'); instanceId = [string]($r.modemDriverKeys[[string]$kn]); init = (@($inits) -join '|'); dcbHex = $dcbx } }; $k.Close() } }; $rk.Close() } } catch {}",
  "Write-Output '" + PROBE_MARK_BEGIN + "'",
  "$r | ConvertTo-Json -Depth 6 -Compress",
  "Write-Output '" + PROBE_MARK_END + "'",
].join('\n');

function asBool(v: any): boolean { return v === true || v === 1 || v === '1' || v === 'True'; }
function asArray(v: any): any[] { return Array.isArray(v) ? v : (v === null || v === undefined ? [] : [v]); }

export function parseProbeOutput(raw: string): Com2ComProbe {
  const a = raw.indexOf(PROBE_MARK_BEGIN);
  const b = raw.indexOf(PROBE_MARK_END);
  if (a < 0 || b <= a) return emptyProbe('无法解析 com2com 环境探测结果');
  const jsonText = raw.slice(a + PROBE_MARK_BEGIN.length, b).trim();
  try {
    const j: any = JSON.parse(jsonText);
    return {
      isAdmin: asBool(j.isAdmin),
      osBuild: Number(j.osBuild) || 0,
      osCaption: String(j.osCaption || ''),
      secureBoot: j.secureBoot === null || j.secureBoot === undefined ? null : asBool(j.secureBoot),
      vbsStatus: j.vbsStatus === null || j.vbsStatus === undefined ? null : Number(j.vbsStatus),
      hvciRunning: asBool(j.hvciRunning),
      hvciConfigured: asBool(j.hvciConfigured),
      hvciEnabled: j.hvciEnabled === null || j.hvciEnabled === undefined ? null : asBool(j.hvciEnabled),
      driverState: String(j.driverState || ''),
      driverPath: String(j.driverPath || ''),
      whcpInstalled: asBool(j.whcpInstalled),
      whcpSigner: String(j.whcpSigner || ''),
      whcpDir: String(j.whcpDir || ''),
      busStatus: String(j.busStatus || ''),
      ports: asArray(j.ports).map((p: any) => ({ instanceId: String(p.instanceId || ''), friendlyName: String(p.friendlyName || ''), port: String(p.port || ''), status: String(p.status || ''), problem: Number(p.problem) || 0 })),
      modems: asArray(j.modems).map((m: any) => ({ name: String(m.name || ''), instanceId: String(m.instanceId || ''), status: String(m.status || ''), problem: Number(m.problem) || 0, service: String(m.service || '') })),
      modemAttach: asArray(j.modemAttach).map((m: any) => ({
        key: String(m.key || ''), attachedTo: String(m.attachedTo || ''), friendlyName: String(m.friendlyName || ''),
        driverDesc: String(m.driverDesc || ''), infPath: String(m.infPath || ''), instanceId: String(m.instanceId || ''),
        init: String(m.init || ''), dcbHex: String(m.dcbHex || ''),
      })),
    };
  } catch (err) {
    return emptyProbe('com2com 环境探测结果不是合法 JSON：' + (err instanceof Error ? err.message : String(err)));
  }
}

let probeRunner: ((script: string, timeoutMs: number) => { ok: boolean; stdout: string; stderr: string; error?: string }) | null = null;
/** 注入外壳执行器（core.runPowerShell）。避免模块初始化时循环依赖取值。 */
export function setProbePowerShellRunner(fn: typeof probeRunner): void { probeRunner = fn; }

export function probeCom2Com(timeoutMs = 30000): Com2ComProbe {
  const runner = probeRunner;
  if (!runner) return emptyProbe('未初始化 PowerShell 执行器');
  let last: Com2ComProbe = emptyProbe('com2com 环境探测没有返回结果');
  const probeScript = com2comProbeScriptFor();
  // 本机安全软件的 AMSI 提供程序偶发崩溃会让 PowerShell 进程异常退出：重试几次再判定失败。
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = runner(probeScript, Math.min(timeoutMs, 25000));
      if (!r.stdout) {
        last = emptyProbe(r.error || r.stderr || 'com2com 环境探测没有返回结果');
      } else {
        last = parseProbeOutput(r.stdout);
        if (!last.probeError) return last;
      }
    } catch (err) {
      last = emptyProbe('com2com 环境探测失败：' + (err instanceof Error ? err.message : String(err)));
    }
    if (attempt < 2) { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 700); } catch { /* ignore */ } }
  }
  return last;
}

/** 从 PnP 端口列表里选出 com0com 端口对（CNCA = D-Modem 侧，CNCB = 对端）；按编号支持多对，优先状态正常的。 */
export function pickCom2ComPair(ports: Com2ComProbe['ports']): { dte: string; peer: string; dteInstance: string; peerInstance: string } | null {
  type Port = Com2ComProbe['ports'][number];
  const pairs = new Map<string, { a?: Port; b?: Port }>();
  for (const p of ports) {
    const m = /\\PORT\\CNC([AB])(\d+)$/i.exec(p.instanceId);
    if (!m || !/^COM\d+$/i.test(p.port)) continue;
    const entry = pairs.get(m[2]) ?? {};
    if (m[1].toUpperCase() === 'A') entry.a = p; else entry.b = p;
    pairs.set(m[2], entry);
  }
  const complete: Array<{ key: number; a: Port; b: Port }> = [];
  for (const [key, e] of pairs) if (e.a && e.b) complete.push({ key: Number(key), a: e.a, b: e.b });
  complete.sort((x, y) => x.key - y.key);
  if (!complete.length) return null;
  const chosen = complete.find((p) => portIsHealthy(p.a) && portIsHealthy(p.b)) ?? complete[0];
  return { dte: chosen.a.port.toUpperCase(), peer: chosen.b.port.toUpperCase(), dteInstance: chosen.a.instanceId, peerInstance: chosen.b.instanceId };
}

function portIsHealthy(p: Pick<Com2ComProbe['ports'][number], 'status' | 'problem'>): boolean {
  return p.status.trim().toUpperCase() === 'OK' && Number(p.problem) === 0;
}

export function findAttachedModem(env: Com2ComProbe, peerPort: string): Com2ComProbe['modemAttach'][number] | undefined {
  const peer = (peerPort || '').toUpperCase();
  if (!peer) return undefined;
  return env.modemAttach.find((m) => m.attachedTo.toUpperCase() === peer);
}

/** com2com 本身（驱动/端口）的就绪条件。系统调制解调器绑定与配置另见 modemReadinessProblems。 */
export function com2comReadinessProblems(env: Com2ComProbe, dtePort: string, peerPort: string): string[] {
  const problems: string[] = [];
  if (!env.whcpInstalled) problems.push('未检测到已安装的 com0com 驱动（签名/文件校验未通过）');
  if (env.driverState.trim().toLowerCase() !== 'running') problems.push('com0com 驱动服务未运行（当前：' + (env.driverState || '未知') + '）');
  for (const [label, port] of [['DTE', dtePort.trim().toUpperCase()], ['对端', peerPort.trim().toUpperCase()]] as const) {
    const dev = env.ports.find((p) => p.port.toUpperCase() === port);
    if (!dev) problems.push(label + '端口 ' + (port || '（空）') + ' 不在 com0com 虚拟串口列表中');
    else if (!portIsHealthy(dev)) problems.push(label + '端口 ' + port + ' 状态异常（' + (dev.status || '未知') + '，问题码 ' + dev.problem + '）');
  }
  return problems;
}

/** 一对 com0com 端口是否本身就是健康可用的（状态 OK 且没有设备问题码）。 */
function pairIsHealthy(env: Com2ComProbe, pair: { dteInstance: string; peerInstance: string }): boolean {
  const a = env.ports.find((p) => p.instanceId === pair.dteInstance);
  const b = env.ports.find((p) => p.instanceId === pair.peerInstance);
  return !!a && !!b && portIsHealthy(a) && portIsHealthy(b);
}

/**
 * 更新安装时判断能否直接沿用现有 com0com：必须是 WHCP 签名驱动、服务正在运行，且存在
 * 一对两个端点都正常的虚拟串口。优先返回 config.env 里正在用的那一对；配置的端口不
 * 匹配（或没有配置）时，才退回任意编号最小的健康端口对。
 * 只看运行状态，不做任何安装/修改；返回 null 时调用方才走原来的安装流程。
 */
export function findHealthyCom2ComPair(env: Com2ComProbe, cfg?: Pick<DModemConfig, 'dteAddress' | 'com2comPeerPort'>): { dte: string; peer: string; dteInstance: string; peerInstance: string } | null {
  if (!env.whcpInstalled || env.driverState.trim().toLowerCase() !== 'running') return null;
  if (cfg) {
    const dte = (cfg.dteAddress || '').trim().toUpperCase();
    const peer = (cfg.com2comPeerPort || '').trim().toUpperCase();
    const a = env.ports.find((p) => p.port.toUpperCase() === dte);
    const b = env.ports.find((p) => p.port.toUpperCase() === peer);
    if (dte && peer && a && b && a.instanceId !== b.instanceId &&
        /\\PORT\\CNC([AB])(\d+)$/i.test(a.instanceId) &&
        /\\PORT\\CNC([AB])(\d+)$/i.test(b.instanceId)) {
      const ma = /\\PORT\\CNC([AB])(\d+)$/i.exec(a.instanceId)!;
      const mb = /\\PORT\\CNC([AB])(\d+)$/i.exec(b.instanceId)!;
      if (ma[1].toUpperCase() !== mb[1].toUpperCase() && ma[2] === mb[2] && portIsHealthy(a) && portIsHealthy(b))
        return { dte, peer, dteInstance: a.instanceId, peerInstance: b.instanceId };
    }
  }
  const pair = pickCom2ComPair(env.ports);
  return pair && pairIsHealthy(env, pair) ? pair : null;
}

/** 标准 56000 bps 调制解调器（Windows 自带 mdmgen.inf 的 Moto1_Gen 型号）。 */
export function isStandard56000Modem(m: Com2ComProbe['modemAttach'][number]): boolean {
  return /56000/i.test(m.driverDesc || '');
}

/** 解析调制解调器驱动键里的 DCB：硬件流控 = fOutxCtsFlow=1 且 fRtsControl=HANDSHAKE(2)。 */
export function parseModemDcb(dcbHex: string): { flags: number; outxCtsFlow: boolean; rtsControl: number; flowControlOff: boolean } | null {
  try {
    const hex = (dcbHex || '').replace(/\s+/g, '');
    if (hex.length < 28 * 2) return null;
    const buf = Buffer.from(hex.slice(0, 28 * 2), 'hex');
    const flags = buf.readUInt32LE(8);
    const outxCtsFlow = ((flags >>> 2) & 1) === 1;
    const rtsControl = (flags >>> 12) & 3;
    return { flags, outxCtsFlow, rtsControl, flowControlOff: !outxCtsFlow && rtsControl !== 2 };
  } catch { return null; }
}

/** 对端调制解调器是否已完成 自动绑定 + ATX3 + 关闭硬件流控 的验证。空数组才算通过。 */
export function modemReadinessProblems(env: Com2ComProbe, peerPort: string): string[] {
  const problems: string[] = [];
  const m = findAttachedModem(env, peerPort);
  if (!m) { problems.push('设备管理器“调制解调器”类中没有绑定到 ' + (peerPort || '（空）') + ' 的调制解调器'); return problems; }
  const mdev = env.modems.find((x) => (x.instanceId || '').toUpperCase() === (m.instanceId || '').toUpperCase());
  if (!m.instanceId) problems.push('探测结果缺少调制解调器设备实例 ID');
  else if (!mdev) problems.push('找不到对应设备实例（' + m.instanceId + '）');
  if (mdev && mdev.problem !== 0) problems.push('调制解调器设备状态异常（问题码 ' + mdev.problem + '）');
  if (mdev && mdev.status && mdev.status.toLowerCase() !== 'ok') problems.push('调制解调器设备状态不是 OK（' + mdev.status + '）');
  if (mdev && !/^(modem|unimodem)$/i.test(mdev.service || '')) problems.push('调制解调器没有绑定到系统 Modem 服务（' + (mdev.service || '空') + '）');
  if (!isStandard56000Modem(m)) problems.push('没有绑定 Windows 自带的“标准 56000 bps 调制解调器”驱动（当前：' + (m.driverDesc || m.infPath || '未知') + '）');
  if (!/ATX3/i.test(m.init || '')) problems.push('初始化指令不是 ATX3（当前：' + (m.init || '未设置') + '）');
  const dcb = parseModemDcb(m.dcbHex || '');
  if (!dcb) problems.push('读不到调制解调器 DCB，无法确认硬件流控设置');
  else if (!dcb.flowControlOff) problems.push('硬件流控仍开启（fOutxCtsFlow=' + dcb.outxCtsFlow + '，fRtsControl=' + dcb.rtsControl + '）');
  return problems;
}

/** 我们已经创建的调制解调器：同名（FriendlyName）。 */
export function findOurModem(env: Com2ComProbe): Com2ComProbe['modemAttach'][number] | undefined {
  return env.modemAttach.find((m) => m.friendlyName === 'D-Modem (com2com)');
}

function signerShortLabel(s?: string): string {
  const v = (s || '').trim();
  if (!v) return com2comExpectedSigner();
  if (v === 'Microsoft Windows Hardware Compatibility Publisher') return 'Microsoft WHCP';
  return v;
}

function driverStateText(s: string): string {
  switch (s.toLowerCase()) {
    case 'running': return t('正在运行', 'running');
    case 'stopped': return t('已停止', 'stopped');
    default: return s || t('未加载', 'not loaded');
  }
}

/** 控制面板 / 完成页使用的 3 行状态文字。 */
export function com2comStatusLines(env: Com2ComProbe, cfg: DModemConfig): string[] {
  const lines: string[] = [];
  if (env.whcpInstalled) {
    const signerLabel = signerShortLabel(env.whcpSigner);
    lines.push(t('com2com 驱动：已安装 · com0com ' + COM2COM_VERSION + ' · ' + signerLabel + ' 签名 · 服务', 'com2com driver: installed · com0com ' + COM2COM_VERSION + ' · ' + signerLabel + ' signed · service ') + driverStateText(env.driverState));
  } else {
    lines.push(t('com2com 驱动：未安装或签名不符', 'com2com driver: not installed or signature mismatch') + (env.driverState ? t('（服务', ' (service ') + driverStateText(env.driverState) + t('）', ')') : ''));
  }
  const dte = (cfg.dteAddress || '').trim().toUpperCase();
  const peer = (cfg.com2comPeerPort || '').trim().toUpperCase();
  const dteDev = env.ports.find((p) => p.port.toUpperCase() === dte);
  const peerDev = env.ports.find((p) => p.port.toUpperCase() === peer);
  if (dteDev && peerDev) {
    lines.push(t('虚拟串口：', 'Virtual ports: ') + dte + t('（D-Modem 端点）⇄ ', ' (D-Modem side) ⇄ ') + peer + t('（调制解调器侧） · ', ' (modem side) · ') + dteDev.status + ' / ' + peerDev.status);
  } else if (env.ports.length) {
    lines.push(t('虚拟串口：', 'Virtual ports: ') + env.ports.map((p) => p.port || p.friendlyName).join(t('、', ', ')) + t(' 与 config.env 不一致', ' (does not match config.env)'));
  } else lines.push(t('虚拟串口：未创建', 'Virtual ports: none created'));
  const mod = findAttachedModem(env, peer);
  if (mod) {
    const probs = modemReadinessProblems(env, peer);
    const dcb = parseModemDcb(mod.dcbHex || '');
    const flags = [isStandard56000Modem(mod) ? t('标准 56000 bps 驱动', 'standard 56000 bps driver') : (mod.driverDesc || t('驱动未知', 'unknown driver')),
      /ATX3/i.test(mod.init || '') ? 'Init ATX3' : t('Init 未设 ATX3', 'Init not ATX3'),
      dcb ? (dcb.flowControlOff ? t('硬件流控关', 'hardware flow control off') : t('硬件流控开', 'hardware flow control on')) : t('DCB 未知', 'DCB unknown')].join(' · ');
    lines.push(t('调制解调器：', 'Modem: ') + (mod.friendlyName || 'D-Modem (com2com)') + ' → ' + mod.attachedTo + ' · ' + flags + (probs.length ? t(' · 待修正：', ' · needs fixing: ') + translate(probs.join('；')) : t(' · 校验通过', ' · verified')));
  } else lines.push(t('调制解调器：未发现绑定到 ', 'Modem: none bound to ') + (peer || '…') + t(' 的调制解调器设备（安装器会尝试自动绑定；失败会弹出图文教程）', ' (setup will try to bind it; on failure a tutorial appears)'));
  return lines;
}

// ---------------------------------------------------------------------------
// 提权执行：安装驱动、创建端口对、注册调制解调器
// ---------------------------------------------------------------------------

export interface Com2ComApplyResult {
  ok: boolean;
  message: string;
  warnings: string[];
  log: string[];
  driverInstalled: boolean;
  driverSigner: string;
  dtePort: string;
  peerPort: string;
  modemAttached: boolean;
  modemPartial: boolean;
  modemMessage: string;
  createdPair: boolean;
  /** 更新时检测到已正常运行的 com0com：沿用现有驱动/端口对/调制解调器，本次没有重装任何一项 */
  reusedExisting?: boolean;
  /** 系统调制解调器绑定 + 标准56000驱动 + ATX3 + 硬件流控关闭 全部复验通过 */
  modemVerified: boolean;
  /** 自动绑定/配置没有全部通过：安装完成后必须立即弹出图文教程 */
  tutorialRequired: boolean;
  tutorialReasons: string[];
}

function runExe(file: string, args: string[], timeoutMs: number, cwd?: string): { status: number | null; stdout: string; stderr: string; error: string } {
  try {
    const r = spawnSync(file, args, { cwd, encoding: 'utf8', windowsHide: true, timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 });
    return { status: r.status, stdout: String(r.stdout || ''), stderr: String(r.stderr || ''), error: r.error ? String(r.error.message || r.error) : '' };
  } catch (err) {
    return { status: null, stdout: '', stderr: '', error: err instanceof Error ? err.message : String(err) };
  }
}

function sha256File(p: string): string {
  try { return sha256Hex(readFileSync(p)); } catch { return ''; }
}

/** 把内嵌负载释放到 <安装目录>\com2com 并逐个校验 SHA-256。 */
export function stageCom2ComPayload(installDir: string): string {
  const dir = path.resolve(installDir);
  const staging = com2comStageDir(dir);
  mkdirSync(staging, { recursive: true });
  const files = com2comFilesForArch();
  for (const [name, meta] of Object.entries(files)) {
    const bytes = com2comAsset(name);
    if (bytes.length !== meta.bytes || sha256Hex(bytes) !== meta.sha256) throw new Error('内嵌 com2com 负载校验失败：' + name);
    const dest = path.join(staging, name);
    if (!existsSync(dest) || sha256File(dest) !== meta.sha256) writeFileSync(dest, bytes);
    if (sha256File(dest) !== meta.sha256) throw new Error('写入后的 com2com 文件校验失败：' + name);
  }
  return staging;
}

/**
 * 用 Windows 自带的“标准 56000 bps 调制解调器”驱动（C:\Windows\INF\mdmgen.inf：
 * %Gen556% = Gen556F, Moto1_Gen）在 D-Modem 的 com2com 对端虚拟串口上创建系统调制解调器。
 *
 * 旧做法用 MDMGEN（Standard Modem）这个泛型硬件 ID：它没有 .Services 段，
 * DIF_INSTALLDEVICE 返回 ERROR_NO_ASSOCIATED_SERVICE (0xE0000219)，Unimodem 没绑定。
 * 现在按 DevCon install 的流程：SetupDi 创建设备 -> 写 SPDRP_HARDWAREID（必须 = 1，
 * 0 是 DEVICEDESC！）-> DIF_REGISTERDEVICE -> SetupDiRegisterDeviceInfo ->
 * UpdateDriverForPlugAndPlayDevices(hwid, mdmgen.inf, INSTALLFLAG_FORCE)。
 * 之后写 AttachedTo / FriendlyName、Init 子键=ATX3<cr>、DCB 的 fOutxCtsFlow=0 /
 * fRtsControl=ENABLE(1)（关闭硬件流控），再重启设备并回读探测验证。
 */
const MODEM_SETUP_CS = String.raw`using System;
using System.Text;
using System.Runtime.InteropServices;
public static class DModemModemInstall
{
    [StructLayout(LayoutKind.Sequential)]
    public struct SP_DEVINFO_DATA { public uint cbSize; public Guid ClassGuid; public uint DevInst; public IntPtr Reserved; }
    [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool SetupDiGetINFClassW(string inf, out Guid g, StringBuilder cls, uint size, IntPtr req);
    [DllImport("setupapi.dll", SetLastError = true)] static extern IntPtr SetupDiCreateDeviceInfoList(ref Guid g, IntPtr parent);
    [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool SetupDiCreateDeviceInfoW(IntPtr set, string name, ref Guid g, string desc, IntPtr parent, uint flags, ref SP_DEVINFO_DATA data);
    [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool SetupDiSetDeviceRegistryPropertyW(IntPtr set, ref SP_DEVINFO_DATA data, uint prop, byte[] buf, uint size);
    [DllImport("setupapi.dll", SetLastError = true)] static extern bool SetupDiCallClassInstaller(uint fn, IntPtr set, ref SP_DEVINFO_DATA data);
    [DllImport("setupapi.dll", SetLastError = true)] static extern bool SetupDiDestroyDeviceInfoList(IntPtr set);
    [DllImport("setupapi.dll", SetLastError = true)] static extern bool SetupDiRegisterDeviceInfo(IntPtr set, ref SP_DEVINFO_DATA data, uint flags, IntPtr cmp, IntPtr ctx, IntPtr dup);
    [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool SetupDiGetDeviceInstanceIdW(IntPtr set, ref SP_DEVINFO_DATA data, StringBuilder id, uint size, out uint req);
    [DllImport("setupapi.dll", SetLastError = true)] static extern IntPtr SetupDiOpenDevRegKey(IntPtr set, ref SP_DEVINFO_DATA data, uint scope, uint hwProfile, uint keyType, uint samDesired);
    [DllImport("newdev.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool UpdateDriverForPlugAndPlayDevicesW(IntPtr hwndParent, string hardwareId, string fullInfPath, uint flags, out bool rebootRequired);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern int RegSetValueExW(IntPtr hkey, string name, int reserved, int type, byte[] data, int cbData);
    [DllImport("advapi32.dll", SetLastError = true)] static extern int RegCloseKey(IntPtr hkey);
    static string Esc(string s) { return (s == null ? "" : s).Replace("\\", "\\\\").Replace("\"", "\\\""); }
    static bool SetStr(IntPtr hkey, string name, string value)
    { byte[] b = Encoding.Unicode.GetBytes(value + "\0"); return RegSetValueExW(hkey, name, 0, 1, b, b.Length) == 0; }
    public static string Run(string hwid, string inf, string comPort)
    {
        Guid g; StringBuilder cls = new StringBuilder(256);
        string full = System.IO.Path.GetFullPath(inf);
        if (!SetupDiGetINFClassW(full, out g, cls, 256, IntPtr.Zero)) return "{\"error\":\"GetINFClass " + Marshal.GetLastWin32Error() + "\",\"stage\":\"getinfclass\"}";
        IntPtr set = SetupDiCreateDeviceInfoList(ref g, IntPtr.Zero);
        if (set == IntPtr.Zero || set == new IntPtr(-1)) return "{\"error\":\"CreateDeviceInfoList " + Marshal.GetLastWin32Error() + "\",\"stage\":\"list\"}";
        SP_DEVINFO_DATA data = new SP_DEVINFO_DATA();
        data.cbSize = (uint)Marshal.SizeOf(typeof(SP_DEVINFO_DATA));
        if (!SetupDiCreateDeviceInfoW(set, cls.ToString(), ref g, null, IntPtr.Zero, 1, ref data)) return "{\"error\":\"CreateDeviceInfo " + Marshal.GetLastWin32Error() + "\",\"stage\":\"create\"}";
        byte[] hb = Encoding.Unicode.GetBytes(hwid + "\0\0");
        if (!SetupDiSetDeviceRegistryPropertyW(set, ref data, 1, hb, (uint)hb.Length)) return "{\"error\":\"SetHardwareId " + Marshal.GetLastWin32Error() + "\",\"stage\":\"sethwid\"}";
        if (!SetupDiCallClassInstaller(0x19, set, ref data)) return "{\"error\":\"RegisterDevice " + Marshal.GetLastWin32Error() + "\",\"stage\":\"register\"}";
        bool rdi = SetupDiRegisterDeviceInfo(set, ref data, 0, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero); int rdierr = rdi ? 0 : Marshal.GetLastWin32Error();
        StringBuilder id = new StringBuilder(1024); uint req = 0;
        string inst = SetupDiGetDeviceInstanceIdW(set, ref data, id, 1024, out req) ? id.ToString() : "";
        IntPtr hkey = SetupDiOpenDevRegKey(set, ref data, 1, 0, 2, 0xF003F);
        if (hkey != IntPtr.Zero && hkey != new IntPtr(-1)) { SetStr(hkey, "AttachedTo", comPort); RegCloseKey(hkey); }
        bool reboot = false;
        bool ok = UpdateDriverForPlugAndPlayDevicesW(IntPtr.Zero, hwid, full, 1, out reboot);
        int err = ok ? 0 : Marshal.GetLastWin32Error();
        string rdiText = rdierr.ToString();
        return "{\"registered\":true,\"installOk\":" + (ok ? "true" : "false") + ",\"errorCode\":" + err + ",\"instanceId\":\"" + Esc(inst) + "\",\"reboot\":" + (reboot ? "true" : "false") + "}";
    }
}`;

function psSingle(s: string): string { return "'" + s.replace(/'/g, "''") + "'"; }

/** 对 $inst 的调制解调器驱动键做配置：FriendlyName / AttachedTo / Init=ATX3<cr> / 关闭硬件流控。 */
function modemConfigureBody(): string[] {
  return [
    "try {",
    "  if (-not $inst) { throw 'no instance id' }",
    "  $ek = 'HKLM:\\SYSTEM\\CurrentControlSet\\Enum\\' + $inst",
    "  $dk = ''",
    "  try { $dk = [string](Get-ItemProperty -LiteralPath $ek -Name Driver -ErrorAction Stop).Driver } catch {}",
    "  if (-not $dk) { try { $dk = [string](Get-PnpDeviceProperty -InstanceId $inst -KeyName 'DEVPKEY_Device_Driver' -ErrorAction Stop).Data } catch {} }",
    "  if (-not $dk) { throw 'driver key not found' }",
    "  $kk = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\' + $dk",
    "  Set-ItemProperty -LiteralPath $kk -Name FriendlyName -Value 'D-Modem (com2com)' -ErrorAction SilentlyContinue",
    "  Set-ItemProperty -LiteralPath $ek -Name FriendlyName -Value 'D-Modem (com2com)' -ErrorAction SilentlyContinue",
    "  Set-ItemProperty -LiteralPath $kk -Name AttachedTo -Value $port -ErrorAction SilentlyContinue",
    "  $ik = Join-Path $kk 'Init'",
    "  Remove-Item -LiteralPath $ik -Recurse -Force -ErrorAction SilentlyContinue",
    "  New-Item -Path $ik -Force | Out-Null",
    "  New-ItemProperty -LiteralPath $ik -Name '1' -Value 'ATX3<cr>' -PropertyType String | Out-Null",
    "  $it = Get-Item -LiteralPath $kk",
    "  $dcb = [byte[]]$it.GetValue('DCB')",
    "  if (-not $dcb -or $dcb.Length -lt 28) { throw 'DCB missing' }",
    "  $fv = [BitConverter]::ToUInt32($dcb, 8)",
    "  $fv = ($fv -band (-bnot 4) -band (-bnot 8) -band (-bnot 0x3000)) -bor 0x1000",
    "  [Array]::Copy([BitConverter]::GetBytes([uint32]$fv), 0, $dcb, 8, 4)",
    "  Set-ItemProperty -LiteralPath $kk -Name DCB -Value $dcb -Type Binary",
    "  $restartOk = $false",
    "  try { if ([Environment]::OSVersion.Version.Build -ge 9200) { & pnputil.exe /restart-device $inst | Out-Null; if ($LASTEXITCODE -eq 0) { $restartOk = $true } } } catch {}",
    "  if (-not $restartOk) { try { $pe = Get-WmiObject -Class Win32_PnPEntity | Where-Object { $_.PNPDeviceID -eq $inst } | Select-Object -First 1; if ($pe) { $pe.Disable() | Out-Null; $pe.Enable() | Out-Null } } catch {} }",
    "  $cfg = '{\"configured\":true}'",
    "} catch { $cfg = '{\"configured\":false,\"error\":\"' + ($_.Exception.Message -replace '\"','') + '\"}' }",
  ];
}

/** PowerShell：安装 Standard 56000 bps Modem（Moto1_Gen）并配置 ATX3 / 关闭硬件流控。返回一行 JSON。 */
export function modemSetupScript(comPort: string): string {
  return [
    "$ErrorActionPreference = 'Continue'",
    "Add-Type -TypeDefinition @'",
    MODEM_SETUP_CS,
    "'@",
    "$json = '{\"error\":\"not run\"}'",
    "try { $json = [DModemModemInstall]::Run('Moto1_Gen', (Join-Path $env:SystemRoot 'INF\\mdmgen.inf'), " + psSingle(comPort) + ") } catch { $json = '{\"error\":\"' + ($_.Exception.Message -replace '\"','') + '\"}' }",
    "try { $o = $json | ConvertFrom-Json; if ($o.registered -and $o.installOk -and $o.instanceId) {",
    "  $inst = [string]$o.instanceId",
    "  $port = " + psSingle(comPort),
    ...modemConfigureBody(),
    "  try { $c = $cfg | ConvertFrom-Json; $o | Add-Member -NotePropertyName configured -NotePropertyValue ([bool]$c.configured) -Force; if ($c.error) { $o | Add-Member -NotePropertyName configureError -NotePropertyValue ([string]$c.error) -Force }; $json = ($o | ConvertTo-Json -Compress) } catch { }",
    "} } catch { }",
    "Write-Output '---DMODEM-MODEM-RESULT---'",
    "Write-Output $json",
  ].join('\n');
}

/** PowerShell：配置一个已经存在的 D-Modem 调制解调器设备（不重新创建）。 */
export function modemConfigureScript(instanceId: string, comPort: string): string {
  return [
    "$ErrorActionPreference = 'Stop'",
    "$inst = " + psSingle(instanceId),
    "$port = " + psSingle(comPort),
    ...modemConfigureBody(),
    "Write-Output '---DMODEM-MODEM-RESULT---'",
    "Write-Output $cfg",
  ].join('\n');
}

export function parseModemSetupResult(raw: string): { registered: boolean; installOk: boolean; errorCode: number; instanceId: string; error?: string; configured?: boolean; configureError?: string } {
  const m = raw.indexOf('---DMODEM-MODEM-RESULT---');
  if (m < 0) return { registered: false, installOk: false, errorCode: -1, instanceId: '', error: '没有读到调制解调器注册结果' };
  const line = raw.slice(m + '---DMODEM-MODEM-RESULT---'.length).trim().split(/\r?\n/)[0] || '{}';
  try {
    const j = JSON.parse(line);
    return { registered: !!j.registered, installOk: !!j.installOk, errorCode: Number(j.errorCode) || 0, instanceId: String(j.instanceId || ''), error: j.error ? String(j.error) : undefined, configured: typeof j.configured === 'boolean' ? j.configured : undefined, configureError: j.configureError ? String(j.configureError) : undefined };
  } catch {
    return { registered: false, installOk: false, errorCode: -1, instanceId: '', error: '无法解析调制解调器注册结果：' + line.slice(0, 200) };
  }
}

/** 解析 modemConfigureScript 的返回（configured / error）。 */
export function parseModemConfigureResult(raw: string): { configured: boolean; error?: string } {
  const m = raw.indexOf('---DMODEM-MODEM-RESULT---');
  if (m < 0) return { configured: false, error: '没有读到调制解调器配置结果' };
  const line = raw.slice(m + '---DMODEM-MODEM-RESULT---'.length).trim().split(/\r?\n/)[0] || '{}';
  try { const j = JSON.parse(line); return { configured: j.configured === true, error: j.error ? String(j.error) : undefined }; }
  catch { return { configured: false, error: '无法解析调制解调器配置结果：' + line.slice(0, 200) }; }
}


function writeApplyResult(installDir: string, result: Com2ComApplyResult): void {
  try {
    const dir = path.resolve(installDir);
    const rt = path.join(dir, 'runtime');
    mkdirSync(rt, { recursive: true });
    writeFileSync(path.join(rt, 'com2com-apply.json'), JSON.stringify(result, null, 2), 'utf8');
  } catch { /* 调用方会读取失败原因 */ }
}

const asyncSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * 在已经提权的进程内执行：安装 Microsoft WHCP com2com 驱动 -> 创建/复用 COM# 端口对 ->
 * 注册 D-Modem 调制解调器 -> 把实际端口写回 config.env -> 验证。
 */
function regQueryDword(key: string, name: string): number | null {
  const r = runExe('reg.exe', ['query', key, '/v', name], 15000);
  if (r.status !== 0) return null;
  const m = /REG_DWORD\s+0x([0-9a-f]+)/i.exec(r.stdout || '');
  return m ? parseInt(m[1], 16) : null;
}
function regSetDword(key: string, name: string, value: number): void {
  runExe('reg.exe', ['add', key, '/v', name, '/t', 'REG_DWORD', '/d', String(value), '/f'], 15000);
}
function regDelValue(key: string, name: string): void {
  runExe('reg.exe', ['delete', key, '/v', name, '/f'], 15000);
}

export async function applyCom2ComCore(installDirArg: string, probe: typeof probeCom2Com = probeCom2Com): Promise<Com2ComApplyResult> {

  const dir = path.resolve(installDirArg);
  const log: string[] = [];
  const warnings: string[] = [];
  const result: Com2ComApplyResult = {
    ok: false, message: '', warnings, log, driverInstalled: false, driverSigner: '', dtePort: '', peerPort: '',
    modemAttached: false, modemPartial: false, modemMessage: '', createdPair: false, modemVerified: false, tutorialRequired: false, tutorialReasons: [],
  };
  const note = (line: string) => { log.push(line); try { appendInstallLogLite(dir, '[com2com] ' + line); } catch { /* ignore */ } };
  try {
    const cfg: DModemConfig = loadConfigLite(dir);
    if (cfg.dteMode !== 'com2com') { result.message = '当前 config.env 不是 com2com 模式，未执行 com2com 安装。'; return result; }
    const rel = parseWindowsRelease(os.release());
    const xp = rel.major === 5;              // Windows XP x86：没有 pnputil / DriverStore
    const modernPnp = rel.major > 6 || (rel.major === 6 && rel.build >= 9200); // Windows 8+ 的 /add-driver 语法
    const signerName = com2comExpectedSigner();
    note('开始 com2com 安装（com0com ' + COM2COM_VERSION + '，' + signerName + ' 签名驱动；' + (xp ? 'Windows XP 模式' : modernPnp ? 'Windows 8+ 模式' : 'Windows Vista/7 模式') + '）');
    const pnputil = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'pnputil.exe');
    let env = probe();
    // v2.1.0：更新安装时先看系统里是否已有“正常运行的 com0com”。有健康端口对就
    // 完全跳过 pnputil 驱动安装和 setupc 建对（也不重启服务），只沿用现有结果。
    const healthyPair = findHealthyCom2ComPair(env, cfg);
    const reusedExisting = !!healthyPair;
    let staging = '';
    if (reusedExisting) {
      result.reusedExisting = true;
      result.driverInstalled = true;
      result.driverSigner = env.whcpSigner;
      note('检测到已安装且正常运行的 com0com（' + (env.whcpSigner || signerName) + ' 签名驱动，服务正在运行，端口对状态正常）；跳过驱动安装和虚拟串口创建，沿用 ' + healthyPair!.dte + ' ⇄ ' + healthyPair!.peer);
    } else if (xp) {
      // Windows XP 没有 pnputil.exe，也没有 DriverStore：由 setupc.exe install 安装驱动（i386 签名包），
      // 随后按 com0com ReadMe 执行 setupc.exe update。安装瞬间用 SuppressNewHWUI 抑制“发现新硬件”向导。
      staging = stageCom2ComPayload(dir);
      note('Windows XP：没有 pnputil / DriverStore，使用 setupc.exe install + update 安装 ' + signerName + ' 签名的 i386 com0com 驱动');
    } else {
      staging = stageCom2ComPayload(dir);
      for (const inf of ['com0com.inf', 'cncport.inf', 'comport.inf']) {
        // Windows Vista / 7 的 pnputil 没有 /add-driver：用旧的 -i -a 语法。Windows 8+ 保持 v2.1.1 的语法。
        const pArgs = modernPnp ? ['/add-driver', path.join(staging, inf), '/install'] : ['-i', '-a', path.join(staging, inf)];
        const r = runExe(pnputil, pArgs, 120000);
        const firstLine = (r.stdout || r.stderr || r.error || '').split(/\r?\n/).filter(Boolean).slice(0, 2).join(' | ');
        note('pnputil ' + (modernPnp ? '/add-driver ' : '-i -a ') + inf + ' -> exit ' + r.status + ' ' + firstLine.slice(0, 300));
        if (r.status !== 0) note((r.stdout + '\n' + r.stderr).slice(0, 2000));
      }
      env = probe();
      result.driverInstalled = env.whcpInstalled;
      result.driverSigner = env.whcpSigner;
      if (!env.whcpInstalled) {
        result.message = '未能把 ' + signerName + ' 签名的 com2com 驱动加入驱动存储。请确认系统允许安装该签名驱动，或查看 logs\\install.log 中 pnputil 输出。';
        return result;
      }
      note('已确认 ' + signerName + ' 签名的 com0com ' + COM2COM_VERSION + ' 驱动已安装；服务状态：' + (env.driverState || '未知'));
    }
    let pair = healthyPair ?? pickCom2ComPair(env.ports);
    if (!pair) {
      if (!staging) staging = stageCom2ComPayload(dir);
      // Windows XP：安装驱动/创建端口对时临时抑制“发现新硬件”向导（com0com ReadMe 的 SuppressNewHWUI 办法），之后恢复原值。
      const supKey = 'HKLM\\Software\\Policies\\Microsoft\\Windows\\DeviceInstall\\Settings';
      let prevSuppress: number | null = null;
      if (xp) {
        prevSuppress = regQueryDword(supKey, 'SuppressNewHWUI');
        regSetDword(supKey, 'SuppressNewHWUI', 1);
        note('Windows XP：临时设置 SuppressNewHWUI=1（原值 ' + (prevSuppress === null ? '未设置' : String(prevSuppress)) + '）');
      }
      let r: ReturnType<typeof runExe>;
      try {
        r = runExe(path.join(staging, 'setupc.exe'), ['install', 'PortName=COM#', 'PortName=COM#'], 120000, staging);
        note('setupc install PortName=COM# PortName=COM# -> exit ' + r.status + ' ' + ((r.stdout || '') + (r.stderr || '')).replace(/\s+/g, ' ').slice(0, 500));
        if (xp) {
          const ru = runExe(path.join(staging, 'setupc.exe'), ['update'], 120000, staging);
          note('setupc update -> exit ' + ru.status + ' ' + ((ru.stdout || ru.stderr || ru.error || '')).replace(/\s+/g, ' ').slice(0, 300));
        }
        for (let i = 0; i < 40 && !pair; i++) { await asyncSleep(750); env = probe(); pair = pickCom2ComPair(env.ports); }
      } finally {
        if (xp) {
          if (prevSuppress === null) regDelValue(supKey, 'SuppressNewHWUI'); else regSetDword(supKey, 'SuppressNewHWUI', prevSuppress);
          note('Windows XP：已恢复 SuppressNewHWUI 原值');
        }
      }
      if (!pair) { result.message = 'com0com 驱动已安装，但创建虚拟串口对失败：setupc 退出码 ' + r.status + '。' + ((r.stderr || r.stdout || r.error || '').slice(0, 300)) + '。没有回退到普通 TCP 模式。'; return result; }
      result.createdPair = true;
      note('已创建 com2com 虚拟串口对：' + pair.dte + '（CNCA0，D-Modem 端点）⇄ ' + pair.peer + '（CNCB0，对端）');
      if (xp) {
        env = probe();
        result.driverInstalled = env.whcpInstalled;
        result.driverSigner = env.whcpSigner;
        if (!result.driverInstalled) { result.message = 'setupc install/update 之后仍未检测到 System32\\drivers\\com0com.sys。请查看 logs\\install.log 并按图文教程检查驱动。'; return result; }
      }
    } else if (reusedExisting) {
      note('沿用已存在且正常运行的 com2com 虚拟串口对：' + pair.dte + ' ⇄ ' + pair.peer);
    } else {
      note('复用已存在的 com2com 虚拟串口对：' + pair.dte + ' ⇄ ' + pair.peer);
    }
    result.dtePort = pair.dte; result.peerPort = pair.peer;
    if (xp) { env = probe(); result.driverInstalled = env.whcpInstalled; result.driverSigner = env.whcpSigner; }

    // 驱动、端口对、config.env 的端口和系统调制解调器绑定全部已经正常：直接返回，
    // 不重写配置、不重启调制解调器设备。更新安装只替换安装目录里的程序文件。
    if (reusedExisting && pair.dte === (cfg.dteAddress || '').trim().toUpperCase() &&
        pair.peer === (cfg.com2comPeerPort || '').trim().toUpperCase() &&
        com2comReadinessProblems(env, pair.dte, pair.peer).length === 0 &&
        modemReadinessProblems(env, pair.peer).length === 0) {
      result.modemAttached = true;
      result.modemVerified = true;
      result.driverInstalled = true;
      result.driverSigner = env.whcpSigner;
      result.modemMessage = '系统调制解调器：D-Modem (com2com) → ' + pair.peer + ' · 已有绑定并通过校验（本次未改动）';
      result.ok = true;
      result.message = '检测到已安装且正常运行的 com0com，本次更新未重复安装：' + pair.dte + ' ⇄ ' + pair.peer + '（驱动服务运行中，端口状态正常，系统调制解调器绑定校验通过）。';
      note(result.message);
      return result;
    }

    const newCfg: DModemConfig = { ...cfg, dteAddress: pair.dte, com2comPeerPort: pair.peer };
    if (newCfg.dteAddress !== cfg.dteAddress || newCfg.com2comPeerPort !== cfg.com2comPeerPort) {
      saveConfigLite(dir, newCfg);
      note('已把实际端口写回 config.env：DTE_MODE=com2com DTE_ADDRESS=' + pair.dte + ' COM2COM_PEER_PORT=' + pair.peer);
    } else {
      note('config.env 已是实际端口：' + pair.dte + ' ⇄ ' + pair.peer);
    }

    env = probe();
    const portReadiness = com2comReadinessProblems(env, pair.dte, pair.peer);
    if (portReadiness.length) {
      result.message = 'com2com 安装后复验未通过：' + portReadiness.join('；') + '。没有回退到普通 TCP 模式；请按提示处理后重试安装。';
      return result;
    }

    // ---- 系统调制解调器：Windows 自带的“标准 56000 bps 调制解调器”驱动 ----
    // 我们的 = 同名（FriendlyName = D-Modem (com2com)）或者绑在对端口的。旧的 MDMGEN 残
    // 留（泛型 Standard Modem，没有 Unimodem 服务）要先移除，避免同名重复创建。
    const isOurs = (m: Com2ComProbe['modemAttach'][number]) => m.friendlyName === 'D-Modem (com2com)' || m.attachedTo.toUpperCase() === pair!.peer;
    const bad = env.modemAttach.filter((m) => isOurs(m) && !isStandard56000Modem(m));
    for (const b of bad) {
      if (!b.instanceId) { note('旧调制解调器 ' + b.key + ' 没有实例 ID，无法自动移除'); continue; }
      if (!modernPnp) { note('Windows XP / Vista / 7 的 pnputil 没有 /remove-device：跳过自动移除旧调制解调器 ' + b.instanceId + '（可按图文教程手动处理）'); continue; }
      const rr = runExe(pnputil, ['/remove-device', b.instanceId], 60000);
      note('移除旧的/不完整的调制解调器 ' + b.instanceId + ' -> exit ' + rr.status + ' ' + ((rr.stdout || rr.stderr || rr.error || '').replace(/\s+/g, ' ').slice(0, 300)));
    }
    if (bad.length) { await asyncSleep(1200); env = probe(); }

    let existing = findAttachedModem(env, pair.peer) || findOurModem(env);
    if (existing && !isStandard56000Modem(existing)) {
      // 移除失败时不能另建一个同名设备：把原因留给复验 → 图文教程。
      note('旧的调制解调器仍在（不是标准 56000 bps 驱动），不会重复创建。');
    } else if (existing) {
      note('已有同名/同位调制解调器：' + (existing.friendlyName || '') + ' → ' + existing.attachedTo + '，复用并重新配置（不重复创建）');
      let raw = '';
      try { raw = probeRunner ? probeRunner(modemConfigureScript(existing.instanceId, pair.peer), 120000).stdout : ''; } catch { raw = ''; }
      const cr = parseModemConfigureResult(raw);
      note('调制解调器配置（复用）：' + JSON.stringify(cr).slice(0, 400));
    } else {
      let raw = '';
      // Windows XP / Vista / 7：PowerShell 2.0 没有 ConvertFrom-Json / ConvertTo-Json，使用等价的 legacy 脚本。
      const setupScript = modernPnp ? modemSetupScript(pair.peer) : modemSetupScriptLegacy(pair.peer);
      try { raw = probeRunner ? probeRunner(setupScript, 240000).stdout : ''; } catch { raw = ''; }
      const mr = parseModemSetupResult(raw);
      note('调制解调器安装：' + JSON.stringify(mr).slice(0, 500));
      if (!mr.registered) result.modemMessage = '调制解调器设备注册失败：' + (mr.error || '未知错误');
      else if (!mr.installOk) result.modemMessage = '调制解调器驱动安装返回 0x' + (mr.errorCode >>> 0).toString(16) + '（' + (mr.error || 'UpdateDriverForPlugAndPlayDevices 失败') + '）';
      else if (mr.configured === false) result.modemMessage = '调制解调器已创建，但配置 ATX3 / 关闭硬件流控失败：' + (mr.configureError || '未知错误');
    }
    await asyncSleep(1200);
    env = probe();
    result.modemAttached = !!findAttachedModem(env, pair.peer);
    const modProblems = modemReadinessProblems(env, pair.peer);
    result.modemVerified = result.modemAttached && modProblems.length === 0;
    result.tutorialRequired = !result.modemVerified;
    result.tutorialReasons = modProblems;
    result.modemPartial = result.modemAttached && !result.modemVerified;
    if (result.modemVerified) {
      result.modemMessage = '系统调制解调器：D-Modem (com2com) → ' + pair.peer + ' · 标准 56000 bps 调制解调器 · Init ATX3 · 硬件流控关闭（复验通过）';
      note(result.modemMessage);
    } else {
      const why = modProblems.join('；') || result.modemMessage || '设备没有出现';
      result.modemMessage = '系统调制解调器自动绑定未完成：' + why + '。D-Modem 的 com2com 串口仍可使用；安装完成后会立即弹出图文教程，指导手动添加“标准 56000 bps 调制解调器”并配置 ATX3 / 关闭硬件流控。';
      warnings.push(result.modemMessage);
      note('[教程] ' + why);
    }

    // 成功判据：WHCP 驱动 + 虚拟串口对（+ 系统调制解调器最好也验证通过）。
    // 调制解调器绑定/配置失败不再让安装失败：安装完成页会立即弹出图文教程。
    result.ok = true;
    result.message = 'com2com 就绪：' + pair.dte + ' ⇄ ' + pair.peer + '，D-Modem 使用 ' + pair.dte + '。' + (result.modemVerified ? '系统调制解调器已自动绑定并校验（标准 56000 bps · ATX3 · 硬件流控关闭）。' : '系统调制解调器自动绑定未完成，请按图文教程手动设置。');
    note(result.message);
    return result;
  } catch (err) {
    result.ok = false;
    result.message = 'com2com 安装出现异常：' + (err instanceof Error ? err.message : String(err));
    try { note(result.message); } catch { /* ignore */ }
    return result;
  } finally {
    writeApplyResult(dir, result);
  }
}

// 这些函数在运行时从 core 注入，避免模块初始化时循环依赖。
let appendInstallLogLite: (dir: string, message: string) => void = () => { /* set by core */ };
let loadConfigLite: (dir: string) => DModemConfig = () => { throw new Error('com2com 模块未初始化 loadConfig'); };
let saveConfigLite: (dir: string, cfg: DModemConfig) => void = () => { throw new Error('com2com 模块未初始化 saveConfig'); };

export function initCom2ComCore(deps: {
  appendInstallLog: (dir: string, message: string) => void;
  loadConfig: (dir: string) => DModemConfig;
  saveConfig: (dir: string, cfg: DModemConfig) => void;
  runPowerShell: (script: string, timeoutMs?: number) => { ok: boolean; stdout: string; stderr: string; error?: string };
}): void {
  appendInstallLogLite = deps.appendInstallLog;
  loadConfigLite = deps.loadConfig;
  saveConfigLite = deps.saveConfig;
  probeRunner = deps.runPowerShell;
}

/** 用 PowerShell Start-Process -Verb RunAs 启动当前 exe 的 --com2com-apply 模式，等待完成并读回结果。 */
export function elevateCom2ComApply(installDir: string, appExePath: string = appExecutablePath()): Com2ComApplyResult {
  const dir = path.resolve(installDir);
  const runtimeDir = path.join(dir, 'runtime');
  // 每次提权尝试使用独立结果文件。旧实现固定读写 runtime\com2com-apply.json：
  // 如果上一轮成功留下的文件被安全软件占用而删不掉，这一次 UAC 被取消也会被误判为成功。
  const resultPath = path.join(runtimeDir, 'com2com-apply-' + process.pid + '-' + randomBytes(4).toString('hex') + '.json');
  try { mkdirSync(runtimeDir, { recursive: true }); } catch { /* ignore */ }
  try {
    let r: { ok: boolean; stdout: string; stderr: string; error?: string };
    if (parseWindowsRelease(os.release()).major === 5) {
      // Windows XP 没有 UAC：管理员账户下直接以当前令牌运行 --com2com-apply。
      // 受限（非管理员）账户会得到访问被拒，提示用户用管理员账户运行。
      const sx = spawnSync(appExePath, ['--com2com-apply', dir, resultPath], { encoding: 'utf8', windowsHide: true, timeout: 300000, maxBuffer: 4 * 1024 * 1024 });
      r = { ok: sx.status === 0 && !sx.error, stdout: String(sx.stdout || ''), stderr: String(sx.stderr || ''), error: sx.error ? String(sx.error.message || sx.error) : undefined };
    } else {
      const q = (s: string) => "'" + s.replace(/'/g, "''") + "'";
      const script = [
        "$ErrorActionPreference = 'Stop'",
        "$ProgressPreference = 'SilentlyContinue'",
        'try {',
        '  $argLine = ' + q('--com2com-apply "' + dir + '" "' + resultPath + '"'),
        '  $p = Start-Process -FilePath ' + q(appExePath) + ' -ArgumentList $argLine -Verb RunAs -PassThru -WindowStyle Hidden',
        '  if ($null -eq $p) { Write-Output "ELEVATE_FAILED"; exit 1 }',
        '  $p.WaitForExit() | Out-Null',
        '  Write-Output ("ELEVATED_EXIT=" + $p.ExitCode)',
        '  exit 0',
        '} catch { Write-Output ("ELEVATE_ERROR=" + $_.Exception.Message); exit 1 }',
      ].join('\n');
      r = probeRunner ? probeRunner(script, 300000) : { ok: false, stdout: '', stderr: '', error: 'PowerShell 执行器未初始化' };
    }
    let parsed: Com2ComApplyResult | null = null;
    try {
      if (existsSync(resultPath)) parsed = JSON.parse(readFileSync(resultPath, 'utf8')) as Com2ComApplyResult;
    } catch { parsed = null; }
    if (parsed && typeof parsed.ok === 'boolean') {
      if (!parsed.log) parsed.log = [];
      if (!parsed.warnings) parsed.warnings = [];
      if (typeof parsed.modemVerified !== 'boolean') parsed.modemVerified = false;
      if (typeof parsed.tutorialRequired !== 'boolean') parsed.tutorialRequired = !parsed.modemVerified;
      if (!Array.isArray(parsed.tutorialReasons)) parsed.tutorialReasons = [];
      return parsed;
    }
    const rawOut = ((r.stdout || '') + '\n' + (r.stderr || '')).trim();
    let hint = '';
    if (/ELEVATE_ERROR|canceled|取消|拒绝|Access is denied|拒绝访问/i.test(rawOut)) hint = ' 用户取消了 UAC 提权，或当前账户无法提权。请重试并在 UAC 对话框选择“是”，或改用“本机 TCP”模式。';
    return {
      ok: false, message: '无法取得 com2com 提权安装结果。' + hint + (rawOut ? '（' + rawOut.slice(0, 300) + '）' : ''),
      warnings: [], log: [], driverInstalled: false, driverSigner: '', dtePort: '', peerPort: '',
      modemAttached: false, modemPartial: false, modemMessage: '', createdPair: false, modemVerified: false, tutorialRequired: false, tutorialReasons: [],
    };
  } finally {
    try { rmSync(resultPath, { force: true }); } catch { /* ignore */ }
  }
}

/** 完成页 / 日志用摘要（不含敏感信息）。 */
export function formatCom2ComResult(r: Com2ComApplyResult): string[] {
  const lines: string[] = [];
  lines.push('com2com 驱动：' + (r.driverInstalled ? '已安装（com0com ' + COM2COM_VERSION + '，' + signerShortLabel(r.driverSigner) + ' 签名）' : '安装失败'));
  if (r.reusedExisting) lines.push('已检测到正常运行的 com0com，本次更新未重复安装驱动和虚拟串口。');
  if (r.dtePort && r.peerPort) lines.push('虚拟串口对：' + r.dtePort + '（D-Modem 端点）⇄ ' + r.peerPort + '（调制解调器侧）');
  lines.push('系统调制解调器：' + (r.modemVerified ? '已绑定并校验（标准 56000 bps · Init ATX3 · 硬件流控关闭）→ ' + r.peerPort : (r.modemAttached ? '已绑定到 ' + r.peerPort + '，但复验未通过（将弹出图文教程）' : '未完成自动绑定（将弹出图文教程）')));
  if (r.tutorialRequired) lines.push('需要手动设置：安装完成后立即弹出的“D-Modem 系统调制解调器设置教程”窗口。' + (r.tutorialReasons && r.tutorialReasons.length ? ' 原因：' + r.tutorialReasons.join('；') : ''));
  for (const w of r.warnings) lines.push('警告：' + w);
  return lines;
}

/** PowerShell 2.0 兼容的“创建并配置标准 56000 bps 调制解调器”脚本模板（Windows XP / Vista / 7）。
 *  输出与 modemSetupScript 相同的 ---DMODEM-MODEM-RESULT--- JSON 行，但不用 ConvertFrom-Json / ConvertTo-Json。 */
const LEGACY_MODEM_SETUP_TEMPLATE = "$ErrorActionPreference = 'Continue'\nAdd-Type -TypeDefinition @'\n__DMODEM_CS__\n'@\n$json = '{\"error\":\"not run\"}'\ntry { $json = [DModemModemInstall]::Run('Moto1_Gen', (Join-Path $env:SystemRoot 'INF\\mdmgen.inf'), __DMODEM_PORT__) } catch { $json = '{\"error\":\"' + ($_.Exception.Message -replace '\"','') + '\"}' }\n$registered = $json.Contains('\"registered\":true')\n$installOk = $json.Contains('\"installOk\":true')\n$errorCode = 0\n$mm = [regex]::Match($json, '\"errorCode\":(-?[0-9]+)')\nif ($mm.Success) { $errorCode = [int]$mm.Groups[1].Value }\n$inst = ''\n$mi = [regex]::Match($json, '\"instanceId\":\"([^\"]*)\"')\nif ($mi.Success) { $inst = $mi.Groups[1].Value.Replace('\\\\','\\') }\n$configured = $false\n$configureError = ''\nif ($registered -and $installOk -and $inst) {\n  $port = __DMODEM_PORT__\n__DMODEM_CONFIGURE__\n  if ($cfg -match '\"configured\":true') { $configured = $true }\n  $mc = [regex]::Match($cfg, '\"error\":\"([^\"]*)\"')\n  if ($mc.Success) { $configureError = $mc.Groups[1].Value }\n}\n$regTxt = 'false'; if ($registered) { $regTxt = 'true' }\n$okTxt = 'false'; if ($installOk) { $okTxt = 'true' }\n$confTxt = 'false'; if ($configured) { $confTxt = 'true' }\n$instOut = $inst.Replace('\\', '\\\\')\n$msgOut = ($configureError -replace '\"','')\n$out = '{\"registered\":' + $regTxt + ',\"installOk\":' + $okTxt + ',\"errorCode\":' + $errorCode + ',\"instanceId\":\"' + $instOut + '\",\"configured\":' + $confTxt + ',\"configureError\":\"' + $msgOut + '\"}'\nWrite-Output '---DMODEM-MODEM-RESULT---'\nWrite-Output $out";

export function modemSetupScriptLegacy(comPort: string): string {
  return LEGACY_MODEM_SETUP_TEMPLATE.split('__DMODEM_PORT__').join(psSingle(comPort)).split('__DMODEM_CS__').join(MODEM_SETUP_CS).split('__DMODEM_CONFIGURE__').join(modemConfigureBody().join('\n'));
}
