import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

let i18n;
before(async () => {
  await build({ entryPoints: ['src/i18n.ts'], bundle: true, platform: 'node', format: 'cjs', target: 'node24', outfile: 'out/test-i18n.cjs', logLevel: 'silent' });
  i18n = createRequire(import.meta.url)('../out/test-i18n.cjs');
});
after(() => i18n?.setUiLang('zh'));

test('产品名称统一：旧称呼显示为 D-Modem-WinGUI，中文模式也生效', () => {
  i18n.setUiLang('zh');
  assert.equal(i18n.translate('D-Modem 安装器'), 'D-Modem-WinGUI');
  assert.equal(i18n.translate('D-Modem 安装向导'), 'D-Modem-WinGUI');
  assert.equal(i18n.translate('D-Modem 安装程序'), 'D-Modem-WinGUI');
  assert.equal(i18n.translate('安装器'), 'D-Modem-WinGUI');
});

test('英文精确翻译和动态文本片段替换', () => {
  i18n.setUiLang('en');
  assert.equal(i18n.translate('D-Modem 控制面板'), 'D-Modem Control Panel');
  assert.equal(i18n.translate('D-Modem 控制面板 v2.2.0'), 'D-Modem Control Panel v2.2.0');
  assert.equal(i18n.translate('状态：'), 'Status: ');
  assert.equal(i18n.translate('状态：运行中'), 'Status: Running');
  assert.equal(i18n.translate('D-Modem 已启动并正在运行。'), 'D-Modem has started and is running.');
  assert.equal(i18n.translate('D-Modem 安装向导 v2.2.0'), 'D-Modem-WinGUI v2.2.0');
  assert.equal(i18n.translate('D-Modem 控制面板（D-Modem 控制面板）'), 'D-Modem Control Panel (D-Modem Control Panel)');
  assert.ok(i18n.translate('C:\\Users\\X\\Desktop 可写入，将创建 D-Modem.lnk。').includes('Desktop is writable; D-Modem.lnk will be created.'));
});

test('英文短语与产品名不会拼出重复名称', () => {
  i18n.setUiLang('en');
  assert.equal(i18n.t('中文', 'English'), 'English');
  i18n.setUiLang('zh');
  assert.equal(i18n.t('中文', 'English'), '中文');
  i18n.setUiLang('en');
  assert.ok(!i18n.translate('安装器会复制文件、写入共享配置、校验主程序并创建桌面 D-Modem 图标。\n若安全软件询问，请允许创建快捷方式或放行安装程序。').includes('D-Modem D-Modem'));
});

test('英文片段拼接保留边界空格，变量不会被粘到单词上', () => {
  i18n.setUiLang('en');
  const err = i18n.translate('无法创建监听套接字（Winsock 错误 ' + 10048 + '）。');
  assert.ok(err.includes('Winsock error 10048'), err);
  const path = i18n.translate('当前实际生效的网络路径：尚未启动 → 启动后将生效：' + '直连 · Ethernet');
  assert.ok(path.includes('startup: Direct'), path);
});

test('语言识别接受 zh/en 与区域变体，其他值返回 null', () => {
  assert.equal(i18n.normalizeLang('en'), 'en');
  assert.equal(i18n.normalizeLang('en-US'), 'en');
  assert.equal(i18n.normalizeLang('zh_CN'), 'zh');
  assert.equal(i18n.normalizeLang('fr-FR'), null);
  assert.equal(i18n.normalizeLang(''), null);
});

test('语言选择写入 ui-lang.txt，DMODEM_LANG 环境变量优先', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'dmodem-i18n-'));
  const oldLocal = process.env.LOCALAPPDATA;
  const oldLang = process.env.DMODEM_LANG;
  try {
    process.env.LOCALAPPDATA = dir;
    delete process.env.DMODEM_LANG;
    i18n.persistUiLang('en');
    assert.equal(path.dirname(i18n.uiLangFilePath()), path.join(dir, 'D-Modem'));
    assert.equal(readFileSync(i18n.uiLangFilePath(), 'utf8').trim(), 'en');
    assert.equal(i18n.initUiLang(), 'en');
    process.env.DMODEM_LANG = 'zh-CN';
    assert.equal(i18n.initUiLang(), 'zh');
  } finally {
    delete process.env.DMODEM_LANG;
    if (oldLang !== undefined) process.env.DMODEM_LANG = oldLang;
    if (oldLocal === undefined) delete process.env.LOCALAPPDATA; else process.env.LOCALAPPDATA = oldLocal;
    rmSync(dir, { recursive: true, force: true });
    i18n.setUiLang('zh');
  }
});

