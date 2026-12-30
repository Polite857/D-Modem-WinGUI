/**
 * 界面语言与英文翻译。
 * 语言选择顺序：DMODEM_LANG 环境变量 → %LOCALAPPDATA%\\D-Modem\\ui-lang.txt → Windows 界面语言。
 * 英文译文以中文原文为键（见 i18n-catalog.ts）；找不到精确译文时，用已翻译片段做最长匹配替换。
 * 中文模式也会把“安装器/安装程序/安装向导”统一显示为产品名 D-Modem-WinGUI。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import * as path from 'node:path';
import { EN_CATALOG } from './i18n-catalog';

export type UiLang = 'zh' | 'en';
// main() 第一件事就是 initUiLang()（系统语言检测失败/空值默认英文）；此处初值只影响单测直接 import 时未初始化的状态。
let currentLang: UiLang = 'zh';

export function normalizeLang(raw: unknown): UiLang | null {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'en' || s.startsWith('en-') || s.startsWith('en_')) return 'en';
  if (s === 'zh' || s.startsWith('zh-') || s.startsWith('zh_')) return 'zh';
  return null;
}

/** 系统语言（BCP-47 区域名）归类：中文系 → zh（简体中文界面），其它任何非空语言 → en；空值 → null。 */
export function langFromLocale(raw: unknown): UiLang | null {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'zh' || s.startsWith('zh-') || s.startsWith('zh_')) return 'zh';
  return 'en';
}

/**
 * Win32 LCID / LANGID（十进制数字，或注册表里的十六进制字符串，如 '00000804'）归类：
 * 中文主语言 ID 为 0x04 → zh（覆盖 zh-CN 2052、zh-TW 1028、zh-HK 3076、zh-SG 4100、zh-MO 5124）；
 * 其它非零语言 → en；0/空 → null。字符串同时兼容十进制（'2052'）与注册表十六进制（'00000804'）。
 */
export function langFromLcid(raw: unknown): UiLang | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    return (Math.trunc(raw) & 0x3ff) === 4 ? 'zh' : 'en';
  }
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (/^(0x)?[0-9a-f]+$/i.test(s)) {
    const hex = parseInt(s.replace(/^0x/i, ''), 16);
    const dec = /^[0-9]+$/.test(s) ? parseInt(s, 10) : NaN;
    if ((hex & 0x3ff) === 4 || (Number.isFinite(dec) && (dec & 0x3ff) === 4)) return 'zh';
    return (hex > 0 || (Number.isFinite(dec) && dec > 0)) ? 'en' : null;
  }
  return langFromLocale(s);
}

function classifySystemSignal(sig: unknown): UiLang | null {
  if (typeof sig === 'number') return langFromLcid(sig);
  const s = String(sig ?? '').trim();
  if (!s) return null;
  if (/^(0x)?[0-9a-f]+$/i.test(s) && s.length <= 8) return langFromLcid(s);
  return langFromLocale(s);
}

/** 纯函数：按 DMODEM_LANG → ui-lang.txt → 系统语言信号 的优先级决定界面语言；无法获取时默认英文。 */
export function resolveUiLang(sources: { env?: unknown; file?: unknown; system?: unknown[] }): UiLang {
  const fromEnv = normalizeLang(sources.env);
  if (fromEnv) return fromEnv;
  const fromFile = normalizeLang(sources.file);
  if (fromFile) return fromFile;
  for (const sig of sources.system ?? []) {
    const l = classifySystemSignal(sig);
    if (l === 'zh') return 'zh';
  }
  return 'en';
}

function regQueryLocaleValue(key: string, value: string): string {
  try {
    const r = spawnSync('reg.exe', ['query', key, '/v', value], { encoding: 'utf8', windowsHide: true, timeout: 3000 });
    if (r.status !== 0) return '';
    for (const line of String(r.stdout || '').split(/\r?\n/)) {
      const m = /^\s*(\S+)\s+REG_SZ\s+(.+?)\s*$/.exec(line);
      if (m && m[1].toLowerCase() === value.toLowerCase()) return m[2].trim();
    }
  } catch { /* ignore */ }
  return '';
}

function readRegistryLocaleSignals(): string[] {
  const out: string[] = [];
  const loc = regQueryLocaleValue('HKCU\\Control Panel\\International', 'Locale');
  if (loc) out.push(loc);
  const install = regQueryLocaleValue('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Nls\\Language', 'InstallLanguage');
  if (install) out.push(install);
  const def = regQueryLocaleValue('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Nls\\Language', 'Default');
  if (def) out.push(def);
  return out;
}

export function uiLangFilePath(): string {
  const base = process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || '', 'AppData', 'Local');
  return path.join(base, 'D-Modem', 'ui-lang.txt');
}

let systemLangSignalsCache: unknown[] | null = null;

/** Windows XP 友好的系统语言信号：注册表 Locale / InstallLanguage / Default，再回退 Intl。 */
export function collectSystemLangSignals(): unknown[] {
  if (systemLangSignalsCache) return systemLangSignalsCache;
  const out: unknown[] = [];
  if (process.platform === 'win32') out.push(...readRegistryLocaleSignals());
  try { const loc = Intl.DateTimeFormat().resolvedOptions().locale || ''; if (loc) out.push(loc); } catch { /* Intl 可能不可用 */ }
  systemLangSignalsCache = out;
  return out;
}

