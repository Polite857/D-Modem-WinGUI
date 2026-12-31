import {
  appendFileSync, closeSync, copyFileSync, existsSync, fsyncSync, linkSync, mkdirSync, openSync, readFileSync,
  readSync, renameSync, rmSync, statSync, writeFileSync, writeSync,
} from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline';
import * as dgram from 'node:dgram';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import * as sea from 'node:sea';
import {
  APP_EXE_BASENAME, CONFIG_BASENAME, ConfigError, MODEMD_BASENAME, blockingIssues, buildModemArgs, buildModemEnv,
  configHash, com2comPairMissing, issueText, monitorPortFor, parseConfig, publicSummary, redactLog, serializeConfig, validateConfig,
} from './config';
import type { DetectionItem, DModemConfig, LiveStatus, RuntimeState, StartResult, ValidationIssue } from './types';
import {
  probeCom2Com, pickCom2ComPair, findAttachedModem, elevateCom2ComApply, initCom2ComCore, com2comExpectedSigner,
  type Com2ComApplyResult,
} from './com2com';
import { probeNet, planNetwork } from './netpath';
import { APP_VERSION, APP_VERSION_LABEL } from './version';
import { UPDATE_INFO_URL } from './update';
import { t } from './i18n';
import { appExecutablePath, appSelfLaunchArgs } from './runtime';
import { parseWindowsRelease, windowsReleaseSupported, windowsReleaseName, windowsXpServicePackSupported } from './winver';
export { windowsReleaseSupported, windowsReleaseName, windowsNeedsLegacyProbes, windowsXpServicePackSupported } from './winver';

export { APP_VERSION, APP_VERSION_LABEL };
export const EXPECTED_DMODEM_SHA256_X64 = 'f44b70e519fc1485a36a52340652f59e1bdcb97cc1e0a12000f415eeb2c60019';
export const EXPECTED_DMODEM_SHA256_X86 = '81c1038bec32d769265ab1c69912743f80d089ba20a660c1927400a55f460bb2';
/** 兼容旧引用：x64 主负载的哈希（v2.1.1 常量名）。新代码用 expectedDmodemdSha256()。 */
export const EXPECTED_DMODEM_SHA256 = EXPECTED_DMODEM_SHA256_X64;
export function expectedDmodemdSha256(arch: string = process.arch): string {
  return arch === 'ia32' ? EXPECTED_DMODEM_SHA256_X86 : EXPECTED_DMODEM_SHA256_X64;
}

export const APP_TITLE = 'D-Modem-WinGUI';
export const PANEL_TITLE = 'D-Modem 控制面板';
const MAX_LOG_BYTES = 2 * 1024 * 1024;
const STATE_MAX_AGE_MS = 60_000;

export class UserFacingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UserFacingError';
  }
}

export interface AppPaths {
  installDir: string;
  appExe: string;
  dmodemd: string;
  config: string;
  logsDir: string;
  log: string;
  installLog: string;
  runtimeDir: string;
  state: string;
  liveStatus: string;
  stopRequest: string;
  readme: string;
  readmeEn: string;
}

export function getPaths(installDir: string): AppPaths {
  const dir = path.resolve(installDir);
  const logsDir = path.join(dir, 'logs');
  const runtimeDir = path.join(dir, 'runtime');
  return {
    installDir: dir,
    appExe: path.join(dir, APP_EXE_BASENAME),
    dmodemd: path.join(dir, MODEMD_BASENAME),
    config: path.join(dir, CONFIG_BASENAME),
    logsDir,
    log: path.join(logsDir, 'dmodemd.log'),
    installLog: path.join(logsDir, 'install.log'),
    runtimeDir,
    state: path.join(runtimeDir, 'state.json'),
    liveStatus: path.join(runtimeDir, 'live-status.json'),
    stopRequest: path.join(runtimeDir, 'stop.req'),
    readme: path.join(dir, '使用说明.txt'),
    readmeEn: path.join(dir, '使用说明-English.txt'),
  };
}

export function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export function localAppDataDir(): string {
  return process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
}

export function defaultInstallDir(): string {
  return path.join(localAppDataDir(), 'Programs', 'D-Modem');
}

/** 每个安装目录有独立实例名，避免多个 D-Modem 同时运行时争用线路学习数据文件。 */
export function makeInstanceName(installDir: string): string {
  return 'dmodemts' + sha256Hex(path.resolve(installDir).toLowerCase()).slice(0, 8);
}

export function isSeaApp(): boolean {
  try {
    return sea.isSea();
  } catch {
    return false;
  }
}

/** 开发时从项目 payload 读取；SEA 成品从内嵌资产读取，两个入口内容一致。 */
export function embeddedDmodemd(): Buffer {
  const asset = process.arch === 'ia32' ? 'dmodemd-x86.exe' : 'dmodemd.exe';
  if (isSeaApp()) return Buffer.from(sea.getRawAsset(asset));
  return readFileSync(path.resolve(__dirname, '..', 'payload', asset));
}

export function embeddedKoffiNode(): Buffer {
  if (isSeaApp()) return Buffer.from(sea.getRawAsset('koffi.node'));
  if (process.arch === 'ia32') return readFileSync(path.resolve(__dirname, '..', 'vendor', 'koffi-xp', 'koffi.node'));
  const p = path.resolve(__dirname, '..', 'node_modules', '@koromix', 'koffi-win32-x64', 'win32_x64', 'koffi.node');
  return readFileSync(p);
}

/** 启动时把内嵌的 FFI 驱动释放到用户缓存（SEA 的 process.dlopen 只能加载真实文件）。 */
export function extractKoffiForCurrentProcess(): string {
  if (!isSeaApp()) {
    // 开发 / NoNode 托管布局：x64 用 npm 的 @koromix/koffi-win32-x64；x86 用重编的 XP 兼容件。
    if (process.arch === 'ia32') return path.resolve(__dirname, '..', 'vendor', 'koffi-xp', 'koffi.node');
    return path.resolve(__dirname, '..', 'node_modules', '@koromix', 'koffi-win32-x64', 'win32_x64', 'koffi.node');
  }
  const bytes = embeddedKoffiNode();
  const hash = sha256Hex(bytes).slice(0, 12);
  const dir = path.join(localAppDataDir(), 'D-Modem', 'runtime');
  mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, 'koffi-' + hash + '.node');
  try {
    if (existsSync(dest) && statSync(dest).size === bytes.length) {
      // 只比大小会被“同长度损坏/被替换”骗过：再核对内容哈希。
      if (sha256Hex(readFileSync(dest)).slice(0, 12) === hash) return dest;
    }
  } catch { /* 重新释放 */ }
  const tmp = dest + '.' + process.pid + '.' + randomBytes(3).toString('hex') + '.tmp';
  try {
    writeFileSync(tmp, bytes);
    renameSync(tmp, dest);
  } catch {
    // 两个控制面板同时首次启动时，另一个进程可能已经完成写入。
    try { rmSync(tmp, { force: true }); } catch { /* ignore */ }
    if (!existsSync(dest) || statSync(dest).size !== bytes.length) throw new Error('无法释放 FFI 运行组件。');
  }
  return dest;
}

interface KillOnCloseJob {
  assign(pid: number): boolean;
  close(): void;
}

interface JobApi {
  CreateJobObjectW: any;
  SetInformationJobObject: any;
  AssignProcessToJobObject: any;
  OpenProcess: any;
  CloseHandle: any;
  size: number;
}

let jobApiState: JobApi | null | undefined;

function getJobApi(): JobApi | null {
  if (jobApiState !== undefined) return jobApiState;
  // v2.2.0：Windows XP 上不启用 Job Object（已有回退，不阻止启动）。
  if (parseWindowsRelease(os.release()).major === 5) { jobApiState = null; return null; }
  try {
    const nativeModule: { exports: any } = { exports: {} };
    process.dlopen(nativeModule as any, extractKoffiForCurrentProcess());
    const k: any = nativeModule.exports;
    k.struct('DModemJobIoCounters', {
      ReadOperationCount: 'uint64_t', WriteOperationCount: 'uint64_t', OtherOperationCount: 'uint64_t',
      ReadTransferCount: 'uint64_t', WriteTransferCount: 'uint64_t', OtherTransferCount: 'uint64_t',
    });
    k.struct('DModemJobBasicLimitInformation', {
      PerProcessUserTimeLimit: 'int64_t', PerJobUserTimeLimit: 'int64_t', LimitFlags: 'uint32_t',
      MinimumWorkingSetSize: 'uintptr_t', MaximumWorkingSetSize: 'uintptr_t', ActiveProcessLimit: 'uint32_t',
      Affinity: 'uintptr_t', PriorityClass: 'uint32_t', SchedulingClass: 'uint32_t',
    });
    k.struct('DModemJobExtendedLimitInformation', {
      BasicLimitInformation: 'DModemJobBasicLimitInformation', IoInfo: 'DModemJobIoCounters',
      ProcessMemoryLimit: 'uintptr_t', JobMemoryLimit: 'uintptr_t',
      PeakProcessMemoryUsed: 'uintptr_t', PeakJobMemoryUsed: 'uintptr_t',
    });
    const kernel32 = k.load('kernel32.dll');
    jobApiState = {
      CreateJobObjectW: kernel32.func('uintptr_t __stdcall CreateJobObjectW(void *a, const wchar_t *n)'),
      SetInformationJobObject: kernel32.func('int __stdcall SetInformationJobObject(uintptr_t h, int cls, DModemJobExtendedLimitInformation *info, uint32_t len)'),
      AssignProcessToJobObject: kernel32.func('int __stdcall AssignProcessToJobObject(uintptr_t h, uintptr_t p)'),
      OpenProcess: kernel32.func('uintptr_t __stdcall OpenProcess(uint32_t access, int inherit, uint32_t pid)'),
      CloseHandle: kernel32.func('int __stdcall CloseHandle(uintptr_t h)'),
      size: Number(k.sizeof('DModemJobExtendedLimitInformation')),
    };
  } catch { jobApiState = null; }
  return jobApiState;
}

/**
 * 把 dmodemd 放进 KILL_ON_JOB_CLOSE 的 Job Object：监督进程即使被强杀或崩溃，
 * 内核也会关闭 Job 句柄并结束 dmodemd，避免留下占着端口的孤儿进程。
 * 任何一步失败都返回 null（不阻止启动，退回普通子进程行为）。
 */
export function createKillOnCloseJob(): KillOnCloseJob | null {
  try {
    const api = getJobApi();
    if (!api) return null;
    const job = api.CreateJobObjectW(null, null);
    if (!job) return null;
    const info = {
      BasicLimitInformation: {
        PerProcessUserTimeLimit: 0, PerJobUserTimeLimit: 0, LimitFlags: 0x2000,
        MinimumWorkingSetSize: 0, MaximumWorkingSetSize: 0, ActiveProcessLimit: 0,
        Affinity: 0, PriorityClass: 0, SchedulingClass: 0,
      },
      IoInfo: {
        ReadOperationCount: 0, WriteOperationCount: 0, OtherOperationCount: 0,
        ReadTransferCount: 0, WriteTransferCount: 0, OtherTransferCount: 0,
      },
      ProcessMemoryLimit: 0, JobMemoryLimit: 0, PeakProcessMemoryUsed: 0, PeakJobMemoryUsed: 0,
    };
    if (!api.SetInformationJobObject(job, 9, info, api.size)) {
      try { api.CloseHandle(job); } catch { /* ignore */ }
      return null;
    }
    let closed = false;
    return {
      assign(pid: number): boolean {
        if (closed || !pid) return false;
        const h = api.OpenProcess(0x0101, 0, pid);
        if (!h) return false;
        try { return !!api.AssignProcessToJobObject(job, h); } finally { try { api.CloseHandle(h); } catch { /* ignore */ } }
      },
      close(): void { if (closed) return; closed = true; try { api.CloseHandle(job); } catch { /* ignore */ } },
    };
  } catch { return null; }
}

export function atomicWriteText(filePath: string, text: string, mode = 0o600): void {
  mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = filePath + '.' + process.pid + '.' + randomBytes(4).toString('hex') + '.tmp';
  let fd: number | null = null;
  try {
    fd = openSync(tmp, 'w', mode);
    writeSync(fd, text, 0, 'utf8');
    fsyncSync(fd);
    closeSync(fd);
    fd = null;
    renameSync(tmp, filePath);
  } catch (err) {
    if (fd !== null) { try { closeSync(fd); } catch { /* ignore */ } }
    try { rmSync(tmp, { force: true }); } catch { /* ignore */ }
    throw err;
  }
}

export function saveConfig(installDir: string, cfg: DModemConfig): void {
  const issues = blockingIssues(validateConfig(cfg));
  if (issues.length) throw new UserFacingError(issueText(issues));
  const target = getPaths(installDir).config;
  try {
    atomicWriteText(target, serializeConfig(cfg));
  } catch (err) {
    throw new UserFacingError('配置文件保存失败：' + errorMessage(err) + '。请检查安装目录的写入权限。');
  }
  try {
    const readBack = loadConfig(installDir);
    if (configHash(readBack) !== configHash(cfg)) throw new Error('读回内容不一致');
  } catch (err) {
    throw new UserFacingError('配置文件保存后校验失败：' + errorMessage(err) + '。请检查磁盘空间或安全软件拦截。');
  }
}

export function loadConfig(installDir: string): DModemConfig {
  const file = getPaths(installDir).config;
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (err) {
    throw new ConfigError('无法读取配置文件 ' + file + '：' + errorMessage(err));
  }
  return parseConfig(text);
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

export function friendlyFsError(err: unknown): string {
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  if (code === 'EACCES' || code === 'EPERM') return '没有写入权限（可能被系统保护或安全软件拦截）';
  if (code === 'EBUSY') return '文件正在被使用（D-Modem 或控制面板可能仍在运行）';
  if (code === 'ENOSPC') return '磁盘空间不足';
  if (code === 'ENOENT') return '文件或目录不存在';
  return errorMessage(err);
}

export function readRuntimeState(installDir: string): RuntimeState | null {
  const file = getPaths(installDir).state;
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    if (!raw || raw.schema !== 1 || typeof raw.status !== 'string') return null;
    return raw as RuntimeState;
  } catch {
    return null;
  }
}

/** 读取 dmodemd 通过 DMODEM_STATUS_FILE 写出的实时连接统计。没有/损坏时返回 null。 */
export function readLiveStatusFile(file: string): LiveStatus | null {
  try {
    const j: any = JSON.parse(readFileSync(file, 'utf8'));
    if (!j || typeof j.ts !== 'number' || typeof j.link !== 'string') return null;
    return {
      schema: Number(j.schema) || 1, ts: Number(j.ts) || 0, link: String(j.link || 'idle'),
      offhook: j.offhook === true, txRate: Number(j.txRate) || 0, rxRate: Number(j.rxRate) || 0,
      modulation: String(j.modulation || ''), protocol: String(j.protocol || ''),
      compression: String(j.compression || ''), fax: j.fax === true,
    };
  } catch { return null; }
}

