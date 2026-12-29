import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { APP_VERSION, APP_VERSION_LABEL } from './version';
import { appSelfLaunchArgs } from './runtime';

export { APP_VERSION, APP_VERSION_LABEL };

/** 60008 下载站公开目录里的更新元数据（该路径免登录、可直接下载）。 */
export const UPDATE_INFO_URL = 'https://sip.newageos.top:60008/download/dmodem.json';
export const UPDATE_DOWNLOAD_URL = 'https://sip.newageos.top:60008/download/D-Modem-Setup-x64.exe';
export const UPDATE_CHECK_TIMEOUT_MS = 12000;
export const UPDATE_CHECK_OVERALL_TIMEOUT_MS = 20000;
export const UPDATE_MAX_BYTES = 512 * 1024;

export interface DownloadArtifact {
  id: string;
  file: string;
  url: string;
  size: number | null;
  sha256: string | null;
  requirements?: string;
}

export interface UpdateInfo {
  version: string;
  releaseDate: string;
  changelog: string[];
  downloadUrl: string;
  sha256: string | null;
  size: number | null;
  /** v2.2.0：可选的多产物清单（x64 / x86 / x64-nonode）；旧的单 downloadUrl 仍为主下载。 */
  downloads?: DownloadArtifact[];
}

export interface UpdateCheckResult {
  ok: boolean;
  checkedAt: string;
  sourceUrl: string;
  currentVersion: string;
  info?: UpdateInfo;
  updateAvailable?: boolean;
  error?: string;
}

class UpdateInfoError extends Error {
  constructor(message: string) { super(message); this.name = 'UpdateInfoError'; }
}

/** 解析 '2.0.3' / 'v2.0.3' / '2.0.3.1' 这类数字版本号为各段数字；无效返回 null。 */
export function versionParts(raw: unknown): number[] | null {
  if (typeof raw !== 'string') return null;
  const m = /^[vV]?\s*(\d+(?:\.\d+){0,3})$/.exec(raw.trim());
  if (!m) return null;
  const parts = m[1].split('.').map((x) => Number(x));
  if (parts.some((n) => !Number.isSafeInteger(n) || n < 0)) return null;
  return parts;
}

export function normalizeVersion(raw: unknown): string | null {
  const parts = versionParts(raw);
  return parts ? parts.join('.') : null;
}