/** 测试用：清空系统语言信号缓存（例如模拟另一台机器）。 */
export function resetSystemLangSignalsCache(): void { systemLangSignalsCache = null; }

export function detectUiLang(): UiLang {
  let fileRaw: string | undefined;
  try { const p = uiLangFilePath(); if (existsSync(p)) fileRaw = readFileSync(p, 'utf8'); } catch { /* 读取失败时继续检测系统语言 */ }
  return resolveUiLang({ env: process.env.DMODEM_LANG, file: fileRaw, system: collectSystemLangSignals() });
}

/** 在创建窗口前调用一次。priority 可强制覆盖（测试用）。返回最终语言。 */
export function initUiLang(priority?: UiLang): UiLang {
  currentLang = priority ?? detectUiLang();
  return currentLang;
}

export function setUiLang(lang: UiLang): void { currentLang = lang; }
export function getUiLang(): UiLang { return currentLang; }
export function isEnglishUi(): boolean { return currentLang === 'en'; }

/** 把界面里的旧产品称呼统一成 D-Modem-WinGUI。中文模式也生效。 */
export function renameProduct(text: string): string {
  return text
    .replace(/D-Modem\s*安装(?:器|程序|向导)/g, 'D-Modem-WinGUI')
    .replace(/安装(?:器|程序|向导)/g, 'D-Modem-WinGUI');
}

/** 写用户选择的界面语言；返回路径。下次启动（安装向导或控制面板）生效。 */
export function persistUiLang(lang: UiLang): void {
  const p = uiLangFilePath();
  try { mkdirSync(path.dirname(p), { recursive: true }); writeFileSync(p, lang + '\n', 'utf8'); } catch { /* ignore */ }
}

let keyBuckets: Map<string, Array<[string, string]>> | null = null;
const compositeCache = new Map<string, string>();

function buildKeys(): Map<string, Array<[string, string]>> {
  const map = new Map<string, Array<[string, string]>>();
  const all: Array<[string, string]> = [];
  for (const k of Object.keys(EN_CATALOG)) {
    if (!k) continue;
    all.push([k, EN_CATALOG[k]]);
  }
  all.sort((a, b) => b[0].length - a[0].length);
  for (const entry of all) {
    const first = entry[0][0];
    const arr = map.get(first);
    if (arr) arr.push(entry); else map.set(first, [entry]);
  }
  return map;
}

/** 英文输出里把残留的全角标点规范成半角；中文标题/适配器名称等汉字内容保持原样。 */
function normalizeEnglishPunctuation(s: string): string {
  return s
    .replace(/：/g, ': ')
    .replace(/，/g, ', ')
    .replace(/；/g, '; ')
    .replace(/（/g, ' (')
    .replace(/）/g, ')')
    .replace(/【/g, ' [')
    .replace(/】/g, ']')
    .replace(/。/g, '. ')
    .replace(/！/g, '! ')
    .replace(/？/g, '? ')
    .replace(/[ \t]+([,.;:!?])/g, '$1');
}

/** 中文原文边界有空白（一般是拼接变量前的空格）而英文译文没有时，补回同样的空白。
 *  例如目录清单里被机翻去掉尾空格的 "Winsock 错误 "，避免拼成 "Winsock error10048"。 */
function keepBoundarySpace(key: string, value: string): string {
  let v = value;
  if (/\s$/.test(key) && !/\s$/.test(v)) v += key[key.length - 1];
  if (/^\s/.test(key) && !/^\s/.test(v)) v = key[0] + v;
  // 中文全角冒号转成英文冒号时，译文目录里有些条目漏了后面的空格（作为拼接前缀会粘字）。
  if (key.endsWith('：') && v.endsWith(':') && !v.endsWith(': ')) v += ' ';
  return v;
}

/** 英文模式：精确匹配；否则对字符串片段做最长匹配替换（中文或英文开头的键都能匹配）。 */
export function translate(text: string): string {
  if (!text) return text;
  const renamed = renameProduct(text);
  if (currentLang !== 'en') return renamed;
  const exact = EN_CATALOG[renamed];
  if (exact !== undefined) return normalizeEnglishPunctuation(keepBoundarySpace(renamed, exact));
  const cached = compositeCache.get(renamed);
  if (cached !== undefined) return cached;
  let buckets = keyBuckets;
  if (buckets === null) { buckets = buildKeys(); keyBuckets = buckets; }
  let out = '';
  let i = 0;
  while (i < renamed.length) {
    const bucket = buckets.get(renamed[i]);
    let matched: [string, string] | null = null;
    if (bucket) { for (const entry of bucket) { if (renamed.startsWith(entry[0], i)) { matched = entry; break; } } }
    if (matched) { out += keepBoundarySpace(matched[0], matched[1]); i += matched[0].length; }
    else { out += renamed[i]; i++; }
  }
  out = normalizeEnglishPunctuation(out);
  if (compositeCache.size < 4000) compositeCache.set(renamed, out);
  return out;
}

/** 显式双语：英文模式用 en，中文模式（及未提供 en 时）用 zh。 */
export function t(zh: string, en?: string): string {
  if (currentLang === 'en') return en !== undefined ? en : translate(zh);
  return zh;
}