export function writeRuntimeState(installDir: string, state: RuntimeState): void {
  atomicWriteText(getPaths(installDir).state, JSON.stringify(state, null, 2) + '\n', 0o600);
}

export function processAlive(pid: number | null | undefined): boolean {
  if (!pid || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export function isStateActive(state: RuntimeState | null): boolean {
  if (!state) return false;
  if (!['starting', 'running', 'stopping'].includes(state.status)) return false;
  if (!processAlive(state.workerPid)) return false;
  const age = Date.now() - Date.parse(state.updatedAt);
  return Number.isFinite(age) ? age < STATE_MAX_AGE_MS : false;
}

export function listDmodemPids(): number[] {
  try {
    const r = spawnSync('tasklist.exe', ['/FI', 'IMAGENAME eq dmodemd.exe', '/FO', 'CSV', '/NH'], {
      encoding: 'utf8', windowsHide: true, timeout: 8000,
    });
    const out = String(r.stdout || '');
    const pids: number[] = [];
    for (const line of out.split(/\r?\n/)) {
      const m = /^"dmodemd\.exe","(\d+)"/i.exec(line.trim());
      if (m) pids.push(Number(m[1]));
    }
    return pids;
  } catch {
    return [];
  }
}

export function isDmodemPid(pid: number | null | undefined): boolean {
  if (!pid) return false;
  return listDmodemPids().includes(pid);
}

function psLiteral(value: string): string {
  return "'" + value.replace(/'/g, "''") + "'";
}

export function runPowerShell(script: string, timeoutMs = 20000): { ok: boolean; stdout: string; stderr: string; error?: string } {
  const full = '[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)\n' + script + '\n';
  try {
    // 从 PowerShell 7 / 其他宿主继承来的 PSModulePath 会让 Windows PowerShell 5.1 无法自动加载
    // Microsoft.PowerShell.Security（Get-AuthenticodeSignature 等），显式使用 WinPS 的模块路径。
    const sysRoot = process.env.SystemRoot || 'C:\\Windows';
    const winPsModulePath = path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'Modules') + ';' + path.join(process.env.ProgramFiles || 'C:\\Program Files', 'WindowsPowerShell', 'Modules');
    // Windows XP 的 PowerShell 2.0 默认装在 System32\WindowsPowerShell\v1.0；优先用这个绝对路径。
    const winPsExe = path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const psExe = existsSync(winPsExe) ? winPsExe : 'powershell.exe';
    const r = spawnSync(psExe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(full, 'utf16le').toString('base64')], {
      encoding: 'utf8', windowsHide: true, timeout: timeoutMs, maxBuffer: 1024 * 1024, env: { ...process.env, PSModulePath: winPsModulePath },
    });
    let errText = r.error ? errorMessage(r.error) : undefined;
    if (r.error && (r.error as NodeJS.ErrnoException).code === 'ENOENT') {
      errText = '未找到 Windows PowerShell（powershell.exe）。Windows XP / Vista 可安装 Windows PowerShell 2.0（KB968930）后重试；没有 PowerShell 时部分探测不可用。';
    }
    return { ok: r.status === 0 && !r.error, stdout: String(r.stdout || '').replace(/^\uFEFF/, '').trim(), stderr: String(r.stderr || '').trim(), error: errText };
  } catch (err) {
    return { ok: false, stdout: '', stderr: '', error: errorMessage(err) };
  }
}

let cachedDesktop: string | null = null;
export function getDesktopDir(): string {
  if (cachedDesktop) return cachedDesktop;
  const r = runPowerShell("[Environment]::GetFolderPath('Desktop')");
  let dir = r.ok ? r.stdout.split(/\r?\n/).filter(Boolean).pop() || '' : '';
  if (!dir || !path.isAbsolute(dir)) dir = path.join(os.homedir(), 'Desktop');
  cachedDesktop = dir;
  return dir;
}

/** Windows XP 没有 PowerShell 时的桌面快捷方式备用：用系统自带 cscript.exe（VBScript）创建 .lnk。 */
function createShortcutWithCscript(lnkPath: string, target: string, dir: string): boolean {
  const vbs = path.join(os.tmpdir(), 'D-Modem-lnk-' + process.pid + '-' + randomBytes(3).toString('hex') + '.vbs');
  const q = (x: string) => '"' + x.replace(/"/g, '""') + '"';
  const desc = t('D-Modem 控制面板', 'D-Modem Control Panel');
  const lines = [
    'Option Explicit', 'Dim ws, lnk', 'Set ws = CreateObject("WScript.Shell")',
    'Set lnk = ws.CreateShortcut(' + q(lnkPath) + ')',
    'lnk.TargetPath = ' + q(target), 'lnk.Arguments = "--panel"',
    'lnk.WorkingDirectory = ' + q(dir), 'lnk.Description = ' + q(desc),
    'lnk.IconLocation = ' + q(target + ',0'), 'lnk.WindowStyle = 1', 'lnk.Save',
    'WScript.Echo ' + q(lnkPath),
  ];
  try {
    writeFileSync(vbs, '\uFEFF' + lines.join('\r\n'), 'utf16le');
    const cscript = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cscript.exe');
    const r = spawnSync(existsSync(cscript) ? cscript : 'cscript.exe', ['//nologo', '//B', vbs], { encoding: 'utf8', windowsHide: true, timeout: 20000 });
    return r.status === 0 && existsSync(lnkPath);
  } catch { return false; } finally { try { rmSync(vbs, { force: true }); } catch { /* ignore */ } }
}

export function createDesktopShortcut(installDir: string): string {
  const dir = path.resolve(installDir);
  const target = getPaths(dir).appExe;
  if (!existsSync(target)) throw new UserFacingError('未找到控制面板程序，无法创建桌面快捷方式。');
  const buildScript = (lnkPath: string) => [
    "$ErrorActionPreference = 'Stop'",
    '$lnkPath = ' + psLiteral(lnkPath),
    '$ws = New-Object -ComObject WScript.Shell',
    '$lnk = $ws.CreateShortcut($lnkPath)',
    '$lnk.TargetPath = ' + psLiteral(target),
    "$lnk.Arguments = '--panel'",
    '$lnk.WorkingDirectory = ' + psLiteral(dir),
    "$lnk.Description = " + psLiteral(t('D-Modem 控制面板', 'D-Modem Control Panel')),
    "$lnk.IconLocation = " + psLiteral(target + ',0'),
    "$lnk.WindowStyle = 1",
    '$lnk.Save()',
    'Write-Output $lnkPath',
  ].join('\n');
  const desktopLnk = path.join(getDesktopDir(), 'D-Modem.lnk');
  const r = runPowerShell(buildScript(desktopLnk));
  if (r.ok && existsSync(desktopLnk)) return desktopLnk;

  // 备用路径：有些安全软件会拦截直接向“桌面”写 .lnk（即使进程已提权，WScript Save 也会超时/拒绝）。
  // 在用户 TEMP 中创建同一个 .lnk，然后用硬链接把它放到桌面（.lnk 内容与直接创建完全相同）。
  let fallbackReason = '';
  const tmpLnk = path.join(os.tmpdir(), 'D-Modem-' + process.pid + '-' + randomBytes(3).toString('hex') + '.lnk');
  try {
    const r2 = runPowerShell(buildScript(tmpLnk));
    if (r2.ok && existsSync(tmpLnk)) {
      try { if (existsSync(desktopLnk)) rmSync(desktopLnk, { force: true }); } catch { /* ignore */ }
      try { linkSync(tmpLnk, desktopLnk); } catch (err) { fallbackReason = errorMessage(err); }
      if (existsSync(desktopLnk)) {
        try { rmSync(tmpLnk, { force: true }); } catch { /* ignore */ }
        appendInstallLog(dir, '桌面快捷方式通过 TEMP 创建后硬链接到桌面（直接写入被安全软件拦截）');
        return desktopLnk;
      }
    } else {
      fallbackReason = (r2.stderr || r2.error || r2.stdout || '').split(/\r?\n/)[0] || '备用创建失败';
    }
  } catch (err) { fallbackReason = errorMessage(err); }
  try { rmSync(tmpLnk, { force: true }); } catch { /* ignore */ }
  // Windows XP / 早期 Vista 常常没有 Windows PowerShell：用系统自带的 cscript.exe（VBScript）再试一次。
  try {
    if (createShortcutWithCscript(desktopLnk, target, dir)) {
      appendInstallLog(dir, '桌面快捷方式通过 cscript.exe（VBScript）创建（没有 PowerShell）');
      return desktopLnk;
    }
    if (createShortcutWithCscript(tmpLnk, target, dir)) {
      try { if (existsSync(desktopLnk)) rmSync(desktopLnk, { force: true }); } catch { /* ignore */ }
      try { linkSync(tmpLnk, desktopLnk); } catch { /* ignore */ }
      if (existsSync(desktopLnk)) {
        try { rmSync(tmpLnk, { force: true }); } catch { /* ignore */ }
        appendInstallLog(dir, '桌面快捷方式通过 cscript.exe 在 TEMP 创建后硬链接到桌面（没有 PowerShell）');
        return desktopLnk;
      }
    }
  } catch { /* fall through to the error below */ }
  throw new UserFacingError('创建桌面快捷方式失败' + (r.stderr ? '：' + r.stderr.split(/\r?\n/)[0] : '') + (fallbackReason ? '；备用方式也失败：' + fallbackReason : '') + '。请检查桌面是否可写，或关闭安全软件后重试。');
}

export function testDirectoryWritable(dir: string): void {
  mkdirSync(dir, { recursive: true });
  const probe = path.join(dir, '.dmodem-write-test-' + process.pid + '-' + randomBytes(3).toString('hex') + '.tmp');
  try {
    writeFileSync(probe, 'ok');
  } finally {
    try { rmSync(probe, { force: true }); } catch { /* ignore */ }
  }
}

export function safeReadLogTail(filePath: string, maxBytes = 64 * 1024, cfg?: Pick<DModemConfig, 'password'> | null): string {
  try {
    const size = statSync(filePath).size;
    if (size <= 0) return '';
    const len = Math.min(size, maxBytes);
    const pos = size - len;
    const fd = openSync(filePath, 'r');
    const buf = Buffer.alloc(len);
    let got = 0;
    try { got = readSync(fd, buf, 0, len, pos); } finally { closeSync(fd); }
    if (got <= 0) return '';
    let text = buf.subarray(0, got).toString('utf8');
    if (pos > 0) {
      const nl = text.indexOf('\n');
      if (nl >= 0) text = text.slice(nl + 1);
    }
    return redactLog(text, cfg ?? null);
  } catch {
    return '';
  }
}

export async function probePortAsync(port: number, transport: 'tcp' | 'udp' | 'both'): Promise<boolean> {
  const checkTcp = (): Promise<boolean> => new Promise((resolve) => {
    const server = net.createServer();
    let done = false;
    const finish = (v: boolean) => { if (done) return; done = true; try { server.close(); } catch { /* ignore */ } resolve(v); };
    server.once('error', () => finish(false));
    server.listen({ port, host: '0.0.0.0', exclusive: true }, () => finish(true));
  });
  const checkUdp = (): Promise<boolean> => new Promise((resolve) => {
    const sock = dgram.createSocket('udp4');
    let done = false;
    const finish = (v: boolean) => { if (done) return; done = true; try { sock.close(); } catch { /* ignore */ } resolve(v); };
    sock.once('error', () => finish(false));
    sock.bind({ port, address: '0.0.0.0', exclusive: true }, () => finish(true));
  });
  if (transport === 'tcp') return checkTcp();
  if (transport === 'udp') return checkUdp();
  const [t, u] = await Promise.all([checkTcp(), checkUdp()]);
  return t && u;
}

/** 由界面进程同步调用；通过内嵌的 --probe-port 子进程检查，避免阻塞主线程的消息循环。 */
export function probePortSync(port: number, transport: 'tcp' | 'udp' | 'both'): boolean {
  const out = path.join(os.tmpdir(), 'dmodem-port-' + process.pid + '-' + randomBytes(4).toString('hex') + '.json');
  try {
    const args = ['--probe-port', String(port), transport, out];
    // NoNode 启动器模式下 appExecutablePath() 是启动器本身（它会把参数交给外部 Node.js）；
    // SEA 下就是 process.execPath；只有开发时直接用 node 运行 main.cjs 才需要显式加主脚本。
    const exe = appExecutablePath();
    const cmd = isSeaApp() || exe !== process.execPath ? args : [path.resolve(__dirname, 'main.cjs'), ...args];
    const r = spawnSync(exe, cmd, { encoding: 'utf8', windowsHide: true, timeout: 8000, stdio: 'ignore' });
    if (r.error) return false;
    if (!existsSync(out)) return false;
    const data = JSON.parse(readFileSync(out, 'utf8'));
    return data.available === true;
  } catch {
    return false;
  } finally {
    try { rmSync(out, { force: true }); } catch { /* ignore */ }
  }
}

export async function runProbeCli(args: string[]): Promise<number> {
  const port = Number(args[0]);
  const transport = args[1] as 'tcp' | 'udp' | 'both';
  const out = args[2];
  let available = false;
  try { available = Number.isInteger(port) && port > 0 && port <= 65535 && await probePortAsync(port, transport); } catch { available = false; }
  if (out) writeFileSync(out, JSON.stringify({ port, transport, available }) + '\n', 'utf8');
  return 0;
}

function rotateLogIfNeeded(logFile: string): void {
  try {
    if (existsSync(logFile) && statSync(logFile).size > MAX_LOG_BYTES) {
      try { rmSync(logFile + '.1', { force: true }); } catch { /* ignore */ }
      renameSync(logFile, logFile + '.1');
    }
  } catch { /* 日志轮转失败不应阻止启动 */ }
}

interface HeartbeatHolder { timer: NodeJS.Timeout | null; stopTimer: NodeJS.Timeout | null; }
interface LogCursor { bytes: number; }

/** 运行中写日志：超过上限就轮转。旧逻辑只在启动时检查，长时间运行会把日志无限写大。 */
export function appendWorkerLog(logFile: string, text: string, cursor: LogCursor): void {
  try {
    appendFileSync(logFile, text, 'utf8');
    cursor.bytes += Buffer.byteLength(text, 'utf8');
    if (cursor.bytes <= MAX_LOG_BYTES) return;
    try { rmSync(logFile + '.1', { force: true }); } catch { /* ignore */ }
    try { renameSync(logFile, logFile + '.1'); cursor.bytes = 0; } catch { /* 面板正在读取时下次再试 */ }
  } catch { /* 日志写入失败不应结束调制解调器 */ }
}

function readLogCursor(logFile: string): LogCursor {
  try { return { bytes: statSync(logFile).size }; } catch { return { bytes: 0 }; }
}

/** 同一安装目录的监督进程互斥锁：独占创建，避免“先读状态再写状态”的竞态启动两个 dmodemd。 */
function releaseWorkerLock(lockPath: string): void {
  try { if (readFileSync(lockPath, 'utf8').trim() === String(process.pid)) rmSync(lockPath, { force: true }); } catch { /* ignore */ }
}

function acquireWorkerLock(lockPath: string, dir: string): boolean {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const fd = openSync(lockPath, 'wx');
      try { writeSync(fd, String(process.pid)); } finally { closeSync(fd); }
      // v2.2.3: openSync('wx') 到 writeSync(pid) 之间有一段“空锁”窗口。写完后回读确认
      // 锁仍属于自己；没确认到就当作本次抢锁失败（不要继续去启动 dmodemd）。
      let owner = 0;
      try { owner = Number(readFileSync(lockPath, 'utf8').trim()); } catch { /* ignore */ }
      if (owner !== process.pid) { if (attempt < 2) { sleepSync(80); continue; } return false; }
      process.once('exit', () => releaseWorkerLock(lockPath));
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') return true; // 锁文件不可用时不要彻底挡住启动
      let holder = 0;
      try { holder = Number(readFileSync(lockPath, 'utf8').trim()); } catch { /* ignore */ }
      if (!(holder > 0)) {
        // 另一个 worker 可能刚创建锁还没写完 pid：别立刻把“正在获取”的空锁当残留删掉。
        if (attempt < 2) { sleepSync(80); continue; }
      }
      if (holder > 0 && holder !== process.pid && processAlive(holder)) {
        const st = readRuntimeState(dir);
        const finished = !!st && st.workerPid === holder && (st.status === 'stopped' || st.status === 'error');
        // 心跳每 1 s 更新一次 state.updatedAt：3 分钟都没心跳的锁视为残留（PID 可能已被复用），
        // 不能让一个旧锁文件把以后的启动永久卡死。
        let fresh = true;
        try {
          const lockAge = Date.now() - statSync(lockPath).mtimeMs;
          const beatAge = st && st.updatedAt ? Date.now() - Date.parse(st.updatedAt) : Infinity;
          fresh = lockAge < 180000 || beatAge < 180000;
        } catch { fresh = false; }
        if (!finished && fresh) {
          if (attempt < 2) { sleepSync(80); continue; } // 给刚拿到锁的 worker 一点时间写 state
          return false; // 仍被存活的 worker 持有
        }
      }
      try { rmSync(lockPath, { force: true }); } catch { return false; }
    }
  }
  return false;
}