/** 数字逐段比较：返回 >0 表示 a 比 b 新，<0 表示更旧，0 表示相同。 */
export function compareVersions(a: string, b: string): number {
  const pa = versionParts(a);
  const pb = versionParts(b);
  if (!pa || !pb) throw new Error('版本号格式无效（示例：2.0.3）');
  const n = Math.max(pa.length, pb.length, 4);
  for (let i = 0; i < n; i++) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

export function isUpdateAvailable(latestVersion: string, currentVersion: string = APP_VERSION): boolean {
  try { return compareVersions(latestVersion, currentVersion) > 0; } catch { return false; }
}

const RELEASE_DATE_RE = /^(19|20)\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])[ T]([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;

function defaultDownloadUrl(sourceUrl: string): string {
  try { return new URL('D-Modem-Setup-x64.exe', sourceUrl).toString(); } catch { return UPDATE_DOWNLOAD_URL; }
}

/** 解析并校验 dmodem.json 文本。任何字段问题都抛出可直接展示的中文错误。 */
export function parseUpdateInfo(text: string, sourceUrl: string = UPDATE_INFO_URL): UpdateInfo {
  let raw: any;
  try { raw = JSON.parse(String(text).replace(/^\uFEFF/, '')); } catch { throw new UpdateInfoError('更新信息不是有效的 JSON。'); }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new UpdateInfoError('更新信息的格式不正确（应为 JSON 对象）。');
  const version = normalizeVersion(raw.version);
  if (!version) throw new UpdateInfoError('更新信息缺少有效的 version（版本号，例如 "2.0.3"）。');
  const dateRaw = typeof raw.releaseDate === 'string' ? raw.releaseDate.trim() : '';
  if (!RELEASE_DATE_RE.test(dateRaw)) throw new UpdateInfoError('更新信息缺少有效的 releaseDate（发布时间，格式 YYYY-MM-DD HH:mm）。');
  const releaseDate = dateRaw.replace('T', ' ');
  const rawLog = raw.changelog;
  let items: string[];
  if (typeof rawLog === 'string') items = rawLog.split(/\r?\n/);
  else if (Array.isArray(rawLog) && rawLog.every((x) => typeof x === 'string')) items = rawLog as string[];
  else throw new UpdateInfoError('更新信息缺少 changelog（更新日志，字符串数组或按行分隔的字符串）。');
  const changelog = items.map((s) => s.trim().replace(/^[-*•·]\s*/, '')).filter(Boolean)
    .slice(0, 40).map((s) => (s.length > 500 ? s.slice(0, 497) + '…' : s));
  let downloadUrl = defaultDownloadUrl(sourceUrl);
  if (typeof raw.downloadUrl === 'string' && raw.downloadUrl.trim()) {
    try {
      const u = new URL(raw.downloadUrl.trim(), sourceUrl);
      if (u.protocol === 'https:' || u.protocol === 'http:') downloadUrl = u.toString();
    } catch { /* 忽略无效的可选字段，继续用默认下载地址 */ }
  }
  const sha256 = typeof raw.sha256 === 'string' && /^[0-9a-fA-F]{64}$/.test(raw.sha256.trim()) ? raw.sha256.trim().toLowerCase() : null;
  const size = typeof raw.size === 'number' && Number.isInteger(raw.size) && raw.size > 0 ? raw.size : null;
  let downloads: DownloadArtifact[] | undefined;
  if (Array.isArray(raw.downloads)) {
    downloads = [];
    for (const d of raw.downloads) {
      if (!d || typeof d !== 'object') continue;
      const file = typeof d.file === 'string' ? d.file.trim() : '';
      if (!file) continue;
      let url = defaultDownloadUrl(sourceUrl);
      if (typeof d.url === 'string' && d.url.trim()) {
        try { const u = new URL(d.url.trim(), sourceUrl); if (u.protocol === 'https:' || u.protocol === 'http:') url = u.toString(); } catch { /* use default */ }
      }
      const dsize = typeof d.size === 'number' && Number.isInteger(d.size) && d.size > 0 ? d.size : null;
      const dsha = typeof d.sha256 === 'string' && /^[0-9a-fA-F]{64}$/.test(d.sha256.trim()) ? d.sha256.trim().toLowerCase() : null;
      downloads.push({ id: typeof d.id === 'string' ? d.id : file, file, url, size: dsize, sha256: dsha, requirements: typeof d.requirements === 'string' ? d.requirements : '' });
    }
    if (!downloads.length) downloads = undefined;
  }
  return downloads ? { version, releaseDate, changelog, downloadUrl, sha256, size, downloads } : { version, releaseDate, changelog, downloadUrl, sha256, size };
}

function clip(text: string, max: number): string {
  const oneLine = String(text).replace(/[\r\n\t]+/g, ' ').trim();
  return oneLine.length > max ? oneLine.slice(0, max - 1) + '…' : oneLine;
}

function describeError(err: unknown): string {
  if (err instanceof UpdateInfoError) return err.message;
  if (!(err instanceof Error)) return clip(String(err), 300);
  const anyErr = err as Error & { cause?: any; code?: string };
  if (err.name === 'TimeoutError' || err.name === 'AbortError') return '连接更新服务器超时，请检查网络后重试。';
  const cause = anyErr.cause;
  const code = (cause && (cause.code || cause.name)) || anyErr.code || '';
  const detail = (cause && cause.message) || err.message || String(err);
  return clip('无法连接更新服务器' + (code ? '（' + code + '）' : '') + '：' + detail, 300);
}

/** 从 60008 下载站读取 dmodem.json，并与当前版本比较。绝不抛出：失败也以 ok:false 返回。 */
export async function checkForUpdates(sourceUrl: string = UPDATE_INFO_URL, options: { timeoutMs?: number; currentVersion?: string } = {}): Promise<UpdateCheckResult> {
  const checkedAt = new Date().toISOString();
  const currentVersion = options.currentVersion ?? APP_VERSION;
  const base = { checkedAt, sourceUrl, currentVersion };
  try {
    const timeoutMs = options.timeoutMs ?? UPDATE_CHECK_TIMEOUT_MS;
    const res = await fetch(sourceUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: 'application/json', 'Cache-Control': 'no-cache', 'User-Agent': 'D-Modem-Installer/' + APP_VERSION },
    });
    if (!res.ok) throw new UpdateInfoError('更新服务器返回 HTTP ' + res.status + '。');
    // 先看声明长度，再按实际字节数检查（text.length 是 JavaScript 字符数，不是字节数）。
    const declared = Number(res.headers.get('content-length') || '');
    if (Number.isFinite(declared) && declared > UPDATE_MAX_BYTES) throw new UpdateInfoError('更新信息文件过大，已拒绝解析。');
    const body = Buffer.from(await res.arrayBuffer());
    if (body.length > UPDATE_MAX_BYTES) throw new UpdateInfoError('更新信息文件过大，已拒绝解析。');
    const text = body.toString('utf8');
    const info = parseUpdateInfo(text, sourceUrl);
    return { ...base, ok: true, info, updateAvailable: compareVersions(info.version, currentVersion) > 0 };
  } catch (err) {
    return { ...base, ok: false, error: describeError(err) };
  }
}

