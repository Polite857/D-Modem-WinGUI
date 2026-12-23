/**
 * 界面语言与英文翻译。
 * 语言选择顺序：DMODEM_LANG 环境变量 → %LOCALAPPDATA%\\D-Modem\\ui-lang.txt → Windows 界面语言。
 * 英文译文以中文原文为键（见 i18n-catalog.ts）；找不到精确译文时，用已翻译片段做最长匹配替换。
 * 中文模式也会把“安装器/安装程序/安装向导”统一显示为产品名 D-Modem-WinGUI。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { EN_CATALOG } from './i18n-catalog';

export type UiLang = 'zh' | 'en';
let currentLang: UiLang = 'zh';

export function normalizeLang(raw: unknown): UiLang | null {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'en' || s.startsWith('en-') || s.startsWith('en_')) return 'en';
  if (s === 'zh' || s.startsWith('zh-') || s.startsWith('zh_')) return 'zh';
  return null;
}

export function uiLangFilePath(): string {
  const base = process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || '', 'AppData', 'Local');
  return path.join(base, 'D-Modem', 'ui-lang.txt');
}

export function detectUiLang(): UiLang {
  const fromEnv = normalizeLang(process.env.DMODEM_LANG);
  if (fromEnv) return fromEnv;
  try {
    const p = uiLangFilePath();
    if (existsSync(p)) { const l = normalizeLang(readFileSync(p, 'utf8')); if (l) return l; }
  } catch { /* 读取失败时继续检测系统语言 */ }
  try {
    const loc = Intl.DateTimeFormat().resolvedOptions().locale || '';
    const fromIntl = normalizeLang(loc);
    if (fromIntl) return fromIntl;
    // 只支持中文和英文：其他语种的 Windows（de-DE、ja-JP...）默认回退到英文，
    // 而不是落到中文。空 locale 才按原来的中文默认。
    if (loc.trim()) return 'en';
  } catch { /* ignore */ }
  return 'zh';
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
