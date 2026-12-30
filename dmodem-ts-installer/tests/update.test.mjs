import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

let upd;
before(async () => {
  await build({ entryPoints: ['src/update.ts'], bundle: true, platform: 'node', format: 'cjs', target: 'node26', outfile: 'out/test-update.cjs', logLevel: 'silent' });
  const require = createRequire(import.meta.url);
  upd = require('../out/test-update.cjs');
});

function goodMeta(overrides = {}) {
  return {
    version: '2.1.0',
    releaseDate: '2026-12-21 09:30',
    changelog: ['新增自动更新检查', '修复一个小问题'],
    downloadUrl: 'D-Modem-Setup-x64.exe',
    sha256: 'A'.repeat(64),
    size: 107000000,
    ...overrides,
  };
}

async function withServer(handler, fn) {
  const srv = createServer(handler);
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + srv.address().port;
  try { return await fn(base); }
  finally {
    if (typeof srv.closeAllConnections === 'function') srv.closeAllConnections();
    await new Promise((resolve) => srv.close(resolve));
  }
}

test('当前版本为 v2.2.3，默认更新信息地址是 60008 下载站 dmodem.json', () => {
  assert.equal(upd.APP_VERSION, '2.2.3');
  assert.equal(upd.APP_VERSION_LABEL, 'v2.2.3');
  assert.equal(upd.UPDATE_INFO_URL, 'https://sip.newageos.top:60008/download/dmodem.json');
  assert.equal(upd.UPDATE_DOWNLOAD_URL, 'https://sip.newageos.top:60008/download/D-Modem-Setup-x64.exe');
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.version, '2.2.3');
});

test('版本号比较按数字逐段进行：2.0.10 比 2.0.9 新，v 前缀可用', () => {
  assert.equal(upd.normalizeVersion('v2.0.3'), '2.0.3');
  assert.deepEqual(upd.versionParts('2.0.10'), [2, 0, 10]);
  assert.ok(upd.compareVersions('2.0.10', '2.0.9') > 0);
  assert.ok(upd.compareVersions('2.0.3', '2.0.3.0') === 0);
  assert.ok(upd.compareVersions('v2.1', '2.0.99') > 0);
  assert.equal(upd.isUpdateAvailable('2.0.3'), false);
  assert.equal(upd.isUpdateAvailable('2.1.1'), false);
  assert.equal(upd.isUpdateAvailable('2.1.2'), false);
  assert.equal(upd.isUpdateAvailable('2.2.0'), false);
  assert.equal(upd.isUpdateAvailable('2.2.1'), false);
  assert.equal(upd.isUpdateAvailable('2.2.3'), false);
  assert.equal(upd.isUpdateAvailable('2.2.4'), true);
  assert.equal(upd.isUpdateAvailable('2.0.4', '2.0.3'), true);
  assert.equal(upd.isUpdateAvailable('2.0.3', '1.9.9'), true);
  assert.equal(upd.normalizeVersion('banana'), null);
  assert.equal(upd.normalizeVersion(203), null);
  assert.throws(() => upd.compareVersions('x', '2.0.3'), /版本号格式无效/);
});

test('dmodem.json 解析：版本、精确到分钟的发布时间、更新日志、下载地址', () => {
  const info = upd.parseUpdateInfo(JSON.stringify(goodMeta({ version: 'v2.1.0', releaseDate: '2026-12-21T09:30' })), 'https://example.test/download/dmodem.json');
  assert.equal(info.version, '2.1.0');
  assert.equal(info.releaseDate, '2026-12-21 09:30');
  assert.deepEqual(info.changelog, ['新增自动更新检查', '修复一个小问题']);
  assert.equal(info.downloadUrl, 'https://example.test/download/D-Modem-Setup-x64.exe');
  assert.equal(info.sha256, 'a'.repeat(64));
  assert.equal(info.size, 107000000);

  // 省略 downloadUrl 时，默认指向与 dmodem.json 同目录的 D-Modem-Setup-x64.exe。
  const noUrl = goodMeta(); delete noUrl.downloadUrl;
  assert.equal(upd.parseUpdateInfo(JSON.stringify(noUrl), 'https://example.test/download/dmodem.json').downloadUrl, 'https://example.test/download/D-Modem-Setup-x64.exe');
  // changelog 也接受按行分隔的字符串，并去掉行首的项目符号。
  const textLog = upd.parseUpdateInfo(JSON.stringify(goodMeta({ changelog: '- 第一项\n* 第二项\n\n• 第三项' })));
  assert.deepEqual(textLog.changelog, ['第一项', '第二项', '第三项']);
});