function dialogChangelogLines(info: UpdateInfo): string[] {
  const lines: string[] = [];
  let used = 0;
  for (const item of info.changelog) {
    const s = '• ' + clip(item, 180);
    if (used + s.length > 1200) { lines.push('…（更新日志较长，完整内容见 dmodem.json）'); break; }
    lines.push(s); used += s.length;
  }
  if (!lines.length) lines.push('（无更新日志）');
  return lines;
}

export function buildUpdateAvailableText(info: UpdateInfo): string {
  return [
    '发现 D-Modem 新版本！',
    '',
    '当前版本：' + APP_VERSION_LABEL,
    '最新版本：v' + info.version,
    '发布时间：' + info.releaseDate,
    '',
    '更新日志：',
    ...dialogChangelogLines(info),
    '',
    '请下载新版安装器并运行安装来完成更新。',
    '下载地址：' + info.downloadUrl,
    ...(info.downloads && info.downloads.length ? ['', '本版下载版本：', ...info.downloads.map((d) => '• ' + d.file + (d.requirements ? '（' + d.requirements + '）' : '') + '\n  ' + d.url)] : []),
    '',
    '是否打开下载页面？',
  ].join('\n');
}

export function buildUpToDateText(info: UpdateInfo): string {
  return [
    '当前已是最新版本。',
    '',
    '当前版本：' + APP_VERSION_LABEL,
    '服务器最新版本：v' + info.version,
    '发布时间：' + info.releaseDate,
    '',
    '更新日志：',
    ...dialogChangelogLines(info),
  ].join('\n');
}