/** 独立的后台监督进程：启动 dmodemd、持续脱敏落盘、写状态心跳、接受停止请求。 */
export async function runModemWorker(installDir: string): Promise<number> {
  const dir = path.resolve(installDir);
  const paths = getPaths(dir);
  let cfg: DModemConfig;
  try {
    cfg = loadConfig(dir);
    if (!existsSync(paths.dmodemd)) throw new Error('找不到 dmodemd.exe，请重新安装。');
    if (com2comPairMissing(cfg)) throw new Error('com2com 虚拟串口对尚未分配，无法启动。请重新运行安装器完成 com2com 安装，或在控制面板把 DTE 模式改为“本机 TCP”。');
    mkdirSync(paths.logsDir, { recursive: true });
    mkdirSync(paths.runtimeDir, { recursive: true });
  } catch (err) {
    try { writeRuntimeState(dir, { schema: 1, status: 'error', workerPid: process.pid, modemPid: null, startedAt: nowIso(), updatedAt: nowIso(), configHash: null, dte: null, message: errorMessage(err) }); } catch { /* ignore */ }
    return 1;
  }
  const previous = readRuntimeState(dir);
  if (previous && previous.workerPid !== process.pid && processAlive(previous.workerPid) && isStateActive(previous)) {
    return 0; // 已有一个监督进程在运行。
  }
  const lockPath = path.join(paths.runtimeDir, 'worker.lock');
  if (!acquireWorkerLock(lockPath, dir)) return 0;

  const cfgHash = configHash(cfg);
  const startedAt = nowIso();
  const baseState: RuntimeState = { schema: 1, status: 'starting', workerPid: process.pid, modemPid: null, startedAt, updatedAt: startedAt, configHash: cfgHash, dte: cfg.dteAddress.trim(), message: '正在启动 D-Modem' };
  let job: KillOnCloseJob | null = null;
  let logCursor: LogCursor = { bytes: 0 };
  const paused = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  try {
    // 先写 starting：网络探测（最长 30 s）期间面板也能看到启动中，避免把旧 stopped 当现状。
    try { writeRuntimeState(dir, baseState); } catch { /* ignore */ }
    // 网络路径：开关全部关闭时强制直连（只绑定直连网卡）；开了对应开关才允许 PPP/VPN/系统代理。
    const netPlan = planNetwork(cfg, probeNet(runPowerShell, 30000));
    if (!netPlan.ok) {
      const msg = '网络路径不可用：' + (netPlan.message || '未知原因');
      try { writeRuntimeState(dir, { schema: 1, status: 'error', workerPid: process.pid, modemPid: null, startedAt, updatedAt: nowIso(), configHash: cfgHash, dte: cfg.dteAddress.trim(), message: msg }); } catch { /* ignore */ }
      appendInstallLog(dir, '[网络路径] ' + msg);
      try { appendFileSync(paths.log, '[D-Modem 启动器] ' + nowIso() + ' ' + msg + '\r\n', 'utf8'); } catch { /* ignore */ }
      return 1;
    }
    baseState.network = { mode: netPlan.mode, label: netPlan.label, detail: netPlan.detail, ifIndex: netPlan.ifIndex!, addresses: netPlan.addresses!, sipProxy: netPlan.sipProxy };
    for (const w of netPlan.warnings) appendInstallLog(dir, '[网络路径][提示] ' + w);
    try { rmSync(paths.liveStatus, { force: true }); } catch { /* ignore */ }
    // startModem() 已经清掉了上一次的停止请求；探测期间新写进来的请求不能丢。
    if (existsSync(paths.stopRequest)) {
      try { rmSync(paths.stopRequest, { force: true }); } catch { /* ignore */ }
      const stoppedAt = nowIso();
      try { writeRuntimeState(dir, { ...baseState, status: 'stopped', updatedAt: stoppedAt, message: '启动过程中收到停止请求，已取消启动' }); } catch { /* ignore */ }
      try { appendFileSync(paths.log, '[D-Modem 启动器] ' + stoppedAt + ' 启动过程中收到停止请求，已取消启动。\r\n', 'utf8'); } catch { /* ignore */ }
      return 0;
    }
    rotateLogIfNeeded(paths.log);
    logCursor = readLogCursor(paths.log);
    appendWorkerLog(paths.log, '\r\n[D-Modem 启动器] ' + startedAt + ' 开始启动。' + publicSummary(cfg) + '\r\n', logCursor);
    writeRuntimeState(dir, baseState);
    const child = spawn(paths.dmodemd, buildModemArgs(cfg), {
      cwd: dir,
      env: buildModemEnv(cfg, process.env, {
        ifIndex: netPlan.ifIndex!, addresses: netPlan.addresses!, sipProxy: netPlan.sipProxy, statusFile: paths.liveStatus,
        monitorPort: monitorPortFor(dir, cfg),
      }),
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    job = createKillOnCloseJob();
    if (job && child.pid && !job.assign(child.pid)) { job.close(); job = null; }

    const holder: HeartbeatHolder = { timer: null, stopTimer: null };
    let finalized = false;
    let stopping = false;
    let exitCode: number | null = null;
    let state: RuntimeState = { ...baseState, modemPid: child.pid ?? null };
    let spawnError: Error | null = null;
    let killTimer: NodeJS.Timeout | null = null;
    let notifyDone: () => void = () => { /* 在 Promise 构造中赋值 */ };
    const done = new Promise<void>((resolve) => { notifyDone = resolve; });

    child.stdout?.on('error', () => { /* 管道在子进程退出后关闭，忽略读错误 */ });
    child.stderr?.on('error', () => { /* 同上 */ });
    const stdoutClosed = child.stdout ? new Promise<void>((resolve) => {
      const rl = createInterface({ input: child.stdout! });
      rl.on('line', (line) => appendWorkerLog(paths.log, redactLog(line, cfg) + '\r\n', logCursor));
      rl.once('close', () => resolve());
    }) : Promise.resolve();
    const stderrClosed = child.stderr ? new Promise<void>((resolve) => {
      const rl = createInterface({ input: child.stderr! });
      rl.on('line', (line) => appendWorkerLog(paths.log, redactLog(line, cfg) + '\r\n', logCursor));
      rl.once('close', () => resolve());
    }) : Promise.resolve();

    const finalize = async () => {
      if (finalized) return;
      finalized = true;
      if (holder.timer) clearInterval(holder.timer);
      if (holder.stopTimer) clearInterval(holder.stopTimer);
      holder.timer = null; holder.stopTimer = null;
      if (killTimer) { clearTimeout(killTimer); killTimer = null; }
      // 通常子进程退出后管道马上关闭；万一有孙进程继承了管道，也不能让状态永远停在 running。
      let streamWaitTimer: NodeJS.Timeout | null = null;
      await Promise.race([
        Promise.all([stdoutClosed, stderrClosed]),
        new Promise<void>((resolve) => { streamWaitTimer = setTimeout(resolve, 2000); }),
      ]);
      if (streamWaitTimer) clearTimeout(streamWaitTimer);
      try { child.stdout?.destroy(); child.stderr?.destroy(); } catch { /* ignore */ }
      exitCode = typeof child.exitCode === 'number' ? child.exitCode : null;
      const finalState: RuntimeState = {
        ...state, status: spawnError ? 'error' : 'stopped', workerPid: process.pid, modemPid: null,
        updatedAt: nowIso(), exitCode,
        message: spawnError ? '无法启动 dmodemd.exe：' + errorMessage(spawnError) : (stopping ? '已停止' : 'D-Modem 已停止'),
      };
      appendWorkerLog(paths.log, '[D-Modem 启动器] ' + nowIso() + ' ' + finalState.message + (exitCode !== null ? '（退出码 ' + exitCode + '）' : '') + '\r\n', logCursor);
      try { rmSync(paths.liveStatus, { force: true }); } catch { /* ignore */ }
      try { writeRuntimeState(dir, finalState); } catch { /* ignore */ }
      releaseWorkerLock(lockPath);
      try { job?.close(); } catch { /* ignore */ }
      job = null;
      notifyDone();
    };

    // 这两个监听必须在任何 await 之前挂好：dmodemd 可能在前 180ms 内就退出（配置错、端口被占等）。
    // 否则 exit 事件会在监听器注册前丢失，worker 会永远停在 starting 并持续心跳，停止也停不下来。
    child.once('exit', () => { void finalize(); });
    child.once('error', (err) => { if (!spawnError) spawnError = err; void finalize(); });

    await paused(180);
    if (!finalized && !spawnError && child.exitCode === null) {
      state.status = 'running';
      state.message = 'D-Modem 正在运行';
      state.updatedAt = nowIso();
      try { writeRuntimeState(dir, state); } catch { /* ignore */ }
    }
    if (!finalized) {
      holder.timer = setInterval(() => {
        if (finalized || stopping) return;
        state.updatedAt = nowIso();
        try { writeRuntimeState(dir, state); } catch { /* ignore */ }
      }, 1000);
      holder.stopTimer = setInterval(() => {
        if (finalized || stopping) return;
        if (!existsSync(paths.stopRequest)) return;
        stopping = true;
        try { rmSync(paths.stopRequest, { force: true }); } catch { /* ignore */ }
        state.status = 'stopping';
        state.message = '正在停止 D-Modem';
        state.updatedAt = nowIso();
        try { writeRuntimeState(dir, state); } catch { /* ignore */ }
        if (child.exitCode === null) child.kill('SIGTERM');
        killTimer = setTimeout(() => { if (!finalized && child.exitCode === null) { try { child.kill('SIGKILL'); } catch { /* ignore */ } } }, 1500);
      }, 150);
    }

    // 等 finalize 把状态写成 stopped/error 并 resolve done。
    await done;
    await paused(30);
    return spawnError ? 1 : 0;
  } catch (err) {
    try {
      writeRuntimeState(dir, { schema: 1, status: 'error', workerPid: process.pid, modemPid: null, startedAt, updatedAt: nowIso(), configHash: cfgHash, dte: cfg.dteAddress.trim(), message: 'D-Modem 启动失败：' + errorMessage(err) });
    } catch { /* ignore */ }
    appendWorkerLog(paths.log, '[D-Modem 启动器] 启动失败：' + redactLog(errorMessage(err), cfg) + '\r\n', logCursor);
    return 1;
  } finally {
    try { job?.close(); } catch { /* ignore */ }
    releaseWorkerLock(lockPath);
  }
}

/** 启动独立监督进程。同步返回“请求已发出”，随后界面通过 state.json 的计时器刷新真实状态。 */
export function startModem(installDir: string, appExePath = appExecutablePath()): StartResult {
  const dir = path.resolve(installDir);
  let cfg: DModemConfig;
  try {
    cfg = loadConfig(dir);
  } catch (err) {
    return { ok: false, message: '配置无法读取：' + errorMessage(err) };
  }
  const issues = blockingIssues(validateConfig(cfg));
  if (issues.length) return { ok: false, message: '配置有错误：' + issues.map((i) => i.message).join('；') };
  if (com2comPairMissing(cfg)) return { ok: false, message: 'DTE 模式是 com2com 虚拟串口，但还没有分配端口对。请重新运行安装器完成 com2com 安装，或在控制面板把 DTE 模式改为“本机 TCP”并保存。' };
  const state = readRuntimeState(dir);
  if (isStateActive(state)) {
    if (state?.status === 'running') return { ok: true, message: 'D-Modem 已在运行。' };
    return { ok: true, message: 'D-Modem 正在启动或停止，请稍候。' };
  }
  // 先按当前配置解析网络路径：路径不可用时立即明确提示，不拉起监督进程。
  const netPlan = planNetwork(cfg, probeNet(runPowerShell, 30000));
  if (!netPlan.ok) return { ok: false, message: '无法启动 D-Modem：' + (netPlan.message || '网络路径不可用') };
  if (!existsSync(getPaths(dir).dmodemd)) return { ok: false, message: '找不到 dmodemd.exe，请重新安装。' };
  try {
    rmSync(getPaths(dir).stopRequest, { force: true });
    // 开发态 node out/main.cjs：process.execPath 是 node.exe，必须显式带上 main.cjs，
    // 否则 node 会把 --modem-worker 当成自己的选项（与 update.ts 的 appSelfLaunchArgs 同理）。
    const launch = appExePath === appExecutablePath()
      ? appSelfLaunchArgs(['--modem-worker', dir])
      : { exe: appExePath, args: ['--modem-worker', dir] };
    const child = spawn(launch.exe, launch.args, { cwd: dir, env: process.env, detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', (err) => {
      // 监督进程根本没能创建时，把原因写进 state.json，界面会显示“启动失败”而不是永远等待。
      try {
        writeRuntimeState(dir, { schema: 1, status: 'error', workerPid: null, modemPid: null, startedAt: null, updatedAt: nowIso(), configHash: null, dte: null, message: '无法启动 D-Modem 监督进程：' + errorMessage(err) });
      } catch { /* ignore */ }
    });
    child.unref();
    return { ok: true, message: '正在启动 D-Modem，请稍候…' };
  } catch (err) {
    return { ok: false, message: '启动失败：' + errorMessage(err) };
  }
}

/** 向监督进程发停止请求，并同步等待它确认（最多 waitMs）。超时才强制结束。 */
export function stopModem(installDir: string, waitMs = 6000): StartResult {
  const dir = path.resolve(installDir);
  const paths = getPaths(dir);
  const state = readRuntimeState(dir);
  if (!state || !isStateActive(state)) return { ok: true, message: 'D-Modem 已经停止。' };
  try {
    mkdirSync(paths.runtimeDir, { recursive: true });
    writeFileSync(paths.stopRequest, nowIso(), 'utf8');
  } catch (err) {
    return { ok: false, message: '无法发出停止请求：' + errorMessage(err) };
  }
  const deadline = Date.now() + waitMs;
  while (Date.now() < deadline) {
    sleepSync(100);
    const s = readRuntimeState(dir);
    if (!s || !isStateActive(s) || !processAlive(s.workerPid)) {
      if (s && s.status !== 'stopped' && s.status !== 'error') return { ok: true, message: 'D-Modem 已停止。' };
      return { ok: true, message: 'D-Modem 已停止。' };
    }
  }
  // 监督进程无响应：先结束它记录的 dmodemd，再结束监督进程，避免留下无人管理的实例。
  const s = readRuntimeState(dir);
  if (s && isStateActive(s)) {
    if (s.modemPid && isDmodemPid(s.modemPid)) { try { process.kill(s.modemPid); } catch { /* ignore */ } }
    if (s.workerPid && processAlive(s.workerPid)) { try { process.kill(s.workerPid); } catch { /* ignore */ } }
    const fallback: RuntimeState = { ...s, status: 'stopped', workerPid: s.workerPid, modemPid: null, updatedAt: nowIso(), exitCode: null, message: '已强制停止 D-Modem' };
    try { writeRuntimeState(dir, fallback); } catch { /* ignore */ }
    try { rmSync(paths.stopRequest, { force: true }); } catch { /* ignore */ }
    return { ok: true, message: '监督进程响应超时，已强制停止 D-Modem。' };
  }
  return { ok: true, message: 'D-Modem 已停止。' };
}

export function restartModem(installDir: string, appExePath = appExecutablePath()): StartResult {
  const stopped = stopModem(installDir);
  if (!stopped.ok) return stopped;
  return startModem(installDir, appExePath);
}

/** 安装期间的轻量日志（不写 SIP 凭据）。 */
export function appendInstallLog(installDir: string, message: string): void {
  try {
    const p = getPaths(installDir);
    mkdirSync(p.logsDir, { recursive: true });
    appendFileSync(p.installLog, '[' + nowIso() + '] ' + message + '\r\n', 'utf8');
  } catch { /* 安装日志失败不影响安装结果 */ }
}

export interface InstallOptions {
  installDir: string;
  config: DModemConfig;
  progress?: (fraction: number, message: string) => void;
}

export interface InstallResult {
  installDir: string;
  shortcut: string;
  configHash: string;
  config: DModemConfig;
  com2com?: Com2ComApplyResult;
}

/** 执行安装：复制控制面板、释放未修改的 dmodemd、写共享配置、创建桌面快捷方式并逐项校验。 */
export function performInstall(opts: InstallOptions): InstallResult {
  const dir = path.resolve(opts.installDir);
  const paths = getPaths(dir);
  const progress = opts.progress ?? (() => {});
  const issues = blockingIssues(validateConfig(opts.config));
  if (issues.length) throw new UserFacingError('SIP 配置校验失败：' + issues.map((i) => i.message).join('；'));
  let finalCfg: DModemConfig = { ...opts.config, instanceName: makeInstanceName(dir) };
  let com2comResult: Com2ComApplyResult | undefined;
  const payload = embeddedDmodemd();
  const embeddedHash = sha256Hex(payload);
  if (embeddedHash !== expectedDmodemdSha256()) throw new UserFacingError('内嵌的 D-Modem 主程序校验失败，安装文件可能已损坏，请重新获取安装程序。');
  const existing = readRuntimeState(dir);
  if (isStateActive(existing)) throw new UserFacingError('这个目录里的 D-Modem 正在运行。请先在控制面板点击“停止 D-Modem”，关闭控制面板后再重新运行安装程序。');
  const backups: Array<{ target: string; backup: string | null }> = [];
  const backupFile = (target: string): void => {
    if (!existsSync(target)) { backups.push({ target, backup: null }); return; }
    const bak = target + '.rollback-' + process.pid + '-' + randomBytes(3).toString('hex');
    copyFileSync(target, bak);
    backups.push({ target, backup: bak });
  };
  const rollbackFiles = (): { message: string | null; kept: string[] } => {
    const failed: string[] = [];
    const kept: string[] = [];
    for (const b of backups.slice().reverse()) {
      try { if (b.backup) copyFileSync(b.backup, b.target); else rmSync(b.target, { force: true }); }
      catch (err) {
        failed.push(path.basename(b.target) + '：' + errorMessage(err));
        if (b.backup) kept.push(b.backup); // 没恢复成功的原文件，唯一备份必须保留
        continue;
      }
      if (b.backup) { try { rmSync(b.backup, { force: true }); } catch { kept.push(b.backup); } }
    }
    backups.length = 0;
    return { message: failed.length ? failed.join('；') : null, kept };
  };
  try {
    progress(0.05, '正在准备安装目录…');
    mkdirSync(dir, { recursive: true });
    if (!statSync(dir).isDirectory()) throw new Error('目标路径不是目录');
    testDirectoryWritable(dir);
    // 先备份旧文件：后续任何一步失败都恢复原状，避免“安装未完成”却留下半套新配置。
    for (const target of [paths.appExe, paths.dmodemd, paths.config, paths.readme, paths.readmeEn]) backupFile(target);
    appendInstallLog(dir, '开始安装 D-Modem（安装位置：' + dir + '）');

    progress(0.15, '正在复制控制面板…');
    const self = appExecutablePath();
    if (path.resolve(self).toLowerCase() !== path.resolve(paths.appExe).toLowerCase()) {
      const appTmp = paths.appExe + '.' + process.pid + '.tmp';
      try {
        copyFileSync(self, appTmp);
        renameSync(appTmp, paths.appExe);
      } catch (err) {
        try { rmSync(appTmp, { force: true }); } catch { /* ignore */ }
        const code = (err as NodeJS.ErrnoException).code;
        if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') throw new UserFacingError('无法更新控制面板程序：D-Modem.exe 可能正被运行中的控制面板占用。请关闭控制面板后重试。（' + friendlyFsError(err) + '）');
        throw new UserFacingError('复制控制面板失败：' + friendlyFsError(err) + '。');
      }
    }
    appendInstallLog(dir, '控制面板程序已写入 D-Modem.exe');

    progress(0.4, '正在释放 D-Modem 主程序…');
    const dmodemTmp = paths.dmodemd + '.' + process.pid + '.tmp';
    try {
      writeFileSync(dmodemTmp, payload);
      renameSync(dmodemTmp, paths.dmodemd);
    } catch (err) {
      try { rmSync(dmodemTmp, { force: true }); } catch { /* ignore */ }
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') throw new UserFacingError('无法写入 dmodemd.exe：它可能正在运行，或安装目录不允许写入。请先停止 D-Modem，或换一个当前用户可写的目录。（' + friendlyFsError(err) + '）');
      throw new UserFacingError('释放 D-Modem 主程序失败：' + friendlyFsError(err) + '。');
    }
    if (sha256Hex(readFileSync(paths.dmodemd)) !== expectedDmodemdSha256()) throw new UserFacingError('写入后的 dmodemd.exe 校验失败：文件可能被安全软件修改或磁盘写入不完整。');
    appendInstallLog(dir, 'dmodemd.exe 已释放并通过 SHA-256 校验（' + expectedDmodemdSha256().slice(0, 12) + '…）');

    progress(0.6, '正在保存 SIP 配置…');
    saveConfig(dir, finalCfg);
    appendInstallLog(dir, '共享配置 config.env 已保存，并通过读回一致性校验');

    if (finalCfg.dteMode === 'com2com') {
      progress(0.68, '正在检查 com2com 虚拟串口驱动（已有正常运行时不会重装；需要管理员权限）…');
      appendInstallLog(dir, 'com2com 模式：检查 ' + com2comExpectedSigner() + ' 签名驱动并创建/复用虚拟串口对（已有正常运行的就跳过安装；需要管理员权限）');
      const c2 = elevateCom2ComApply(dir);
      com2comResult = c2;
      for (const line of c2.log) appendInstallLog(dir, '[com2com] ' + line);
      for (const w of c2.warnings) appendInstallLog(dir, '[com2com][警告] ' + w);
      if (!c2.ok) {
        throw new UserFacingError('com2com 安装未完成：' + c2.message + '\n安装器没有自动回退到普通 TCP 模式。请按提示处理后点击“重试安装”，或返回“常用设置”明确选择“本机 TCP”后再安装。');
      }
      try { finalCfg = loadConfig(dir); } catch (err) { throw new UserFacingError('com2com 安装后无法读回 config.env：' + errorMessage(err)); }
      if (finalCfg.dteMode !== 'com2com' || !finalCfg.dteAddress || !finalCfg.com2comPeerPort) throw new UserFacingError('com2com 安装后 config.env 中缺少实际虚拟端口。');
      appendInstallLog(dir, 'com2com 完成：' + c2.message);
    }

    progress(0.75, '正在写入使用说明…');
    try {
      writeFileSync(paths.readme, buildReadme(finalCfg), 'utf8');
      writeFileSync(paths.readmeEn, buildReadmeEn(finalCfg), 'utf8');
    } catch (err) { throw new UserFacingError('写入使用说明失败：' + friendlyFsError(err) + '。'); }

    progress(0.85, '正在创建桌面图标 D-Modem…');
    // 桌面快捷方式也可能被本次安装覆盖：先备份，失败回滚时一并恢复。
    backupFile(path.join(getDesktopDir(), 'D-Modem.lnk'));
    const shortcut = createDesktopShortcut(dir);
    appendInstallLog(dir, '桌面快捷方式已创建：' + shortcut);
    try { mkdirSync(paths.logsDir, { recursive: true }); if (!existsSync(paths.log)) writeFileSync(paths.log, '', 'utf8'); } catch { /* 首次启动时由监督进程创建 */ }

    progress(0.95, '正在核对安装结果…');
    for (const must of [paths.appExe, paths.dmodemd, paths.config, paths.readme, paths.readmeEn, shortcut]) {
      if (!existsSync(must)) throw new UserFacingError('安装结果校验失败：缺少文件 ' + must);
    }
    if (configHash(loadConfig(dir)) !== configHash(finalCfg)) throw new UserFacingError('安装结果校验失败：配置内容与刚保存的内容不一致。');
    appendInstallLog(dir, '安装完成：控制面板、dmodemd.exe、config.env、使用说明和桌面图标均已校验');
    for (const b of backups) { if (b.backup) { try { rmSync(b.backup, { force: true }); } catch { /* ignore */ } } }
    backups.length = 0;
    progress(1, '安装完成');
    return { installDir: dir, shortcut, configHash: configHash(finalCfg), config: finalCfg, com2com: com2comResult };
  } catch (err) {
    let friendly = err instanceof UserFacingError ? err.message : '安装未完成：' + friendlyFsError(err);
    if (backups.length) {
      const rb = rollbackFiles();
      friendly += rb.message ? '（自动回滚未完全成功：' + rb.message + '）' : '（已恢复安装前的文件）';
      if (rb.kept.length) friendly += '\n未能恢复的原文件备份已保留：' + rb.kept.join('；');
    }
    if (com2comResult?.ok) {
      friendly += '\n注意：本次安装已执行的 com2com 驱动、虚拟串口对与系统调制解调器绑定属于系统级更改，失败时不会自动撤销。';
    }
    appendInstallLog(dir, '安装未完成：' + friendly);
    throw new UserFacingError(friendly);
  }
}

export function buildReadme(c: DModemConfig): string {
  return [
    'D-Modem 使用说明',
    '================',
    '',
    '1. 双击桌面的 “D-Modem” 图标打开控制面板。',
    '2. 控制面板会显示运行状态与实时日志；修改常用设置后点击“保存设置”。',
    '3. 点击“一键启动 D-Modem”。当状态显示“运行中”时，D-Modem 已注册 SIP 并等待使用。',
    c.dteMode === 'com2com'
      ? '4. 默认使用 com2com 虚拟串口：D-Modem 打开 ' + c.dteAddress + '（DTE 端点），Windows 的“D-Modem (com2com)”调制解调器绑定到对端 ' + c.com2comPeerPort + '。把终端软件/拨号程序连接到 ' + c.com2comPeerPort + ' 即可与 D-Modem 通信。'
      : '4. ' + (c.dteMode === 'tcp' ? '当前使用本机 TCP DTE：' + c.dteAddress : '当前使用既有 COM 串口 DTE：' + c.dteAddress) + '。把终端软件、虚拟机或拨号程序连接到它。',
    '   在终端中先发 ATX3 关闭拨号音检测，再发 ATD号码 拨号；SIP 线路没有拨号音，V.32bis 示例：AT+MS=132,0,4800,9600。',
    (process.arch === 'ia32' ? '   com2com/com0com 驱动为 3.0.0.0，采用 CyberCircuits 签名的 i386 签名包（Windows XP 不强制内核驱动签名）；' : '   com2com/com0com 驱动为 3.0.0.0，采用 Microsoft WHCP 签名（Microsoft Windows Hardware Compatibility Publisher）；'),
    '   驱动文件在安装目录 com2com\\ 下。无需关闭 Secure Boot，也无需禁用驱动签名强制。',
    '5. 停止：在控制面板点击“停止 D-Modem”。关闭控制面板窗口不会停止已运行的 D-Modem。',
    '',
    '版本与自动更新（本版本 ' + APP_VERSION_LABEL + '）',
    '--------------------------------------------',
    '当前安装器/控制面板版本：' + APP_VERSION_LABEL + '。',
    '每次启动（安装向导或控制面板）都会自动读取 60008 下载站的 dmodem.json：',
    '  ' + UPDATE_INFO_URL,
    '该文件提供最新版本、发布时间（精确到分钟）和更新日志。若服务器上的版本比当前版本新，会弹窗提示新版本、发布时间和更新日志。',
    '控制面板右上角的“检查更新”按钮（安装向导底部也有“检查更新”）可随时手动检查更新。',
    '更新提示只负责告知并打开下载页面，不会自动下载或静默安装；请下载新版安装器并运行安装来完成更新。',
    '',
    '逗号停顿后用 DTMF 拨分机号（v2.0.3）',
    '----------------------------------------',
    '拨号串里的半角逗号表示停顿 2 秒：ATD07623453409,,,,,,,0 会先呼叫 07623453409，',
    '接通后等 14 秒，再用 RFC 4733 telephone-event（DTMF）拨出 0。逗号前的号码作为 SIP 被叫号码；',
    '逗号后的 0-9、*、#、A-D 在通话接通后按每个逗号 2 秒的停顿用 DTMF 依次发送。',
    '需要 SIP 对端在 SDP 中协商 telephone-event；对端不支持时日志会写明 DTMF 未发送。',
    '',
    '早期媒体（183）下用连字符拨 DTMF 分机号（v2.0.4）',
    '------------------------------------------------',
    '如果 IVR 在 183 Session Progress 的早期媒体里播放，正式的 200 OK 接通可能永远不会来：',
    '此时用半角连字符“-”作停顿符：ATD07623453409-0 会在收到带 SDP 的 183、早期媒体建立 2 秒后，',
    '用 RFC 4733 telephone-event 拨出 0。连字符和逗号都表示 2 秒停顿，但第一个停顿符决定计时起点：',
    '  · 第一个停顿符是“-”：从 183 早期媒体（带 SDP 的临时应答）成功建立时开始计时；',
    '  · 第一个停顿符是“,”：仍从正式接通（200 OK / ACK）开始计时（v2.0.3 行为不变）。',
    '  · 连字符拨号若始终没有 183 早期媒体，则在正式接通后按同样的停顿发送（兜底）。',
    '例：ATD07623453409-0（183 后 2 秒发 DTMF 0）；ATD07623453409--0（183 后 4 秒）；',
    '    ATD07623453409-0,1（183 后 2 秒发 0，再 2 秒发 1）。',
    '例：ATD07623453409-703（183 后 2 秒依次发 DTMF 7、0、3；INVITE 的被叫号码只有 07623453409）。',
    '注意：早期媒体停顿符“-”优先于号码格式连字符：号码里的“-”请去掉，否则会被当成停顿符。',
    '同样需要 SIP 对端在 SDP 中协商 telephone-event；没有协商时日志写 DTMF 未发送。',
    '',
    '扬声器监听握手音（v2.0.4，默认打开）',
    '--------------------------------------',
    '控制面板底部“扬声器监听”复选框默认勾选。D-Modem 摘机通话时（包括 183 早期媒体阶段），',
    '面板用扬声器实时播放握手音：左声道=对方音频，右声道=D-Modem 发出的音频；每 20 ms 一帧。',
    '取消勾选立即静音并释放监听端口，重新勾选立即恢复；无需重启 D-Modem。',
    '监听使用安装目录推导的本地 UDP 端口（127.0.0.1，43100–44099）；D-Modem 未摘机时没有声音。',
    '没有音频输出设备或端口被占用时，面板上的监听状态会给出原因，D-Modem 本身不受影响。',
    'v2.1.0 起：D-Modem 拨出的 DTMF 按键音会额外混入监听右声道（只给监听提示，不改变发往对端的 RTP 音频）。',
    '',
    'v2.1.0 更新（更新安装与早期媒体 DTMF 修复）',
    '-------------------------------------------',
    '• 更新安装时先检测现有 com0com 是否正常：Microsoft WHCP 签名驱动、服务正在运行、虚拟串口对状态正常、',
    '  系统调制解调器绑定复验通过时，直接沿用现有驱动、端口对和调制解调器——不再重复安装驱动或创建端口对，',
    '  也不重启调制解调器设备；只有缺失或异常时才安装/修复。',
    '• 早期媒体（183）的 SDP 方向是 a=sendonly 时，仍用 RFC 4733 telephone-event 发送连字符后的 DTMF 分机号',
    '  （只发电话事件，不向对端发送本机音频）。日志会写 sendonly early media, DTMF still sent ...。',
    '• 早期媒体拨号串 07623453409-703 的 INVITE 被叫号码是 07623453409，3 个 DTMF 数字 7、0、3 依次发送，',
    '  不会再拼成 07623453409703。',
    '',
    'v2.2.4 更新（修复 Windows 客户端 V.91 连接后反复重训练直至 NO CARRIER）',
    '------------------------------------------------------------------',
    '• 根因：Windows 客户端把两样会阻塞的事放进了 20 ms 采样主循环——实时状态文件（DMODEM_STATUS_FILE）',
    '  每 500 ms 同步 fopen/fwrite/fclose 一次；扬声器监听每帧对阻塞 UDP 套接字 sendto 一次。',
    '  文件被安全软件/面板读取拖住，或监听接收缓冲已满、面板没来得及收时，采样线程错过自己的 20 ms',
    '  时钟（LATE_NS 重排），RTP 时间戳落后于真实时间；对端 200 ms 抖动缓冲被抽干后补静音，V.91 命中',
    '  same >= MS(6) → retrain: no signal，重训练 INFO 落在静音窗口里解不出 → 10 s retrain timeout →',
    '  NO CARRIER（报错前恰在 +5.74 s）。服务器用的上游构建没有这两处本地改动，所以从未出现。',
    '• 修复：实时状态文件改由独立线程写入，采样循环只交接不含时间戳的快照；监听 UDP 套接字设为非阻塞，',
    '  sendto 不可能再挡住音频线程。其余行为与 v2.2.3 相同。',
    '',
    'v2.2.3 更新（修复按钮点不动：子控件消息必须交给控件自己的窗口过程）',
    '------------------------------------------------------------------',
    '• 修复 v2.2.1 起残留、v2.2.2 仍存在的“安装程序按钮点不动”：v2.2.1 为了让 Koffi 回调不重入，',
    '  把 DispatchMessageW 换成了对全部消息直接调用本程序的 windowProc。子控件（按钮、编辑框、',
    '  组合框等）的队列消息因此走进了 DefWindowProcW，而不是控件自己的窗口过程——真实鼠标点击',
    '  永远不会产生 BN_CLICKED，页面切不了、按钮也没反应（v2.2.2 的烟测用 BM_CLICK 直接向控件',
    '  SendMessage，绕过了消息循环，所以假通过）。现在主窗口消息仍走直接分派（保留捕获式拖动与',
    '  非重入），其它 hwnd 的消息交回 DispatchMessageW，由系统控件窗口过程处理。修复后已用真实',
    '  鼠标点击验证“开始安装 >”“上一步”“检查更新”可切换页面、进入“检查更新…”并恢复；键盘输入与 Tab 焦点也恢复。',
    '• 其它修复：教程临时 BMP 加载后立即删除；日志尾部按 readSync 实际读到的字节数解码；语言信号 “0”',
    '  不再被误判为英文；关闭系统代理开关时摘要显示“直连”；开发态 --modem-worker 自启动参数修正；',
    '  koffi 运行组件缓存改按内容哈希校验；worker 锁不再把“刚创建、尚未写入 pid”的空锁当成残留锁删掉。',
    '',
    'v2.2.2 更新（WinGUI 启动卡死修复与代码质量加固）',
    '----------------------------------------------',
    '• 修复 v2.2.1 回归：消息循环用 WaitMessage 阻塞时不会按需合成 WM_TIMER / WM_PAINT，导致启动后自动更新检查停在“检查更新…”且界面停止刷新。',
    '  现恢复阻塞式 GetMessageW 取消息，仍由 JS 直接分派并沿用捕获式拖动，不回到 DispatchMessageW 的 Koffi 重入路径；模态期间延迟弹窗不再空转。',
    '• 补齐扬声器监听 Winsock 清理、更新检查子进程退出清理与 NoNode PATH 多节点探测，修正 XP 管理员提示与重复文案。',
    '',
    'v2.2.1 更新（SIP 401 多算法 SHA-2 鉴权修复 / WinGUI 拖动卡死与崩溃修复）',
    '------------------------------------------------------------------',
    '• SIP 401/407 鉴权：服务器同时给出 SHA-256、SHA-512-256、MD5 等多条 WWW-Authenticate 时，',
    '  不再因不支持 SHA-512-256 而放弃整个质询；跳过不支持的算法，按最强支持算法（优先 SHA-256，',
    '  否则 MD5）计算 Digest 并带 Authorization 重发 INVITE / REGISTER / 其它请求，每个 realm 只发一条。',
    '• WinGUI 窗口：消息循环改为 PeekMessageW + JS 直接分派，标题栏拖动/缩放改为捕获式 SetWindowPos，',
    '  不再让 DefWindowProcW 在 Koffi 回调内启动嵌套模态循环；嵌套模态对话框延迟处理，避免卡死与崩溃。',
    '',
    'v2.2.0 更新（Windows XP SP2+ / Windows Vista SP2+ / 三个发行版本 / 自动语言）',
    '--------------------------------------------------------------------------',
    '• 三个发行版本（文件名精确为）：',
    '  · D-Modem-Setup-x64.exe —— x64，内置 Node Legacy v24.24.0 x64；Windows Vista SP2 及以上 x64（Vista SP2 / 7 / 8 / 8.1 / 10 / 11）。',
    '  · D-Modem-Setup-x86.exe —— x86，内置 Node Legacy v24.24.0 x86 + com0com 3.0.0.0 i386 CyberCircuits 签名包 + 重编 XP 兼容 koffi.node + 32 位 dmodemd.exe；Windows XP SP2 及以上 32 位 Windows。',
    '  · D-Modem-Setup-NoNode-x64.exe —— x64，不内置 Node.js 的原生启动器；Windows Vista SP2 及以上 x64，需要本机已有 Node.js 20.12 或更高版本（从 PATH、常见安装目录或 DMODEM_NODE_EXE 查找）。',
    '• Windows XP 默认没有 PowerShell：com2com 模式请先安装 Windows PowerShell 2.0（KB968930）。没有 PowerShell 时仍可用“本机 TCP”模式；',
    '  桌面快捷方式改用系统自带的 cscript.exe 创建；com2com / 网络路径探测不可用。',
    '• x86 版在 64 位 Windows（WOW64）上会拒绝运行并提示改用 x64 版本，避免把 i386 内核驱动装到 x64 系统。',
    '• Windows XP 上 com2com 用 setupc.exe install + update 安装 i386 驱动（没有 pnputil / DriverStore），安装时临时用 SuppressNewHWUI 抑制新硬件向导。',
    '• 语言：DMODEM_LANG → %LOCALAPPDATA%\\D-Modem\\ui-lang.txt → 系统语言（注册表 LCID / Intl）。中文系（含 zh-CN / zh-TW / zh-HK / zh-SG / zh-MO）→ 简体中文；其它语言 → 英文；检测不到 → 英文。',
    '• 64 位 Windows 8+ 的原有行为（除版本号与语言默认）不变。',
    '',
    'v2.1.1 更新（Node Legacy 保底引擎 / English / D-Modem-WinGUI）',
    '---------------------------------------------------------------',
    '• 产品名称统一为 D-Modem-WinGUI。安装向导和控制面板右上角新增“English / 中文”语言按钮，',
    '  写入 %LOCALAPPDATA%\\D-Modem\\ui-lang.txt；关闭重开窗口后生效。也可用 DMODEM_LANG=en/zh 环境变量临时指定。',
    '• 内置 JavaScript 引擎从 Node v26 换成 Node Legacy v24.24.0（x64，单文件 SEA，仍内嵌 Koffi、dmodemd 和 com2com）。',
    '  Node Legacy 是兼容较旧 Windows 的真实 Node.js 24 构建，不是 QuickWin 或兼容层；本程序仍需要 64 位 Windows。',
    '• 控制面板底部新增“JavaScript 启动方式”，显示内置 Node Legacy 与探测到的外部 Node.js / Bun 版本；',
    '  “检测外部 JS 引擎”可重新扫描。外部引擎只做只读展示，不会替换当前进程，也不会改变启动方式。',
    '• 系统要求（沿用 v2.2.0）：x64 版本要求 Windows Vista SP2+ x64；x86 版本要求 Windows XP SP2+ x86（之后的 32 位 Windows 也可）。',
    '  Windows XP / Vista / 7 的探测脚本降级为 PowerShell 2.0 兼容实现；不满足要求时安装向导会检查并拒绝。',
    '• English 界面覆盖安装向导、控制面板、更新提示和运行状态；长英文会自动缩小字号或改为更短的英文。',
    '',
    '网络路径开关（控制面板 → 网络路径，三个开关默认全部关闭 = 强制直连）',
    '------------------------------------------------------------------',
    '• 使用 Windows 系统代理服务器：打开后，D-Modem 才使用 Windows 的系统代理（映射到 D-Modem 原生的 SIP 出站代理 SIP_PROXY；',
    '  手动填写的“SIP 出站代理”作为后备）。D-Modem 的 SIP_PROXY 是 SIP 出站代理，Windows 的 HTTP/PAC 代理不能承载 SIP/RTP。',
    '• 允许 PPP / 拨号连接：打开后才允许 SIP/RTP 绑定到活动的 PPP / 拨号接口。',
    '• 允许 VPN 隧道：打开后才允许 SIP/RTP 绑定到活动的 VPN 接口。',
    '三个开关都关闭时：启动器把直连网卡的接口索引与本地地址交给 dmodemd。dmodemd 只在这些地址和回环上建立 SIP transport，',
    '并用 IP_UNICAST_IF / IPV6_UNICAST_IF 把 RTP/UDPTL/SPRT 的出站绑定到直连网卡——即使 Windows 默认路由被 PPP/拨号',
    '连接改掉，SIP/RTP 仍留在直连网卡上，不会因为拨号上网而让 SIP 断线。',
    '开启的路径不可用（没有活动的 VPN/PPP、Windows 代理未启用或只有 PAC 等）时，保存设置或启动会被拒绝并给出明确原因。',
    '开关保存在 config.env：NET_USE_SYSTEM_PROXY、NET_ALLOW_PPP、NET_ALLOW_VPN（yes/no）。控制面板显示当前实际生效的网络路径。',
    '',
    '连接速率（控制面板）',
    '--------------------',
    '定时刷新（每 0.7 秒）读取 dmodemd 的实时连接统计（与 ATI11 同源）：上行 tx / 下行 rx 载波速率（Kbps）、连接状态、',
    '对端服务器、当前调制/纠错/压缩协议，以及传真状态。未连接时显示“未连接 / 0 Kbps”。',
    '',
    '系统调制解调器（安装时自动绑定）',
    '--------------------------------',
    '安装器在 D-Modem 的对端虚拟串口上用 Windows 自带的“标准 56000 bps 调制解调器”驱动程序绑定系统调制解调器，',
    '设备名“D-Modem (com2com)”；初始化指令设为 ATX3，并关闭硬件流控（DCB fOutxCtsFlow=0、fRtsControl=ENABLE）。',
    '安装器会复验：设备管理器中出现、设备状态 OK、驱动为 56000 bps、Init 含 ATX3、DCB 的硬件流控为关闭。已有同名',
    '调制解调器时复用并重新配置，不会重复创建。',
    '如果因为权限、驱动、系统差异或当前环境限制无法自动完成绑定或配置，安装完成后会立即自动弹出“系统调制解调器设置教程”',
    '窗口，按 6 步手动设置：设备管理器 → 添加旧版硬件 → 选“标准 56000 bps 调制解调器”→ 选 D-Modem 的对端虚拟串口 →',
    '“高级”里初始化指令填 ATX3 → 取消“硬件流控制” → 用“诊断/查询调制解调器”验证。完成页的“调制解调器设置教程”按钮可重新打开它。',
    '',
    '传真（D-Modem 原生传真功能）',
    '----------------------------',
    'D-Modem 支持 Class 1 / 2 / 2.0 传真（由传真软件用 AT+FCLASS 切换）和 T.38；本配置的 T.38：SIP_T38=' + (c.sipT38 ? 'yes' : 'no') + '。',
    '（config.env 的 FAX_ENABLED 仅为旧版兼容字段，dmodemd 不读取它。）',
    'Windows 传真工具或第三方传真软件请选择调制解调器“D-Modem (com2com)”（绑定到对端 ' + (c.com2comPeerPort || '虚拟串口') + '）；',
    '也可以直接用该对端串口（例如 COM10）。先发 AT+FCLASS=? （应返回 0,1,2,2.0）和 AT+FCLASS=2.0，再用传真软件的发送命令。',
    '提示：若本机没有安装 Windows 传真组件，可使用支持 Windows 调制解调器的第三方传真软件（例如 efax 类工具）。',
    '',
    '配置与日志',
    '----------',
    '配置文件：' + CONFIG_BASENAME + '（与安装器、控制面板、启动器共用；格式 KEY=VALUE）',
    '运行日志：logs\\dmodemd.log（当前日志），logs\\dmodemd.log.1（上一份日志）',
    '安装记录：logs\\install.log',
    '实时连接统计：runtime\\live-status.json（dmodemd 写出的 DMODEM_STATUS_FILE）',
    '线路学习数据：%LOCALAPPDATA%\\dmodem\\data.' + (c.instanceName || 'dmodemts') + '（D-Modem 自动维护）',
    'com2com 状态：D-Modem 端点 ' + (c.dteAddress || '未分配') + '，调制解调器/终端端点 ' + (c.com2comPeerPort || '未分配'),
    '',
    '安全提醒',
    '--------',
    '配置文件中的 SIP_LOGIN 按 D-Modem 约定含明文 SIP 密码。控制面板不会回显已保存密码，日志在写入前会脱敏；',
    '请勿把 config.env 或日志文件发给不可信的人。建议为该电脑使用单独的 SIP 分机账号。',
    '本安装不写入注册表启动项、计划任务或“启动”文件夹，D-Modem 只会在你手动点击时启动。',
    '',
    '如果启动失败，请先查看控制面板中的日志。常见原因：SIP 服务器地址/端口或密码错误、',
    'SIP 端口被其他程序占用、注册服务器域名被解析到 IPv6（请在设置中改用 IPv4 地址）、网络路径不可用。',
    '',
    '当前配置摘要（不含用户名和密码）：',
    '  ' + publicSummary(c),
    '',
  ].join('\r\n');
}

export function buildReadmeEn(c: DModemConfig): string {
  return [
    'D-Modem-WinGUI ' + APP_VERSION_LABEL + ' - User Guide (English)',
    '============================================================',
    '',
    '1. Double-click the D-Modem icon on the Desktop to open the Control Panel.',
    '2. The panel shows status and the live log. Edit common settings and click Save settings.',
    '3. Click One-Click Start D-Modem. When the status says Running, SIP is registered and the modem is ready.',
    c.dteMode === 'com2com'
      ? '4. DTE mode: com2com virtual serial port. D-Modem opens ' + c.dteAddress + ' (DTE side); the Windows modem "D-Modem (com2com)" is bound to ' + c.com2comPeerPort + ' (peer side). Connect your terminal or dial-up program to ' + c.com2comPeerPort + '.'
      : '4. DTE mode: ' + (c.dteMode === 'tcp' ? 'local TCP at ' + c.dteAddress : 'existing COM port ' + c.dteAddress) + '. Connect your terminal, virtual machine or dial-up program to it.',
    '   In a terminal send ATX3 (disable dial-tone detection), then ATD<number>. A SIP line has no dial tone.',
    '   Example for V.32bis: AT+MS=132,0,4800,9600. For a TCP DTE, connect to 127.0.0.1:2323 by default.',
    '5. Stop D-Modem with Stop D-Modem in the panel. Closing the panel window does not stop a running modem.',
    '',
    'RS-232 DTE and system modem',
    '--------------------------',
    (process.arch === 'ia32' ? 'The default com2com driver (com0com 3.0.0.0 i386, CyberCircuits signed) creates a virtual null-modem pair.' : 'The default com2com driver (com0com 3.0.0.0, Microsoft WHCP signed) creates a virtual null-modem pair.'),
    'The files are in the com2com subfolder; do not disable Secure Boot or driver signature enforcement.',
    'During setup, D-Modem-WinGUI tries to bind the Windows standard 56000 bps modem driver to the peer port,',
    'with Init ATX3 and hardware flow control off. If automatic binding fails, the illustrated setup tutorial opens.',
    '',
    'Dialing: comma and hyphen pauses (DTMF extension numbers)',
    '-------------------------------------------------------',
    'A comma pauses 2 seconds and starts timing after 200 OK / ACK. A hyphen pauses 2 seconds and starts timing',
    'when 183 Session Progress (early media with SDP) is established; if there is no 183, it falls back to 200 OK.',
    '  ATD07623453409,0      after answer: wait 2 s, then send DTMF 0',
    '  ATD07623453409-0      after 183 early media: wait 2 s, then send DTMF 0',
    '  ATD07623453409-703    after 183: send DTMF 7, 0, 3; the INVITE callee is only 07623453409',
    'A hyphen in the dial string is a pause, not a formatting character; remove formatting hyphens from the number.',
    'Digits 0-9, *, # and A-D are sent as RFC 4733 telephone-events; the far end must negotiate telephone-event.',
    'In sendonly early media D-Modem still sends telephone-events (no local audio) when telephone-event was negotiated.',
    '',
    'Fax (native D-Modem)',
    '-------------------',
    'D-Modem supports Class 1 / 2 / 2.0 fax (the fax program selects it with AT+FCLASS) and T.38.',
    'T.38 is controlled by SIP_T38=' + (c.sipT38 ? 'yes' : 'no') + '. FAX_ENABLED is a legacy field and is not read by dmodemd.',
    'Use the D-Modem (com2com) modem, or the peer serial port (' + (c.com2comPeerPort || 'virtual port') + '), in your fax software.',
    'Try AT+FCLASS=? (expect 0,1,2,2.0) and AT+FCLASS=2.0 in a terminal to check support. TX/RX behavior depends on the fax software.',
    '',
    'Network path (Control Panel -> Network path)',
    '-------------------------------------------',
    'All three switches are off by default: forced direct connection on the LAN adapter only.',
    '  - Use the Windows system proxy server: maps the Windows fixed proxy to the native SIP outbound proxy.',
    '  - Allow PPP / dial-up connections: permits binding SIP/RTP to an active PPP/dial-up interface.',
    '  - Allow VPN tunnel: permits binding SIP/RTP to an active VPN interface.',
    'If an enabled path is unavailable (no active VPN/PPP, no fixed proxy, PAC only), saving or starting is refused with a reason.',
    'The panel shows the path that is actually in effect after startup.',
    '',
    'Speaker monitoring and live connection speed',
    '------------------------------------------',
    'Speaker monitoring is on by default. While off-hook (including 183 early media), the panel plays handshake audio:',
    'left channel = the other party, right channel = D-Modem audio. Uncheck it to mute immediately; no restart is needed.',
    'D-Modem DTMF tones are mixed into the right channel only as a local listening cue; the RTP sent to the peer is unchanged.',
    'The panel refreshes connection statistics every 0.7 s: tx uplink, rx downlink, connection state, peer server, modulation,',
    'error correction, compression and fax state. The data comes from the same live status as ATI11.',
    '',
    'JavaScript engine and supported systems',
    '---------------------------------------',
    'v2.2.0 ships three files. D-Modem-Setup-x64.exe and D-Modem-Setup-x86.exe are single-file SEAs whose',
    'built-in engine is Node Legacy v24.24.0 (BSD-3-Clause): https://github.com/Alex313031/node-legacy',
    'D-Modem-Setup-NoNode-x64.exe is a native x64 launcher with no bundled Node.js; it runs the same JavaScript',
    'from a user-supplied Node.js 20.12+ (found on PATH, in common install folders, or DMODEM_NODE_EXE).',
    'The Control Panel shows the engine in use and any external Node.js / Bun found on PATH or in common folders.',
    'Rescan engines only refreshes that display. External engines are never used to replace the running process.',
    'System requirements: x64 builds need Windows Vista SP2 or later x64; the x86 build needs Windows XP SP2 or',
    'later x86 (also later 32-bit Windows). The probes fall back to PowerShell 2.0 compatible WMI / registry',
    'implementations on XP, Vista and 7. The x86 build refuses to run on 64-bit Windows under WOW64.',
    '',
    'v2.2.4 changes (V.91 retrain loop / NO CARRIER after connect on the Windows client)',
    '------------------------------------------------------------------------------',
    '• Root cause: the Windows client put two blocking operations into the 20 ms sampling loop -',
    '  the live status file (DMODEM_STATUS_FILE) was rewritten with a synchronous fopen/fwrite/fclose',
    '  every 500 ms, and the speaker monitor did a blocking UDP sendto for every frame. When a scanner',
    '  or the panel holds the file up, or the monitor receive buffer is full, the sampling thread misses',
    '  its own 20 ms clock (LATE_NS resync) and the RTP timestamps fall behind real time; the peer\'s',
    '  200 ms jitter buffer runs dry and plays silence, V.91 sees same >= MS(6) -> retrain: no signal,',
    '  the retrain INFO falls into the silence and is not decoded -> retrain timeout (10 s) -> NO CARRIER',
    '  (the call always died about +5.74 s). The server runs the upstream build without these local',
    '  changes, which is why it never showed the problem.',
    '• Fixed: the live status file is now written by a thread of its own (the sampling loop only hands',
    '  over the snapshot, no timestamp), and the monitor UDP socket is non-blocking so sendto can never',
    '  hold up the audio thread. All other behaviour is the same as v2.2.3.',
    '',
    'v2.2.3 changes (real mouse clicks on controls work again)',
    '----------------------------------------------------------',
    '• Fixed the v2.2.1/v2.2.2 "buttons do not respond" bug. Since v2.2.1 every message was passed to',
    '  this window\'s own windowProc instead of DispatchMessageW, so queued messages for child controls',
    '  (buttons, edits, combo boxes) reached DefWindowProcW rather than the control window procedure:',
    '  a real mouse click never produced BN_CLICKED and no page could change. The v2.2.2 smoke test sent',
    '  BM_CLICK directly to the control with SendMessage, bypassing the message loop, so it passed falsely.',
    '  Main-window messages are still dispatched directly (capture-based drag, no Koffi reentrancy);',
    '  messages for any other hwnd go back to DispatchMessageW. Verified with real mouse clicks:',
    '  "Start install >", "Back" and "Check for updates" switch pages, enter and leave "Checking..."',
    '  as expected; keyboard input and Tab focus work again.',
    '• Other fixes: delete the tutorial temp BMP right after LoadImageW; decode only the bytes read by',
    '  readSync in the log tail; language signal "0" is no longer treated as English; the summary says',
    '  Direct when the system-proxy switch is off; dev-mode --modem-worker self-launch args; verify the',
    '  koffi runtime cache by content hash; do not treat a just-created empty worker lock as stale.',
    '',
    'v2.2.2 changes (WinGUI startup freeze fix and code-quality hardening)',
    '--------------------------------------------------------------------',
    '• Fixed the v2.2.1 regression where WaitMessage blocked the message loop without synthesizing',
    '  WM_TIMER / WM_PAINT, leaving the startup update check on "Checking for updates..." and the UI',
    '  unrefreshed. The loop uses blocking GetMessageW again with direct JS dispatch and capture-based',
    '  drag (never returning to DispatchMessageW Koffi reentrancy); deferred modal dialogs no longer spin.',
    '• Added Winsock cleanup for speaker monitoring, update-check child/temp-file cleanup, full PATH',
    '  Node.js candidate enumeration in the NoNode launcher, and corrected XP administrator wording.',
    '',
    'v2.2.1 changes (SIP 401 multi-algorithm SHA-2 auth / WinGUI drag hang and crash fix)',
    '------------------------------------------------------------------------------------------',
    '• SIP 401/407 authentication: when a server offers multiple WWW-Authenticate challenges',
    '  (SHA-256, SHA-512-256, MD5), unsupported algorithms are skipped instead of aborting the',
    '  whole challenge; the strongest supported algorithm (SHA-256, else MD5) is used to compute',
    '  the Digest and resend INVITE / REGISTER / other requests with a single Authorization per realm.',
    '• WinGUI window: the message loop uses PeekMessageW plus direct JS dispatch, and title-bar',
    '  move/size uses capture-based SetWindowPos instead of DefWindowProcW modal loops inside a',
    '  Koffi callback; nested modal dialogs are deferred to prevent hangs and crashes.',
    '',
    'v2.2.0 changes (Windows XP SP2+ / Windows Vista SP2+ / three distributions / automatic language)',
    '------------------------------------------------------------------------------------------------',
    '• Three distributions: D-Modem-Setup-x64.exe (x64, bundled Node Legacy, Windows Vista SP2+ x64),',
    '  D-Modem-Setup-x86.exe (x86, bundled Node Legacy, com0com 3.0.0.0 i386 CyberCircuits-signed payload,',
    '  XP-compatible koffi.node and 32-bit dmodemd.exe; Windows XP SP2+ 32-bit Windows), and',
    '  D-Modem-Setup-NoNode-x64.exe (x64 native launcher without a bundled Node.js; Windows Vista SP2+ x64',
    '  with Node.js 20.12 or newer installed - found on PATH, in the usual install folders or via DMODEM_NODE_EXE).',
    '• Windows XP has no PowerShell by default: com2com mode needs Windows PowerShell 2.0 (KB968930). Without it,',
    '  local TCP mode still works, the shortcut is created with cscript.exe, and com2com/network probes fail.',
    '• The x86 build refuses to run on 64-bit Windows (WOW64) and points to the x64 builds.',
    '• On Windows XP, com2com is installed with setupc.exe install + update (no pnputil / DriverStore);',
    '  SuppressNewHWUI is set temporarily while it runs.',
    '• Language: DMODEM_LANG -> %LOCALAPPDATA%\\D-Modem\\ui-lang.txt -> system language (registry LCID / Intl).',
    '  Chinese locales (zh-CN / zh-TW / zh-HK / zh-SG / zh-MO ...) -> Simplified Chinese; other languages -> English;',
    '  unknown -> English. Manual English / 中文 and DMODEM_LANG still take priority.',
    '',
    'Language',
    '--------',
    'Click English / 中文 in the top-right corner of the installer or Control Panel. The choice is stored in',
    '%LOCALAPPDATA%\\D-Modem\\ui-lang.txt and takes effect after reopening the window. Without a saved choice the',
    'Windows display language is used. DMODEM_LANG=en or zh overrides both for the current process.',
    '',
    'Version and automatic update check',
    '----------------------------------',
    'This version: ' + APP_VERSION_LABEL + '. Each start reads ' + UPDATE_INFO_URL + '.',
    'If a newer version is published, a dialog shows the version, release time and changelog and offers the download page.',
    'The Updates button checks manually. Update checks only notify and open the download page; they never install silently.',
    'Download the new D-Modem-Setup-x64.exe (or the x86 / NoNode x64 file for your system) and run it to update an existing installation.',
    '',
    'Configuration, logs and security',
    '--------------------------------',
    'Configuration: config.env (shared by D-Modem-WinGUI, the launcher and dmodemd; KEY=VALUE format).',
    'Logs: logs\\dmodemd.log, logs\\dmodemd.log.1, logs\\install.log, logs\\update-check.log.',
    'Live status: runtime\\live-status.json. Line-learning data: %LOCALAPPDATA%\\dmodem\\data.<instance>.',
    'SIP_LOGIN in config.env contains the SIP password in plain text. The panel does not display a saved password, and',
    'written logs are redacted. Do not share config.env or logs with untrusted people; use a dedicated SIP extension.',
    'The installer does not add startup entries, scheduled tasks or a Startup-folder shortcut. D-Modem runs only when started.',
    'If start fails, check the panel log first: SIP host/port/password, a busy SIP port, an IPv6-only server name, or an unavailable network path.',
    '',
    'Troubleshooting tips',
    '--------------------',
    'No sound: check the Windows output device, the Speaker monitoring checkbox and the monitoring line in the panel.',
    'DTMF not sent: confirm the peer negotiated telephone-event and use a half-width comma or hyphen as the pause.',
    'com2com state mismatch: re-run the installer; an existing healthy WHCP driver and COM pair are reused without reinstalling.',
    'Verification: type ATI in the terminal for modem information; the panel shows the real-time DTE and network state.',
    '',
  ].join('\r\n');
}

export interface DependencyReport {
  ok: boolean;
  items: DetectionItem[];
  config: DModemConfig;
  adjustments: string[];
  validationWarnings: ValidationIssue[];
}

function chooseAvailablePort(start: number, transport: 'tcp' | 'udp' | 'both', avoid: number[] = []): number | null {
  for (let port = start; port <= Math.min(65535, start + 100); port++) {
    if (avoid.includes(port)) continue;
    if (probePortSync(port, transport)) return port;
  }
  return null;
}

/** v2.2.0 支持范围见 winver.ts：x64 为 Windows Vista SP2+，x86 为 Windows XP SP2+ 及之后的 32 位 Windows。 */
function readSerialCommFromRegistry(): string[] {
  // Windows XP 没有 PowerShell 时的 COM 端口枚举：HKLM\HARDWARE\DEVICEMAP\SERIALCOMM。
  try {
    const r = spawnSync('reg.exe', ['query', 'HKLM\\HARDWARE\\DEVICEMAP\\SERIALCOMM'], { encoding: 'utf8', windowsHide: true, timeout: 8000 });
    if (r.status !== 0) return [];
    const out: string[] = [];
    for (const line of String(r.stdout || '').split(/\r?\n/)) {
      const m = /\s(COM\d+)\s*$/i.exec(line.trim());
      if (m) out.push(m[1].toUpperCase());
    }
    return Array.from(new Set(out));
  } catch { return []; }
}

function getSerialPortNames(): string[] {
  const r = runPowerShell('[System.IO.Ports.SerialPort]::GetPortNames()');
  if (r.ok) return r.stdout.split(/[\s,;]+/).map((x) => x.trim().toUpperCase()).filter((x) => /^COM\d+$/.test(x));
  return readSerialCommFromRegistry();
}


/** 读 Windows XP 的 CSDVersion（'Service Pack 3'）。读不到返回 ''。基于 reg.exe（XP 自带），不依赖 PowerShell。 */
let cachedCsdVersion: string | null = null;
export function readWindowsCsdVersion(): string {
  if (cachedCsdVersion !== null) return cachedCsdVersion;
  try {
    const r = spawnSync('reg.exe', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion', '/v', 'CSDVersion'], { encoding: 'utf8', windowsHide: true, timeout: 8000 });
    const m = /CSDVersion\s+REG_SZ\s+(.*)$/mi.exec(String(r.stdout || ''));
    cachedCsdVersion = m ? m[1].trim() : '';
  } catch { cachedCsdVersion = ''; }
  return cachedCsdVersion;
}

export function detectDependencies(inputCfg: DModemConfig, installDir: string): DependencyReport {
  const items: DetectionItem[] = [];
  const adjustments: string[] = [];
  const cfg: DModemConfig = { ...inputCfg, instanceName: makeInstanceName(path.resolve(installDir)) };
  const validationWarnings = validateConfig(cfg).filter((i) => !i.blocking);

  const release = os.release();
  const buildNumber = Number(release.split('.')[2] || '0');
  // v2.2.0：x64 → Windows Vista SP2+（6.0.6002+）；x86 → Windows XP SP2+（5.1.2600）及之后的 32 位 Windows。
  const arch = process.arch;
  const signerName = com2comExpectedSigner();
  const rel = parseWindowsRelease(release);
  const winOk = process.platform === 'win32' && windowsReleaseSupported(release, arch);
  if (!winOk) {
    const need = arch === 'ia32' ? '需要 Windows XP SP2 或更高版本（32 位 x86；当前 ' : '需要 Windows Vista SP2 或更高版本（x64；当前 ';
    const needEn = arch === 'ia32' ? 'Requires Windows XP SP2 or later (32-bit x86; currently ' : 'Requires Windows Vista SP2 or later (x64; currently ';
    items.push({ level: 'fail', title: t('Windows 版本', 'Windows version'), detail: t(need + release + '）。', needEn + release + ').') });
  } else {
    const osName = windowsReleaseName(release);
    items.push({ level: 'ok', title: t('Windows 版本', 'Windows version'), detail: t('Windows ', 'Windows ') + release + t('（', ' (') + osName + t('）', ')') });
  }
  if (arch === 'x64') items.push({ level: 'ok', title: t('处理器架构', 'Processor architecture'), detail: t('x64；dmodemd.exe 是 64 位原生程序。', 'x64; dmodemd.exe is a native 64-bit binary.') });
  else if (arch === 'ia32') {
    if (process.env.PROCESSOR_ARCHITEW6432) {
      items.push({ level: 'fail', title: t('处理器架构', 'Processor architecture'), detail: t('这是 32 位 x86 版本，但当前 Windows 是 64 位的（WOW64）。请改用 D-Modem-Setup-x64.exe 或 D-Modem-Setup-NoNode-x64.exe。', 'This is the 32-bit x86 build, but Windows is 64-bit (WOW64). Please use D-Modem-Setup-x64.exe or D-Modem-Setup-NoNode-x64.exe.') });
    } else items.push({ level: 'ok', title: t('处理器架构', 'Processor architecture'), detail: t('x86；dmodemd-x86.exe 是 32 位 XP 兼容程序（com0com i386 签名包）。', 'x86; dmodemd-x86.exe is a 32-bit XP-compatible binary (com0com i386 signed package).') });
  } else items.push({ level: 'fail', title: t('处理器架构', 'Processor architecture'), detail: t('不支持的处理器架构：', 'Unsupported processor architecture: ') + arch + t('。', '.') });

  // Windows XP 的 build 号都是 2600：还必须确认 Service Pack >= 2（注册表 CSDVersion）。
  if (process.platform === 'win32' && arch === 'ia32' && rel.major === 5 && rel.minor === 1) {
    const csd = readWindowsCsdVersion();
    if (windowsXpServicePackSupported(csd)) items.push({ level: 'ok', title: t('Windows XP 服务包', 'Windows XP Service Pack'), detail: t(csd + '（需要 Service Pack 2 或更高）', csd + ' (Service Pack 2 or later required)') });
    else items.push({ level: 'fail', title: t('Windows XP 服务包', 'Windows XP Service Pack'), detail: t('需要 Windows XP Service Pack 2 或更高版本（当前：', 'Requires Windows XP Service Pack 2 or later (currently: ') + (csd || t('未检测到 CSDVersion / 无 Service Pack', 'CSDVersion not detected / no Service Pack')) + t('）。', ').') });
  }

  const payloadHash = sha256Hex(embeddedDmodemd());
  if (payloadHash !== expectedDmodemdSha256()) items.push({ level: 'fail', title: 'D-Modem 主程序（内嵌）', detail: '安装器内嵌负载的 SHA-256 不匹配，文件可能损坏。请重新下载安装程序。' });

  // com2com 环境检测：结果会写入安装日志（logs\install.log）并由依赖检测页显示。
  const c2 = probeCom2Com();
  const c2Mode = cfg.dteMode === 'com2com';
  appendInstallLog(path.resolve(installDir), '[环境检测] Windows ' + release + '（build ' + buildNumber + '）' + process.arch + '；管理员=' + c2.isAdmin +
    '；Secure Boot=' + (c2.secureBoot === null ? '未知' : c2.secureBoot ? '开启' : '关闭') +
    '；HVCI=' + (c2.hvciRunning ? '运行中' : c2.hvciEnabled === true ? '已启用' : c2.hvciEnabled === false ? '关闭' : '未知') +
    '；com2com 驱动=' + (c2.whcpInstalled ? '已安装' : '未安装') + '；服务=' + (c2.driverState || '无') +
    '；com2com 端口=' + c2.ports.map((p) => p.port || p.friendlyName).join(',') + '；调制解调器绑定=' + c2.modemAttach.map((m) => m.attachedTo).join(',') +
    (c2.probeError ? '；探测错误=' + c2.probeError : ''));
  const xpOs = rel.major === 5;
  const adminWarn = xpOs
    ? t('当前进程不是管理员：Windows XP 没有 UAC，请以管理员账户重新运行安装器来安装 com2com 驱动。', 'This process is not administrator: Windows XP has no UAC; re-run the installer as an administrator account to install the com2com driver.')
    : t('当前进程不是管理员：安装 com2com 驱动时安装器会用 UAC 请求管理员权限，请选择“是”。取消或拒绝会导致 com2com 安装失败，且不会自动回退到普通模式。', 'This process is not administrator: the installer will request elevation via UAC when installing the com2com driver. Canceling or denying makes com2com installation fail without falling back to TCP mode.');
  items.push({ level: c2.isAdmin ? 'ok' : 'warn', title: t('管理员权限（com2com 安装）', 'Administrator privileges (com2com installation)'), detail: c2.isAdmin
    ? t('当前进程已有管理员权限，可直接安装 com2com 驱动。', 'This process already has administrator privileges and can install the com2com driver directly.')
    : (c2Mode ? adminWarn : t('当前进程不是管理员；本机 TCP 模式不需要管理员权限。', 'This process is not administrator; local TCP mode does not require administrator privileges.')) });
  items.push({ level: 'ok', title: 'Secure Boot', detail: c2.secureBoot === false
    ? t('未开启（或不受支持）。com2com 使用 ', 'Not enabled (or not supported). com2com uses the ') + signerName + t(' 签名的 com0com 3.0.0.0 驱动。', '-signed com0com 3.0.0.0 driver.')
    : c2.secureBoot === true
      ? t('已开启。com2com 使用 ', 'Enabled. com2com uses the ') + signerName + t(' 签名的 com0com 3.0.0.0 驱动', '-signed com0com 3.0.0.0 driver')
        + (arch === 'ia32' ? t('（Windows XP 不强制内核驱动签名）。', ' (Windows XP does not enforce kernel driver signing).') : t('，无需关闭 Secure Boot。', '; no need to disable Secure Boot.'))
      : t('未能读取 Secure Boot 状态（可能不支持 UEFI 或被系统策略限制）。', 'Could not read Secure Boot state (UEFI may be unsupported or blocked by system policy).') });
  items.push({ level: 'ok', title: '内存完整性 / HVCI', detail: (c2.hvciRunning || c2.hvciEnabled === true) ? ('已开启' + (c2.hvciRunning ? '并正在运行' : '') + '。com2com 方案不依赖关闭内存完整性，也不会修改该安全设置。') : ('未启用' + (c2.hvciEnabled === false ? '（Enabled=0）' : '（状态未能确认）') + '。无需关闭 Secure Boot，也无需禁用驱动签名强制。') });
  if (c2.probeError) items.push({ level: 'ok', title: 'com2com 环境探测', detail: '部分探测未成功：' + c2.probeError + '。安装器仍会尝试安装，失败时会显示原始错误。' });
  if (c2Mode) {
    if (c2.whcpInstalled) items.push({ level: 'ok', title: t('com2com 驱动', 'com2com driver'), detail: t('已检测到 ', 'Detected ') + (c2.whcpSigner || signerName) + t(' 签名的 com0com 3.0.0.0 驱动；服务状态：', '-signed com0com 3.0.0.0 driver; service status: ') + (c2.driverState || t('未加载', 'not loaded')) + t('。', '.') });
    else items.push({ level: 'ok', title: t('com2com 驱动', 'com2com driver'), detail: t('尚未安装。安装时会从安装器内嵌的 ', 'Not installed. Setup will install the com0com 3.0.0.0 driver from the embedded ') + signerName + t(' 签名包安装 com0com 3.0.0.0 驱动（需要管理员权限）。', '-signed package (administrator privileges required).') });
    items.push({ level: 'ok', title: t('驱动签名状态', 'Driver signature status'), detail: arch === 'ia32'
      ? (c2.whcpInstalled ? t('CyberCircuits 签名的 i386 目录文件（com0com.cat 被 com0com.inf / cncport.inf / comport.inf 共用）；Windows XP x86 不强制内核驱动签名。', 'CyberCircuits-signed i386 catalog (com0com.cat is shared by com0com.inf / cncport.inf / comport.inf); Windows XP x86 does not enforce kernel driver signing.') : t('待安装：使用 CyberCircuits 签名的 i386 目录文件 com0com.cat；Windows XP x86 不强制内核驱动签名。', 'To be installed: CyberCircuits-signed i386 catalog com0com.cat; Windows XP x86 does not enforce kernel driver signing.'))
      : (c2.whcpInstalled ? t('Microsoft Windows Hardware Compatibility Publisher（WHCP，目录签名有效）。', 'Microsoft Windows Hardware Compatibility Publisher (WHCP, valid catalog signature).') : t('待安装：将使用 Microsoft WHCP 签名的目录文件（com0com.cat / cncport.cat / comport.cat）；不会关闭 Secure Boot 或驱动签名强制。', 'To be installed: Microsoft WHCP-signed catalogs (com0com.cat / cncport.cat / comport.cat); Secure Boot and driver signature enforcement are not disabled.')) });
    const pair = pickCom2ComPair(c2.ports);
    if (pair) items.push({ level: 'ok', title: 'com2com 虚拟串口', detail: '已存在虚拟串口对 ' + pair.dte + ' ⇄ ' + pair.peer + '（将复用）。' });
    else items.push({ level: 'ok', title: 'com2com 虚拟串口', detail: '尚未创建。安装时用 com0com setupc 创建一对 COM# 虚拟串口（Windows 自动编号，不占用现有串口）。' });
    const peerForCheck = pair ? pair.peer : (cfg.com2comPeerPort || '').toUpperCase();
    const modemFound = peerForCheck ? findAttachedModem(c2, peerForCheck) : undefined;
    if (modemFound) items.push({ level: 'ok', title: '调制解调器识别', detail: '已存在绑定到 ' + modemFound.attachedTo + ' 的调制解调器设备“' + (modemFound.friendlyName || modemFound.driverDesc || 'D-Modem (com2com)') + '”；安装时会复用并重新校验（标准 56000 bps · ATX3 · 硬件流控关闭）。' });
    else items.push({ level: 'ok', title: '调制解调器识别', detail: '尚未注册。安装时会用 Windows 自带的“标准 56000 bps 调制解调器”驱动绑定到对端虚拟串口，设置 Init ATX3 并关闭硬件流控；失败时安装完成页会立即弹出图文教程。' });
  }

  // 网络路径（默认强制直连）与传真配置的说明项。
  try {
    const netProbe = probeNet(runPowerShell, 30000);
    const netPlan = planNetwork(cfg, netProbe);
    if (netPlan.ok) items.push({ level: 'ok', title: '网络路径', detail: '当前设置将生效：' + netPlan.detail });
    else items.push({ level: 'warn', title: '网络路径', detail: (netPlan.message || '网络路径不可用') + ' 安装仍可继续，但启动 D-Modem 前需先在控制面板把网络路径改为可用。' });
  } catch (err) {
    items.push({ level: 'warn', title: '网络路径', detail: '网络路径探测失败：' + errorMessage(err) + '。安装仍可继续。' });
  }
  if (cfg.sipT38) items.push({ level: 'ok', title: 'D-Modem 传真 T.38', detail: 'SIP_T38=yes：启用 T.38 传真；Class 1 / 2 / 2.0 由传真软件的 AT+FCLASS 切换（FAX_ENABLED 是旧版兼容字段，不参与启动）。安装后可用对端虚拟串口或“D-Modem (com2com)”调制解调器给传真软件使用。' });
  else items.push({ level: 'warn', title: 'D-Modem 传真 T.38', detail: 'SIP_T38=no：T.38 传真关闭（Class 1/2/2.0 仍可由传真软件用 AT+FCLASS 使用）。需要 T.38 时请在设置里勾选“允许 T.38 传真”。' });

  let dirOk = false;
  try {
    testDirectoryWritable(path.resolve(installDir));
    dirOk = true;
    items.push({ level: 'ok', title: '安装目录写入', detail: path.resolve(installDir) + ' 可写入，必要时会自动创建。' });
  } catch (err) {
    items.push({ level: 'fail', title: '安装目录写入', detail: '当前用户无法写入该目录（' + friendlyFsError(err) + '）。请返回上一步，改用默认目录或当前用户可写的其他目录；本安装器不会自动请求管理员权限。' });
  }

  const ps = runPowerShell('exit 0', 10000);
  if (ps.ok) {
    const psv = runPowerShell('$PSVersionTable.PSVersion.Major', 10000);
    const major = Number((psv.stdout || '').trim().split(/\r?\n/).pop());
    if (Number.isFinite(major) && major > 0 && major < 2) items.push({ level: 'warn', title: t('桌面快捷方式组件', 'Desktop shortcut component'), detail: t('检测到 Windows PowerShell ', 'Detected Windows PowerShell ') + major + t('.0。本版需要 Windows PowerShell 2.0+（Windows XP / Vista 可安装 KB968930）：探测与 com2com 自动安装会失败，快捷方式会改用 cscript.exe 创建。', '.0. This version requires Windows PowerShell 2.0+ (Windows XP / Vista: install KB968930): probes and automatic com2com installation will fail; the shortcut will be created with cscript.exe instead.') });
    else items.push({ level: 'ok', title: t('桌面快捷方式组件', 'Desktop shortcut component'), detail: t('Windows PowerShell 可用（', 'Windows PowerShell is available (') + (Number.isFinite(major) && major > 0 ? 'v' + major : '2.0+') + t('），将用于创建 D-Modem.lnk 与探测系统状态。', '); it will be used to create D-Modem.lnk and probe system state.') });
  } else items.push({ level: 'warn', title: t('桌面快捷方式组件', 'Desktop shortcut component'), detail: t('未检测到可用的 Windows PowerShell（Windows XP / Vista 需要 Windows PowerShell 2.0，KB968930）。桌面快捷方式会改用系统自带的 cscript.exe（VBScript）创建；但 com2com / 网络路径探测和自动绑定调制解调器需要 PowerShell 2.0，没有它时这些步骤会失败并给出手动设置教程。', 'No usable Windows PowerShell detected (Windows XP / Vista need Windows PowerShell 2.0, KB968930). The desktop shortcut will be created with the built-in cscript.exe (VBScript); however com2com / network path probes and automatic modem binding need PowerShell 2.0 and will fail with a manual setup tutorial.') });

  try {
    const desktop = getDesktopDir();
    testDirectoryWritable(desktop);
    items.push({ level: 'ok', title: '桌面快捷方式', detail: desktop + ' 可写入，将创建 D-Modem.lnk。' });
  } catch (err) {
    items.push({ level: 'fail', title: '桌面快捷方式', detail: '当前用户的桌面目录不可写（' + friendlyFsError(err) + '）。请确认桌面路径存在、未被重定向到只读位置，或联系管理员开放桌面写入权限。' });
  }

  if (cfg.dteMode === 'com') {
    const ports = getSerialPortNames();
    if (ports.includes(cfg.dteAddress.trim().toUpperCase())) {
      items.push({ level: 'ok', title: 'DTE 串口', detail: cfg.dteAddress.trim().toUpperCase() + ' 已在系统中登记。D-Modem 将直接打开这个串口。' });
    } else if (!ports.length) {
      items.push({ level: 'fail', title: 'DTE 串口', detail: '选择了 COM 模式，但系统没有可用的串口设备。请安装 com0com 虚拟串口或连接串口设备；普通用户建议返回上一步改用“本机 TCP”，无需额外驱动。' });
    } else {
      items.push({ level: 'fail', title: 'DTE 串口', detail: '找不到 ' + cfg.dteAddress.trim() + '。系统当前可见：' + ports.join('、') + '。请返回上一步改选已有端口，或改用“本机 TCP”。' });
    }
  }

  if (dirOk) {
    // 自动挑选本地 SIP 端口时要避开本机 DTE 的 TCP 端口（否则两者会撞车）。
    const reserved: number[] = [];
    if (cfg.dteMode === 'tcp') {
      const m = /^([^:\s]+):(\d+)$/.exec(cfg.dteAddress.trim());
      if (m) reserved.push(Number(m[2]));
    }
    let sipFree = probePortSync(cfg.sipPort, 'both');
    if (!sipFree) {
      const old = cfg.sipPort;
      const next = chooseAvailablePort(old + 1, 'both', reserved);
      if (next !== null) {
        cfg.sipPort = next;
        adjustments.push('本地 SIP 端口 ' + old + ' 已被占用，已自动改用空闲端口 ' + next + '。');
        sipFree = true;
        items.push({ level: 'ok', title: '本地 SIP 端口', detail: old + ' 不可用，已自动改用空闲端口 ' + next + '；新值已写回设置页。' });
      } else {
        items.push({ level: 'fail', title: '本地 SIP 端口', detail: old + ' 及其后 100 个端口都被占用。请返回上一步手动填写一个空闲端口（1024–65535），并检查是否有其他 SIP 软件在运行。' });
      }
    } else {
      items.push({ level: 'ok', title: '本地 SIP 端口', detail: cfg.sipPort + '（TCP/UDP）当前可用。' });
    }

    if (cfg.dteMode === 'tcp') {
      const m = /^([^:\s]+):(\d+)$/.exec(cfg.dteAddress.trim());
      if (m) {
        const host = m[1];
        const old = Number(m[2]);
        if (!probePortSync(old, 'tcp')) {
          let next: number | null = null;
          for (let p = old + 1; p <= Math.min(65535, old + 100); p++) {
            if (p === cfg.sipPort) continue;
            if (probePortSync(p, 'tcp')) { next = p; break; }
          }
          if (next !== null) {
            cfg.dteAddress = host + ':' + next;
            adjustments.push('本机 DTE TCP 端口 ' + old + ' 已被占用，已自动改用 ' + next + '。');
            items.push({ level: 'ok', title: '本机 DTE（TCP）端口', detail: old + ' 不可用，已自动改用空闲端口 ' + next + '；终端软件请连接 ' + cfg.dteAddress + '。' });
          } else {
            items.push({ level: 'fail', title: '本机 DTE（TCP）端口', detail: old + ' 及其后 100 个端口都被占用。请返回上一步把 DTE 地址改成其他空闲端口。' });
          }
        } else if (old === cfg.sipPort) {
          items.push({ level: 'fail', title: '本机 DTE（TCP）端口', detail: 'DTE 端口不能和本地 SIP 端口相同（同为 ' + old + '）。请返回上一步修改。' });
        } else {
          items.push({ level: 'ok', title: '本机 DTE（TCP）端口', detail: cfg.dteAddress.trim() + ' 当前可用；无需驱动。' });
        }
      }
    }
  }

  if (adjustments.length) items.push({ level: 'warn', title: '已自动处理', detail: adjustments.join(' ') });

  try { appendInstallLog(path.resolve(installDir), '[环境检测结果] ' + items.map((i) => (i.level === 'ok' ? '通过：' : i.level === 'warn' ? '注意：' : '需处理：') + i.title + ' — ' + i.detail).join(' ｜ ')); } catch { /* 日志失败不影响检测 */ }

  return { ok: items.every((i) => i.level !== 'fail'), items, config: cfg, adjustments, validationWarnings };
}

export function formatDependencyReport(report: DependencyReport): string {
  const lines = report.items.map((i) => (i.level === 'ok' ? '[通过] ' : i.level === 'warn' ? '[已处理] ' : '[需处理] ') + i.title + '：' + i.detail);
  return lines.join('\r\n');
}

export function stateSummary(state: RuntimeState | null, cfgHash?: string | null): { label: string; detail: string; running: boolean; pendingRestart: boolean } {
  if (!state || state.status === 'stopped' || state.status === 'error') {
    if (state && state.status === 'error') return { label: '启动失败', detail: state.message || 'D-Modem 未在运行', running: false, pendingRestart: false };
    return { label: '已停止', detail: state?.message || '尚未启动，点击“一键启动 D-Modem”即可开始。', running: false, pendingRestart: false };
  }
  const active = isStateActive(state);
  if (!active) return { label: '已停止', detail: '上一次运行已结束，点击“一键启动 D-Modem”可再次启动。', running: false, pendingRestart: false };
  if (state.status === 'starting') return { label: '正在启动…', detail: '正在等待 D-Modem 启动并读取配置。', running: false, pendingRestart: false };
  if (state.status === 'stopping') return { label: '正在停止…', detail: '正在等待 D-Modem 退出。', running: true, pendingRestart: false };
  const pending = !!cfgHash && !!state.configHash && state.configHash !== cfgHash;
  return { label: pending ? '运行中（配置待生效）' : '运行中', detail: pending ? '设置已更改，D-Modem 需要重启后才会使用新配置。点击“重启 D-Modem”。' : 'D-Modem 已启动；日志会自动刷新。', running: true, pendingRestart: pending };
}


// 运行时注入：com2com 模块使用 core 的日志、配置与 PowerShell 执行器（避免模块初始化时的循环依赖取值）。
initCom2ComCore({ appendInstallLog, loadConfig, saveConfig, runPowerShell });