test('dmodem.json 缺字段或格式错误时给出可展示的中文错误', () => {
  assert.throws(() => upd.parseUpdateInfo('{oops'), /不是有效的 JSON/);
  assert.throws(() => upd.parseUpdateInfo(JSON.stringify(goodMeta({ version: '2.0.x' }))), /version/);
  assert.throws(() => upd.parseUpdateInfo(JSON.stringify(goodMeta({ releaseDate: '2026-12-21' }))), /releaseDate/);
  assert.throws(() => upd.parseUpdateInfo(JSON.stringify(goodMeta({ releaseDate: '2026-12-21 9:30' }))), /releaseDate/);
  assert.throws(() => upd.parseUpdateInfo(JSON.stringify(goodMeta({ changelog: 5 }))), /changelog/);
  const noVersion = goodMeta(); delete noVersion.version;
  assert.throws(() => upd.parseUpdateInfo(JSON.stringify(noVersion)), /version/);
});

test('更新弹窗文本包含当前/最新版本、发布时间和更新日志；无更新文本也说明已是最新', () => {
  const info = upd.parseUpdateInfo(JSON.stringify(goodMeta()));
  const available = upd.buildUpdateAvailableText(info);
  assert.ok(available.includes('当前版本：v2.2.3'));
  assert.ok(available.includes('最新版本：v2.1.0'));
  assert.ok(available.includes('发布时间：2026-12-21 09:30'));
  assert.ok(available.includes('• 新增自动更新检查'));
  assert.ok(available.includes('是否打开下载页面？'));
  assert.ok(available.includes('https://sip.newageos.top:60008/download/D-Modem-Setup-x64.exe'));
  const latest = upd.buildUpToDateText(info);
  assert.ok(latest.includes('当前已是最新版本'));
  assert.ok(latest.includes('服务器最新版本：v2.1.0'));
  assert.ok(latest.includes('发布时间：2026-12-21 09:30'));
});

test('checkForUpdates: 读到更高版本时 updateAvailable=true（本地 HTTP 服务器）', async () => {
  await withServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(goodMeta({ version: '2.2.4' })));
  }, async (base) => {
    const url = base + '/download/dmodem.json';
    const r = await upd.checkForUpdates(url);
    assert.equal(r.ok, true);
    assert.equal(r.currentVersion, '2.2.3');
    assert.equal(r.sourceUrl, url);
    assert.equal(r.info.version, '2.2.4');
    assert.equal(r.updateAvailable, true);
    assert.ok(!Number.isNaN(Date.parse(r.checkedAt)));
  });
});

test('checkForUpdates: 相同/更低版本不算更新；302 跳转会被跟随', async () => {
  await withServer((req, res) => {
    if (req.url.startsWith('/start')) { res.writeHead(302, { Location: '/download/dmodem.json' }); res.end(); return; }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(goodMeta({ version: req.url.includes('lower') ? '2.0.3' : '2.1.0' })));
  }, async (base) => {
    const same = await upd.checkForUpdates(base + '/start/dmodem.json');
    assert.equal(same.ok, true);
    assert.equal(same.info.version, '2.1.0');
    assert.equal(same.updateAvailable, false);
    const lower = await upd.checkForUpdates(base + '/download/lower.json');
    assert.equal(lower.ok, true);
    assert.equal(lower.updateAvailable, false);
    assert.equal(lower.info.version, '2.0.3');
  });
});

test('checkForUpdates: HTTP 错误、非 JSON、超时都返回 ok:false 与可展示原因', async () => {
  await withServer((req, res) => {
    if (req.url === '/404') { res.writeHead(404); res.end('not found'); return; }
    if (req.url === '/bad') { res.writeHead(200); res.end('<html>oops</html>'); return; }
    if (req.url === '/slow') { setTimeout(() => { try { res.writeHead(200); res.end('{}'); } catch { /* ignore */ } }, 1000); return; }
    res.writeHead(500); res.end('err');
  }, async (base) => {
    const a = await upd.checkForUpdates(base + '/404');
    assert.equal(a.ok, false); assert.match(a.error, /HTTP 404/);
    const b = await upd.checkForUpdates(base + '/bad');
    assert.equal(b.ok, false); assert.match(b.error, /不是有效的 JSON/);
    const c = await upd.checkForUpdates(base + '/slow', { timeoutMs: 150 });
    assert.equal(c.ok, false); assert.match(c.error, /超时/);
    const d = await upd.checkForUpdates('http://127.0.0.1:1/unreachable', { timeoutMs: 1500 });
    assert.equal(d.ok, false); assert.ok(d.error.length > 0);
  });
});

test('checkForUpdates: 超过 UPDATE_MAX_BYTES 的响应在解析前被拒绝（按字节计）', async () => {
  await withServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"pad":"' + 'a'.repeat(upd.UPDATE_MAX_BYTES + 1000) + '"}');
  }, async (base) => {
    const r = await upd.checkForUpdates(base + '/download/dmodem.json');
    assert.equal(r.ok, false);
    assert.match(r.error, /过大/);
  });
});