/** 在浏览器中打开下载页面（仅允许 http/https；PowerShell 负责按用户默认浏览器打开）。 */
export function openUrlInBrowser(url: string): boolean {
  if (!/^https?:\/\/[^\s'"<>\\]+$/i.test(url)) return false;
  try {
    const q = url.replace(/'/g, "''");
    const child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', "Start-Process -FilePath '" + q + "'"], { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => { /* 打开失败时由调用方显示手动下载地址 */ });
    child.unref();
    return true;
  } catch { return false; }
}

/** 更新检查结果的一行 JSON 日志（不影响 UI；目录会自动创建）。 */
export function appendUpdateLog(logFile: string, result: UpdateCheckResult, manual: boolean): void {
  try {
    mkdirSync(path.dirname(logFile), { recursive: true });
    appendFileSync(logFile, JSON.stringify({
      at: new Date().toISOString(), manual, ok: result.ok, currentVersion: result.currentVersion,
      latestVersion: result.info ? result.info.version : null, updateAvailable: result.updateAvailable === true,
      error: result.error || null,
    }) + '\n', 'utf8');
  } catch { /* 日志失败不影响更新检查 */ }
}

/** GUI 用：计算子进程、超时兜底，并用 WM_TIMER 轮询结果文件，全程不阻塞 Win32 消息循环。 */
export class UpdateCheckRunner {
  private outFile: string | null = null;
  private manual = false;
  private startedAt = 0;
  private child: ReturnType<typeof spawn> | null = null;

  get busy(): boolean { return this.outFile !== null; }

  /** 发起一次检查；返回 false 表示连检查子进程都没有启动成功。 */
  request(manual: boolean): boolean {
    if (this.outFile) { if (manual) this.manual = true; return true; }
    const out = path.join(os.tmpdir(), 'dmodem-update-' + process.pid + '-' + Date.now() + '.json');
    try { rmSync(out, { force: true }); } catch { /* ignore */ }
    let child: ReturnType<typeof spawn>;
    try {
      // NoNode 启动器模式下 process.execPath 是 node.exe；要启动应用自己（启动器）。
      const launch = appSelfLaunchArgs(['--check-update', out, updateInfoUrl()]);
      child = spawn(launch.exe, launch.args, { windowsHide: true, stdio: 'ignore' });
      child.on('error', () => { /* 子进程失败时由超时分支给出错误 */ });
      child.unref();
    } catch { return false; }
    this.outFile = out; this.manual = manual; this.startedAt = Date.now(); this.child = child;
    return true;
  }

  /** 窗口销毁时终止仍在运行的检查子进程并清理临时结果文件。 */
  dispose(): void {
    if (this.child) { try { this.child.kill(); } catch { /* ignore */ } this.child = null; }
    if (this.outFile) { try { rmSync(this.outFile, { force: true }); } catch { /* ignore */ } this.outFile = null; }
    this.manual = false;
  }

  /** 每 ~250ms 由 WM_TIMER 调用；有结果或已超时时返回一次，其余时候返回 null。 */
  poll(): { result: UpdateCheckResult; manual: boolean } | null {
    if (!this.outFile) return null;
    const f = this.outFile;
    if (existsSync(f)) {
      let result: UpdateCheckResult | null = null;
      try {
        const parsed = JSON.parse(readFileSync(f, 'utf8'));
        if (parsed && typeof parsed === 'object' && typeof parsed.ok === 'boolean') result = parsed as UpdateCheckResult;
      } catch { /* 结果损坏，按失败处理 */ }
      try { rmSync(f, { force: true }); } catch { /* ignore */ }
      if (!result) result = { ok: false, checkedAt: new Date().toISOString(), sourceUrl: updateInfoUrl(), currentVersion: APP_VERSION, error: '更新检查返回了无法识别的结果。' };
      const manual = this.manual;
      this.outFile = null; this.manual = false; this.child = null;
      return { result, manual };
    }
    if (Date.now() - this.startedAt > UPDATE_CHECK_OVERALL_TIMEOUT_MS) {
      try { this.child?.kill(); } catch { /* ignore */ }
      try { rmSync(f, { force: true }); } catch { /* ignore */ }
      const manual = this.manual;
      this.outFile = null; this.manual = false; this.child = null;
      return { result: { ok: false, checkedAt: new Date().toISOString(), sourceUrl: updateInfoUrl(), currentVersion: APP_VERSION, error: '检查更新超时，请检查网络连接后重试。' }, manual };
    }
    return null;
  }
}

export function updateInfoUrl(): string {
  const v = (process.env.DMODEM_UPDATE_URL || '').trim();
  return v || UPDATE_INFO_URL;
}

/** 子进程入口：`D-Modem.exe --check-update <out.json> [url]`。把结果原子写到 out.json。 */
export async function runCheckUpdateCli(outFile: string, sourceUrlArg?: string): Promise<number> {
  const sourceUrl = (sourceUrlArg || '').trim() || updateInfoUrl();
  const result = await checkForUpdates(sourceUrl);
  const json = JSON.stringify(result, null, 2);
  if (outFile && outFile !== '-') {
    try {
      const tmp = outFile + '.tmp';
      writeFileSync(tmp, json, 'utf8');
      renameSync(tmp, outFile);
    } catch { try { writeFileSync(outFile, json, 'utf8'); } catch { /* ignore */ } }
  } else {
    process.stdout.write(json + '\n');
  }
  return result.ok ? 0 : 2;
}
