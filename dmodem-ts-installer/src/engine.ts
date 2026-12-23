/**
 * JavaScript 引擎信息：当前正在运行的“内置引擎”，以及本机检测到的外部 Node.js / Bun。
 * 只做只读检测与展示，不会用外部引擎替换正在运行的进程。
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as path from 'node:path';

/** 内置保底引擎（Node Legacy v24.24.0，支持 Windows XP+ 的 Node.js 第三方构建）的版本。 */
export const NODE_LEGACY_VERSION = '24.24.0';

export type BundledEngineId = 'node-legacy' | 'node';

export interface BundledEngineInfo {
  id: BundledEngineId;
  name: string;
  version: string;
  arch: string;
  /** 是否为 Node Legacy 保底引擎。 */
  legacy: boolean;
  /** 例如 'Node Legacy v24.24.0 (x64)' */
  label: string;
}

export function bundledEngineInfo(): BundledEngineInfo {
  const version = String(process.versions.node || '');
  const legacy = version === NODE_LEGACY_VERSION;
  const name = legacy ? 'Node Legacy' : 'Node.js';
  const arch = String(process.arch || 'x64');
  return { id: legacy ? 'node-legacy' : 'node', name, version, arch, legacy, label: name + ' v' + version + ' (' + arch + ')' };
}

export interface ExternalEngine {
  name: 'Node.js' | 'Bun';
  version: string;
  exePath: string;
}

function versionOf(exe: string): string | null {
  try {
    const out = execFileSync(exe, ['--version'], { timeout: 3000, windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const v = String(out).trim().split(/\r?\n/)[0].trim();
    return v || null;
  } catch { return null; }
}

let externalCache: ExternalEngine[] | null = null;
let externalCacheAt = 0;

/** 检测本机 PATH 与常见安装目录中的 Node.js / Bun（不修改任何配置，不启动它们作为引擎）。 */
export function detectExternalEngines(force = false): ExternalEngine[] {
  const now = Date.now();
  if (!force && externalCache !== null && now - externalCacheAt < 60000) return externalCache;
  const candidates: Array<{ exe: string; name: 'Node.js' | 'Bun' }> = [];
  const add = (exe: string, name: 'Node.js' | 'Bun') => {
    if (!exe) return;
    const resolved = path.resolve(exe);
    if (resolved.toLowerCase() === path.resolve(process.execPath).toLowerCase()) return;
    if (candidates.some((c) => c.exe.toLowerCase() === resolved.toLowerCase())) return;
    candidates.push({ exe: resolved, name });
  };
  const pathDirs = String(process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const d of pathDirs) { add(path.join(d, 'node.exe'), 'Node.js'); add(path.join(d, 'bun.exe'), 'Bun'); }
  for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs') : '']) {
    if (!base) continue;
    add(path.join(base, 'nodejs', 'node.exe'), 'Node.js');
    add(path.join(base, 'bun', 'bun.exe'), 'Bun');
  }
  const out: ExternalEngine[] = [];
  for (const c of candidates) {
    if (!existsSync(c.exe)) continue;
    const version = versionOf(c.exe);
    if (!version) continue;
    out.push({ name: c.name, version: /^v/i.test(version) ? 'v' + version.slice(1) : 'v' + version, exePath: c.exe });
    if (out.length >= 6) break;
  }
  externalCache = out; externalCacheAt = now;
  return out;
}

export function resetExternalEngineCache(): void { externalCache = null; externalCacheAt = 0; }