test('生成的英文目录覆盖全部条目且不含未翻译中文', () => {
  const src = readFileSync(new URL('../src/i18n-catalog.ts', import.meta.url), 'utf8');
  const marker = 'export const EN_CATALOG: Record<string, string> = ';
  const a = src.indexOf(marker) + marker.length;
  const cat = JSON.parse(src.slice(a, src.lastIndexOf(';')));
  assert.ok(Object.keys(cat).length >= 844);
  for (const [k, v] of Object.entries(cat)) {
    assert.equal(typeof v, 'string', k);
    assert.equal(/[\u3400-\u9fff]/.test(v), false, 'still Chinese: ' + k);
    assert.equal(v.includes('D-Modem D-Modem-WinGUI'), false, 'duplicated name: ' + k);
  }
});

test('系统语言（BCP-47）归类：中文系 → zh，其它非空 → en，空值 → null', () => {
  for (const loc of ['zh-CN', 'zh-TW', 'zh-HK', 'zh-SG', 'zh-MO', 'zh_Hans_CN', 'zh-Hant', 'zh']) assert.equal(i18n.langFromLocale(loc), 'zh', loc);
  for (const loc of ['en-US', 'en-GB', 'fr-FR', 'de-DE', 'ja-JP', 'ko-KR', 'ru-RU', 'es-ES']) assert.equal(i18n.langFromLocale(loc), 'en', loc);
  assert.equal(i18n.langFromLocale(''), null);
  assert.equal(i18n.langFromLocale(null), null);
  assert.equal(i18n.langFromLocale(undefined), null);
});

test('LCID / LANGID：中文主语言 ID 0x04 → zh；其它非零 → en；0/空 → null', () => {
  for (const lcid of [2052, 1028, 3076, 4100, 5124]) assert.equal(i18n.langFromLcid(lcid), 'zh', String(lcid));
  for (const lcid of [1033, 1031, 1041, 1036, 1040]) assert.equal(i18n.langFromLcid(lcid), 'en', String(lcid));
  assert.equal(i18n.langFromLcid(0), null);
  assert.equal(i18n.langFromLcid(''), null);
  assert.equal(i18n.langFromLcid('00000804'), 'zh');
  assert.equal(i18n.langFromLcid('00000409'), 'en');
  assert.equal(i18n.langFromLcid('zh-CN'), 'zh');
  assert.equal(i18n.langFromLcid('en-US'), 'en');
});

test('决定顺序 DMODEM_LANG → ui-lang.txt → 系统语言；非中文默认英文、空值默认英文', () => {
  assert.equal(i18n.resolveUiLang({ env: 'zh', file: 'en', system: ['en-US'] }), 'zh');
  assert.equal(i18n.resolveUiLang({ env: 'en', file: 'zh', system: ['zh-CN'] }), 'en');
  assert.equal(i18n.resolveUiLang({ env: '', file: 'zh', system: ['en-US'] }), 'zh');
  assert.equal(i18n.resolveUiLang({ env: '', file: 'en', system: ['zh-CN'] }), 'en');
  assert.equal(i18n.resolveUiLang({ env: 'fr-FR', file: '', system: ['zh-CN'] }), 'zh');
  for (const s of ['zh-CN', 'zh-TW', 'zh-HK', 'zh-SG', 'zh-MO', 2052, 1028, 3076, 4100, 5124]) assert.equal(i18n.resolveUiLang({ system: [s] }), 'zh', String(s));
  for (const s of ['en-US', 'fr-FR', 'de-DE', 'ja-JP', 1033, 1031, 1041]) assert.equal(i18n.resolveUiLang({ system: [s] }), 'en', String(s));
  assert.equal(i18n.resolveUiLang({ system: [] }), 'en');
  assert.equal(i18n.resolveUiLang({ system: ['', null, undefined] }), 'en');
  assert.equal(i18n.resolveUiLang({ system: [1033, 'zh-CN'] }), 'zh');
  assert.equal(i18n.resolveUiLang({}), 'en');
});

test('detectUiLang 在宿主系统上返回合法值；DMODEM_LANG 仍最优先', () => {
  const oldLang = process.env.DMODEM_LANG;
  const oldLocal = process.env.LOCALAPPDATA;
  try {
    process.env.LOCALAPPDATA = path.join(tmpdir(), 'dmodem-i18n-empty-' + Date.now());
    process.env.DMODEM_LANG = 'en';
    assert.equal(i18n.initUiLang(), 'en');
    process.env.DMODEM_LANG = 'zh-CN';
    assert.equal(i18n.initUiLang(), 'zh');
    delete process.env.DMODEM_LANG;
    const auto = i18n.initUiLang();
    assert.ok(auto === 'zh' || auto === 'en');
  } finally {
    if (oldLang === undefined) delete process.env.DMODEM_LANG; else process.env.DMODEM_LANG = oldLang;
    if (oldLocal === undefined) delete process.env.LOCALAPPDATA; else process.env.LOCALAPPDATA = oldLocal;
    i18n.setUiLang('zh');
  }
});
