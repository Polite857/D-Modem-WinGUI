import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';

let cfg;
let core;
let c2;
let net;
let audioMon;
let v220;
before(async () => {
  await build({ entryPoints: ['src/config.ts'], bundle: true, platform: 'node', format: 'cjs', target: 'node26', outfile: 'out/test-config.cjs', logLevel: 'silent' });
  await build({ entryPoints: ['src/core.ts'], bundle: true, platform: 'node', format: 'cjs', target: 'node26', outfile: 'out/test-core.cjs', logLevel: 'silent' });
  await build({ entryPoints: ['src/com2com.ts'], bundle: true, platform: 'node', format: 'cjs', target: 'node26', outfile: 'out/test-com2com.cjs', logLevel: 'silent' });
  await build({ entryPoints: ['src/netpath.ts'], bundle: true, platform: 'node', format: 'cjs', target: 'node26', outfile: 'out/test-netpath.cjs', logLevel: 'silent' });
  await build({ entryPoints: ['src/audio-monitor.ts'], bundle: true, platform: 'node', format: 'cjs', target: 'node26', outfile: 'out/test-audio-monitor.cjs', logLevel: 'silent' });
  await build({ stdin: { contents: "export * from './src/core.ts'; export { initUiLang, setUiLang } from './src/i18n.ts'; export { legacyCom2ComProbeScript } from './src/legacy-probes.ts';", resolveDir: '.', loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', target: 'node26', outfile: 'out/test-v220.cjs', logLevel: 'silent' });
  const require = createRequire(import.meta.url);
  cfg = require('../out/test-config.cjs');
  core = require('../out/test-core.cjs');
  c2 = require('../out/test-com2com.cjs');
  net = require('../out/test-netpath.cjs');
  audioMon = require('../out/test-audio-monitor.cjs');
  v220 = require('../out/test-v220.cjs');
});

function sample() {
  return {
    ...cfg.defaultConfig(),
    username: '1001',
    password: 'p@ss #1=ok',
    serverHost: '192.0.2.10',
    serverPort: 5060,
    proxyHost: 'proxy.example.net',
    proxyPort: 5080,
    // 旧测试多数检查 TCP 路径；默认值本身是 com2com（由下面的专门测试断言）。
    dteMode: 'tcp',
    dteAddress: '127.0.0.1:2323',
    com2comPeerPort: '',
  };
}

test('配置可往返保存：SIP 必填项、代理及常用项保持一致', () => {
  const c = sample();
  c.jitterMs = 260; c.sipTcp = true; c.sipT38 = false; c.sipRed = 1; c.logLevel = 3; c.country = 'CHN'; c.dspV91K = '36';
  c.dteMode = 'com2com'; c.dteAddress = 'COM9'; c.com2comPeerPort = 'COM10';
  const text = cfg.serializeConfig(c);
  assert.match(text, /^SIP_LOGIN=1001:p@ss #1=ok@192\.0\.2\.10:5060$/m);
  assert.match(text, /^SIP_PROXY=proxy\.example\.net:5080$/m);
  assert.match(text, /^DTE_MODE=com2com$/m);
  assert.match(text, /^COM2COM_PEER_PORT=COM10$/m);
  const back = cfg.parseConfig(text);
  assert.deepEqual(back, c);
  assert.equal(cfg.configHash(back), cfg.configHash(c));
});

test('端口、密码、主机等非法配置有明确阻塞提示', () => {
  const c = sample();
  c.username = 'bad:user'; c.password = 'has:colon'; c.serverHost = 'sip:192.0.2.10'; c.serverPort = 70000;
  c.proxyPort = 0; c.sipPort = 80; c.jitterMs = 5; c.logLevel = 9; c.sipRed = 7; c.dspV91K = '42';
  const msgs = cfg.blockingIssues(cfg.validateConfig(c));
  assert.ok(msgs.length >= 8);
  assert.ok(msgs.some((x) => x.field === 'password' && x.message.includes('冒号')));
  assert.ok(msgs.some((x) => x.field === 'serverHost'));
  assert.throws(() => cfg.parseConfig(cfg.serializeConfig({ ...sample(), serverPort: 0 })), /注册端口|SIP_LOGIN/);
});

test('IPv6 字面量被明确拒绝；域名给出 IPv6 兼容提示但不阻止安装', () => {
  const c = sample();
  c.serverHost = '2001:db8::1'; c.proxyHost = '';
  assert.ok(cfg.blockingIssues(cfg.validateConfig(c)).some((x) => x.field === 'serverHost'));
  c.serverHost = 'sip.example.com';
  const all = cfg.validateConfig(c);
  assert.equal(cfg.blockingIssues(all).length, 0);
  assert.ok(all.some((x) => x.blocking === false && x.field === 'serverHost'));
});

test('D-Modem 进程环境由共享配置映射，并清除外部遗留 SIP_/DSP_ 变量', () => {
  const c = sample();
  // 默认所有网络开关关闭 = 强制直连：不写 SIP_PROXY，也清掉外部代理环境变量。
  const env = cfg.buildModemEnv(c, { PATH: 'x', SIP_LOGIN: 'leak:leak@bad', SIP_PROXY: 'bad', DSP_V91_K: '99', OTHER: 'keep', HTTP_PROXY: 'http://127.0.0.1:1' });
  assert.equal(env.SIP_LOGIN, '1001:p@ss #1=ok@192.0.2.10:5060');
  assert.equal(env.SIP_PROXY, undefined);
  assert.equal(env.HTTP_PROXY, undefined);
  assert.equal(env.SIP_PORT, '5060');
  assert.equal(env.SIP_JITTER, '200');
  assert.equal(env.SIP_TCP, 'no');
  assert.equal(env.SIP_T38, 'yes');
  assert.equal(env.OTHER, 'keep');
  assert.equal(env.DSP_V91_K, undefined);
  // 只有打开“使用系统代理服务器”才写 SIP_PROXY。
  const envOn = cfg.buildModemEnv({ ...c, netUseSystemProxy: true }, { PATH: 'x' });
  assert.equal(envOn.SIP_PROXY, 'proxy.example.net:5080');
  const env2 = cfg.buildModemEnv({ ...c, netUseSystemProxy: true, proxyHost: '', proxyPort: null }, { SIP_PROXY: 'stale' });
  assert.equal(env2.SIP_PROXY, undefined);
  // 接口绑定/统计文件环境只来自解析后的 net 参数。
  const envNet = cfg.buildModemEnv({ ...c, netUseSystemProxy: true }, { PATH: 'x' }, { ifIndex: 8, addresses: ['192.168.1.2'], sipProxy: '10.0.0.1:5060', statusFile: 'C:\\x\\live-status.json' });
  assert.equal(envNet.DMODEM_NET_IFINDEX, '8');
  assert.equal(envNet.DMODEM_NET_ADDRS, '192.168.1.2');
  assert.equal(envNet.SIP_PROXY, '10.0.0.1:5060');
  assert.equal(envNet.DMODEM_STATUS_FILE, 'C:\\x\\live-status.json');
  const noT38 = cfg.buildModemEnv({ ...c, sipT38: false }, { PATH: 'x' });
  assert.equal(noT38.SIP_T38, 'no');
  // faxEnabled 只是旧 config.env 的兼容字段：dmodemd 无 FAX_ENABLED 开关，不再拿它联动 SIP_T38。
  const legacyFax = cfg.buildModemEnv({ ...c, faxEnabled: false }, { PATH: 'x' });
  assert.equal(legacyFax.SIP_T38, 'yes');
  assert.equal(legacyFax.FAX_ENABLED, undefined);
});

test('启动参数包含 -L -n、DTE 与实例名，且绝不含 SIP 密码', () => {
  const c = sample();
  const args = cfg.buildModemArgs(c);
  assert.ok(args.includes('-L')); assert.ok(args.includes('-n'));
  assert.ok(args.includes('--tcp')); assert.ok(args.includes('127.0.0.1:2323'));
  assert.equal(args[args.length - 1], c.instanceName);
  assert.equal(args.join(' ').includes(c.password), false);
});

test('日志脱敏覆盖明文密码、SIP_LOGIN、password= 与 SIP URI', () => {
  const c = sample();
  const raw = 'SIP_LOGIN=1001:' + c.password + '@192.0.2.10:5060\npassword=' + c.password + '\nsip:1001:' + c.password + '@host\nhello ' + c.password + '\nAuthorization: Digest username="1001"';
  const safe = cfg.redactLog(raw, { password: c.password });
  assert.equal(safe.includes(c.password), false);
  assert.equal(safe.includes('1001:' + c.password), false);
  assert.ok(safe.includes('[已隐藏]'));
  assert.ok(safe.includes('Authorization: Digest username='));
});

test('日志文件尾读取同样再次脱敏；使用说明不含密码', () => {
  const c = sample();
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dmodem-test-'));
  try {
    const f = path.join(dir, 'dmodemd.log');
    writeFileSync(f, 'first line\nSIP_LOGIN=1001:' + c.password + '@192.0.2.10:5060\nhello ' + c.password + '\n', 'utf8');
    const tail = core.safeReadLogTail(f, 1024 * 64, { password: c.password });
    assert.equal(tail.includes(c.password), false);
    assert.ok(tail.includes('[已隐藏]'));
    const readme = core.buildReadme(c);
    assert.equal(readme.includes(c.password), false);
    assert.ok(readme.includes('不写入注册表启动项') || readme.includes('不会设置开机自启'));
    const readmeEn = core.buildReadmeEn(c);
    assert.equal(readmeEn.includes(c.password), false);
    assert.ok(readmeEn.includes('Node Legacy v24.24.0'));
    assert.ok(readmeEn.includes('Windows Vista SP2 or later x64'));
    assert.ok(readmeEn.includes('Windows XP SP2 or'));
    assert.ok(readmeEn.includes('D-Modem-Setup-NoNode-x64.exe'));
    assert.ok(readme.includes('Windows XP SP2 及以上 32 位 Windows'));
    assert.ok(readme.includes('D-Modem-Setup-NoNode-x64.exe'));
    assert.ok(readme.includes('v2.2.3 更新'));
    assert.ok(readmeEn.includes('v2.2.3 changes'));
    assert.ok(readme.includes('v2.2.2 更新'));
    assert.ok(readmeEn.includes('v2.2.2 changes'));
    assert.ok(readme.includes('v2.2.1 更新'));
    assert.ok(readmeEn.includes('v2.2.1 changes'));
    assert.ok(readmeEn.includes('ATD07623453409-703'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('v2.2.0 Windows 支持门槛：x64 → Vista SP2+；x86 → XP SP2+ 及之后的 32 位 Windows', () => {
  // x64
  assert.equal(core.windowsReleaseSupported('5.1.2600', 'x64'), false);
  assert.equal(core.windowsReleaseSupported('5.2.3790', 'x64'), false);
  assert.equal(core.windowsReleaseSupported('6.0.6001', 'x64'), false);
  assert.equal(core.windowsReleaseSupported('6.0.6002', 'x64'), true);
  assert.equal(core.windowsReleaseSupported('6.1.7601', 'x64'), true);
  assert.equal(core.windowsReleaseSupported('6.2.9200', 'x64'), true);
  assert.equal(core.windowsReleaseSupported('6.3.9600', 'x64'), true);
  assert.equal(core.windowsReleaseSupported('10.0.10240', 'x64'), true);
  assert.equal(core.windowsReleaseSupported('10.0.19045', 'x64'), true);
  assert.equal(core.windowsReleaseSupported('10.0.22000', 'x64'), true);
  assert.equal(core.windowsReleaseSupported('10.0.22631', 'x64'), true);
  // x86
  assert.equal(core.windowsReleaseSupported('5.0.2195', 'ia32'), false);
  assert.equal(core.windowsReleaseSupported('5.1.2600', 'ia32'), true);
  assert.equal(core.windowsReleaseSupported('5.2.3790', 'ia32'), false);
  assert.equal(core.windowsReleaseSupported('6.0.6000', 'ia32'), true);
  assert.equal(core.windowsReleaseSupported('6.1.7601', 'ia32'), true);
  assert.equal(core.windowsReleaseSupported('10.0.19045', 'ia32'), true);
  assert.equal(core.windowsReleaseSupported('10.0.19045', 'arm64'), false);
  // XP 的 build 号恒为 2600：SP2+ 由 CSDVersion 判断。
  assert.equal(core.windowsXpServicePackSupported('Service Pack 2'), true);
  assert.equal(core.windowsXpServicePackSupported('Service Pack 3'), true);
  assert.equal(core.windowsXpServicePackSupported('Service Pack 1'), false);
  assert.equal(core.windowsXpServicePackSupported(''), false);
  assert.equal(core.windowsReleaseName('5.1.2600'), 'Windows XP');
  assert.equal(core.windowsReleaseName('5.2.3790'), 'Windows XP x64');
  assert.equal(core.windowsReleaseName('6.0.6002'), 'Windows Vista');
  assert.equal(core.windowsReleaseName('6.1.7601'), 'Windows 7');
  assert.equal(core.windowsReleaseName('6.2.9200'), 'Windows 8 / 8.1');
  assert.equal(core.windowsReleaseName('6.3.9600'), 'Windows 8 / 8.1');
  assert.equal(core.windowsReleaseName('10.0.19045'), 'Windows 10');
  assert.equal(core.windowsReleaseName('10.0.22000'), 'Windows 11');
  assert.equal(core.windowsReleaseName('10.0.22631'), 'Windows 11');
  // 旧系统（Vista/7）与 32 位版本走 PowerShell 2.0 兼容探测；Win8+ x64 用现代脚本。
  assert.equal(core.windowsNeedsLegacyProbes('6.0.6002', 'x64'), true);
  assert.equal(core.windowsNeedsLegacyProbes('6.1.7601', 'x64'), true);
  assert.equal(core.windowsNeedsLegacyProbes('6.2.9200', 'x64'), false);
  assert.equal(core.windowsNeedsLegacyProbes('10.0.19045', 'ia32'), true);
});

test('dmodemd 在前 180ms 内快速退出时监督进程收敛为 stopped，不会卡在 starting', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dmodem-fast-exit-'));
  try {
    writeFileSync(path.join(dir, 'config.env'), cfg.serializeConfig(sample()), 'utf8');
    copyFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'whoami.exe'), path.join(dir, 'dmodemd.exe'));
    let timer;
    const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve({ timeout: true }), 8000); });
    const outcome = await Promise.race([core.runModemWorker(dir).then((rc) => ({ rc })), timeout]);
    clearTimeout(timer);
    assert.equal(outcome.timeout, undefined, 'runModemWorker 卡住了（快速退出的 exit 事件丢失）');
    const st = JSON.parse(readFileSync(path.join(dir, 'runtime', 'state.json'), 'utf8'));
    assert.notEqual(st.status, 'starting');
    assert.ok(st.status === 'stopped' || st.status === 'error');
    assert.equal(existsSync(path.join(dir, 'runtime', 'worker.lock')), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('运行中写日志超过上限时会轮转，不会无限增长', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dmodem-logrotate-'));
  try {
    const f = path.join(dir, 'dmodemd.log');
    const cursor = { bytes: 0 };
    core.appendWorkerLog(f, 'a'.repeat(2 * 1024 * 1024 + 10), cursor);
    assert.equal(cursor.bytes, 0);
    assert.equal(existsSync(f + '.1'), true);
    core.appendWorkerLog(f, 'after rotate\n', cursor);
    assert.equal(readFileSync(f, 'utf8'), 'after rotate\n');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('安装中途失败会回滚已写入的文件，不留下半套新配置', () => {
  const nf = createRequire(import.meta.url)('node:fs');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dmodem-rollback-'));
  const old = { app: 'old-app-bytes', dmodem: 'old-dmodem-bytes', config: 'old-config-bytes', readme: 'old-readme-bytes' };
  writeFileSync(path.join(dir, 'D-Modem.exe'), old.app);
  writeFileSync(path.join(dir, 'dmodemd.exe'), old.dmodem);
  writeFileSync(path.join(dir, 'config.env'), old.config);
  writeFileSync(path.join(dir, '使用说明.txt'), old.readme);
  const origWrite = nf.writeFileSync;
  nf.writeFileSync = function (p, ...args) {
    if (String(p).endsWith('使用说明.txt')) { const e = new Error('simulated disk write failure'); e.code = 'EIO'; throw e; }
    return origWrite.call(nf, p, ...args);
  };
  let thrown = null;
  try { core.performInstall({ installDir: dir, config: sample() }); }
  catch (e) { thrown = e; }
  finally { nf.writeFileSync = origWrite; }
  try {
    assert.ok(thrown, '预计安装会失败');
    assert.match(thrown.message, /已恢复安装前的文件/);
    assert.equal(readFileSync(path.join(dir, 'D-Modem.exe'), 'utf8'), old.app);
    assert.equal(readFileSync(path.join(dir, 'dmodemd.exe'), 'utf8'), old.dmodem);
    assert.equal(readFileSync(path.join(dir, 'config.env'), 'utf8'), old.config);
    assert.equal(readFileSync(path.join(dir, '使用说明.txt'), 'utf8'), old.readme);
    assert.deepEqual(nf.readdirSync(dir).filter((n) => n.includes('.rollback-') || n.endsWith('.tmp')), []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});


test('回滚失败时必须保留未恢复的原文件备份，不能把唯一备份删掉', () => {
  const nf = createRequire(import.meta.url)('node:fs');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dmodem-rollback-fail-'));
  const old = { app: 'old-app-bytes', dmodem: 'old-dmodem-bytes', config: 'old-config-bytes', readme: 'old-readme-bytes' };
  writeFileSync(path.join(dir, 'D-Modem.exe'), old.app);
  writeFileSync(path.join(dir, 'dmodemd.exe'), old.dmodem);
  writeFileSync(path.join(dir, 'config.env'), old.config);
  writeFileSync(path.join(dir, '使用说明.txt'), old.readme);
  const origWrite = nf.writeFileSync;
  const origCopy = nf.copyFileSync;
  nf.writeFileSync = function (p, ...args) {
    if (String(p).endsWith('使用说明.txt')) { const e = new Error('simulated disk write failure'); e.code = 'EIO'; throw e; }
    return origWrite.call(nf, p, ...args);
  };
  nf.copyFileSync = function (src, dst, ...args) {
    if (String(src).includes('.rollback-') && String(dst).endsWith('D-Modem.exe')) throw new Error('simulated restore failure');
    return origCopy.call(nf, src, dst, ...args);
  };
  let thrown = null;
  try { core.performInstall({ installDir: dir, config: sample() }); }
  catch (e) { thrown = e; }
  finally { nf.writeFileSync = origWrite; nf.copyFileSync = origCopy; }
  try {
    assert.ok(thrown, '预计安装会失败');
    assert.match(thrown.message, /自动回滚未完全成功/);
    assert.match(thrown.message, /未能恢复的原文件备份已保留/);
    const kept = readdirSync(dir).filter((n) => n.includes('.rollback-'));
    assert.ok(kept.length >= 1, '恢复失败的原文件备份应保留');
    assert.equal(readFileSync(path.join(dir, kept[0]), 'utf8'), old.app);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('新安装默认走 com2com：默认配置和启动参数使用 --com 与实际端口', () => {
  const d = cfg.defaultConfig();
  assert.equal(d.dteMode, 'com2com');
  assert.equal(d.dteAddress, '');
  assert.equal(d.com2comPeerPort, '');
  // 安装前允许空端口对（安装时由 com2com 分配）
  const pre = cfg.blockingIssues(cfg.validateConfig({ ...sample(), dteMode: 'com2com', dteAddress: '', com2comPeerPort: '' }));
  assert.equal(pre.some((x) => x.field === 'dteAddress' || x.field === 'com2comPeerPort'), false);
  const c = { ...sample(), dteMode: 'com2com', dteAddress: 'COM9', com2comPeerPort: 'COM10' };
  assert.equal(cfg.blockingIssues(cfg.validateConfig(c)).length, 0);
  const args = cfg.buildModemArgs(c);
  assert.ok(args.includes('--com'));
  assert.equal(args[args.indexOf('--com') + 1], 'COM9');
  assert.equal(args.includes('--tcp'), false);
  assert.match(cfg.publicSummary(c), /com2com COM9 ⇄ COM10/);
});

test('com2com 配置校验：端口必须成对、合法且不相同', () => {
  let bad = cfg.blockingIssues(cfg.validateConfig({ ...sample(), dteMode: 'com2com', dteAddress: 'COM9', com2comPeerPort: '' }));
  assert.ok(bad.some((x) => x.field === 'com2comPeerPort'));
  bad = cfg.blockingIssues(cfg.validateConfig({ ...sample(), dteMode: 'com2com', dteAddress: 'COM9', com2comPeerPort: 'COM9' }));
  assert.ok(bad.some((x) => x.field === 'com2comPeerPort'));
  bad = cfg.blockingIssues(cfg.validateConfig({ ...sample(), dteMode: 'com2com', dteAddress: 'LPT1', com2comPeerPort: 'COM10' }));
  assert.ok(bad.some((x) => x.field === 'dteAddress'));
  // 小写 com5 也是 Windows 的合法串口名，不应被校验误判。
  assert.equal(cfg.blockingIssues(cfg.validateConfig({ ...sample(), dteMode: 'com', dteAddress: 'com5' })).length, 0);
});

const PROBE_SAMPLE = { isAdmin: false, osBuild: 28120, osCaption: 'Windows 11', secureBoot: true, vbsStatus: 2, hvciRunning: true, hvciConfigured: true, hvciEnabled: true, driverState: 'Running', driverPath: 'C:\\Windows\\System32\\drivers\\com0com.sys', whcpInstalled: true, whcpSigner: 'Microsoft Windows Hardware Compatibility Publisher', whcpDir: 'com0com.inf_amd64_x', busStatus: 'OK', ports: [{ instanceId: 'COM0COM\\PORT\\CNCA0', friendlyName: 'com0com - serial port emulator (COM9)', port: 'COM9', status: 'OK', problem: 0 }, { instanceId: 'COM0COM\\PORT\\CNCB0', friendlyName: 'com0com - serial port emulator (COM10)', port: 'COM10', status: 'OK', problem: 0 }], modems: [{ name: 'MDMGEN', instanceId: 'ROOT\\MODEM\\0003', status: 'OK', problem: 0 }], modemAttach: [{ key: '0004', attachedTo: 'COM10', friendlyName: 'D-Modem (com2com)', driverDesc: '', infPath: '' }] };
test('com2com 探测输出可解析，端口对/调制解调器状态可判定', () => {
  const raw = 'noise\n' + c2.PROBE_MARK_BEGIN + '\n' + JSON.stringify(PROBE_SAMPLE) + '\n' + c2.PROBE_MARK_END + '\n';
  const env = c2.parseProbeOutput(raw);
  assert.equal(env.isAdmin, false); assert.equal(env.secureBoot, true); assert.equal(env.hvciRunning, true);
  assert.equal(env.whcpInstalled, true); assert.equal(env.ports.length, 2);
  const pair = c2.pickCom2ComPair(env.ports);
  assert.deepEqual(pair && { dte: pair.dte, peer: pair.peer }, { dte: 'COM9', peer: 'COM10' });
  assert.equal(c2.findAttachedModem(env, 'COM10')?.attachedTo, 'COM10');
  const lines = c2.com2comStatusLines(env, { ...cfg.defaultConfig(), dteMode: 'com2com', dteAddress: 'COM9', com2comPeerPort: 'COM10' });
  assert.equal(lines.length, 3);
  assert.match(lines[0], /Microsoft WHCP/); assert.match(lines[1], /COM9/); assert.match(lines[1], /COM10/); assert.match(lines[2], /COM10/);
  const bad = c2.parseProbeOutput('garbage');
  assert.ok(bad.probeError);
  assert.equal(c2.pickCom2ComPair([]), null);
});

test('com2com 调制解调器注册结果与完成摘要可解析', () => {
  const ok = c2.parseModemSetupResult('x\n---DMODEM-MODEM-RESULT---\n{"registered":true,"installOk":false,"errorCode":-536870375,"instanceId":"ROOT\\\\MODEM\\\\0003"}\n');
  assert.equal(ok.registered, true); assert.equal(ok.installOk, false); assert.equal(ok.errorCode, -536870375);
  const cfgFail = c2.parseModemSetupResult('---DMODEM-MODEM-RESULT---\n{"registered":true,"installOk":true,"errorCode":0,"instanceId":"ROOT\\\\MODEM\\\\0003","configured":false,"configureError":"DCB missing"}\n');
  assert.equal(cfgFail.configured, false); assert.equal(cfgFail.configureError, 'DCB missing');
  assert.equal(c2.parseModemSetupResult('nothing').registered, false);
  const text = c2.formatCom2ComResult({ ok: true, message: '', warnings: ['警告X'], log: [], driverInstalled: true, driverSigner: 'Microsoft Windows Hardware Compatibility Publisher', dtePort: 'COM9', peerPort: 'COM10', modemAttached: true, modemPartial: true, modemMessage: '', createdPair: true }).join('\n');
  assert.match(text, /Microsoft WHCP/); assert.match(text, /COM9/); assert.match(text, /警告X/);
});

test('DTE TCP 端口与本地 SIP 端口相同时 validateConfig 直接阻断', () => {
  const c = { ...sample(), sipPort: 5060, dteAddress: '127.0.0.1:5060' };
  const bad = cfg.blockingIssues(cfg.validateConfig(c));
  assert.ok(bad.some((x) => x.field === 'dteAddress' && x.message.includes('SIP')));
  c.dteAddress = '127.0.0.1:2323';
  assert.equal(cfg.blockingIssues(cfg.validateConfig(c)).length, 0);
});

test('com2com 就绪判定要求驱动服务运行且两个端口状态正常', () => {
  assert.deepEqual(c2.com2comReadinessProblems(PROBE_SAMPLE, 'COM9', 'COM10'), []);
  const stopped = { ...PROBE_SAMPLE, driverState: 'Stopped' };
  assert.ok(c2.com2comReadinessProblems(stopped, 'COM9', 'COM10').some((x) => x.includes('服务未运行')));
  const badPorts = { ...PROBE_SAMPLE, ports: PROBE_SAMPLE.ports.map((p, i) => i === 0 ? { ...p, status: 'Error', problem: 10 } : p) };
  assert.ok(c2.com2comReadinessProblems(badPorts, 'COM9', 'COM10').some((x) => x.includes('状态异常')));
  assert.ok(c2.com2comReadinessProblems(PROBE_SAMPLE, 'COM9', 'COM11').some((x) => x.includes('COM11')));
});

test('v2.1.0：已有正常运行的 com0com 时直接沿用，不重复安装驱动/虚拟串口', async () => {
  const mk = (n, port, status = 'OK', problem = 0) => ({ instanceId: 'COM0COM\\PORT\\' + n, friendlyName: 'com0com - serial port emulator (' + port + ')', port, status, problem });
  const dcb = Buffer.alloc(28); dcb.writeUInt32LE(0x1000, 8); // fOutxCtsFlow=0, fRtsControl=ENABLE
  const healthy = {
    ...PROBE_SAMPLE,
    ports: [mk('CNCA0', 'COM9'), mk('CNCB0', 'COM10')],
    modems: [{ name: 'D-Modem (com2com)', instanceId: 'ROOT\\MODEM\\0003', status: 'OK', problem: 0, service: 'Modem' }],
    modemAttach: [{ key: '0004', attachedTo: 'COM10', friendlyName: 'D-Modem (com2com)', driverDesc: 'Standard 56000 bps Modem', infPath: 'mdmgen.inf', instanceId: 'ROOT\\MODEM\\0003', init: 'ATX3<cr>', dcbHex: dcb.toString('hex') }],
  };
  const c = { ...cfg.defaultConfig(), dteMode: 'com2com', dteAddress: 'COM9', com2comPeerPort: 'COM10' };
  assert.equal(c2.findHealthyCom2ComPair(healthy, c)?.dte, 'COM9');
  assert.equal(c2.findHealthyCom2ComPair({ ...healthy, driverState: 'Stopped' }, c), null, '服务未运行不能当健康');
  assert.equal(c2.findHealthyCom2ComPair({ ...healthy, whcpInstalled: false }, c), null, 'WHCP 签名不符不能当健康');
  const badPorts = { ...healthy, ports: healthy.ports.map((p, i) => i === 0 ? { ...p, status: 'Error', problem: 10 } : p) };
  assert.equal(c2.findHealthyCom2ComPair(badPorts, c), null, '端口状态异常必须重走安装');
  // 配置里的端口不匹配时，才退回任意其他健康端口对
  const otherPair = { ...healthy, ports: [mk('CNCA0', 'COM9'), mk('CNCB0', 'COM10'), mk('CNCA1', 'COM11'), mk('CNCB1', 'COM12')] };
  assert.deepEqual([c2.findHealthyCom2ComPair(otherPair, c)?.dte, c2.findHealthyCom2ComPair(otherPair, c)?.peer], ['COM9', 'COM10']);
  assert.deepEqual([c2.findHealthyCom2ComPair(otherPair, { ...c, dteAddress: 'COM11', com2comPeerPort: 'COM12' })?.dte, c2.findHealthyCom2ComPair(otherPair, { ...c, dteAddress: 'COM11', com2comPeerPort: 'COM12' })?.peer], ['COM11', 'COM12']);
  assert.equal(c2.findHealthyCom2ComPair(otherPair, { ...c, dteAddress: 'COM99', com2comPeerPort: 'COM98' })?.dte, 'COM9');
  // applyCom2ComCore：全程不得调用任何安装命令；早退并报告未重复安装
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dmodem-c2-reuse-'));
  let psCalls = 0; let saves = 0;
  const origInit = c2.initCom2ComCore;
  try {
    c2.initCom2ComCore({ appendInstallLog() {}, loadConfig: () => c, saveConfig() { saves++; }, runPowerShell() { psCalls++; throw new Error('healthy path must not run any install command'); } });
    const r = await c2.applyCom2ComCore(dir, () => healthy);
    assert.equal(r.ok, true); assert.equal(r.reusedExisting, true); assert.equal(r.createdPair, false);
    assert.equal(r.driverInstalled, true); assert.equal(r.modemVerified, true);
    assert.equal(r.dtePort, 'COM9'); assert.equal(r.peerPort, 'COM10');
    assert.match(r.message, /未重复安装/);
    assert.ok(r.log.some((l) => /跳过驱动安装/.test(l)), '日志必须写明跳过安装');
    assert.ok(!r.log.some((l) => /pnputil \/add-driver|setupc install/.test(l)), '不得出现实际安装动作');
    assert.equal(psCalls, 0, '健康路径不得执行任何 PowerShell 安装/重启动作');
    assert.equal(saves, 0, '端口未变化时不重写 config.env');
    assert.match(c2.formatCom2ComResult(r).join('\n'), /未重复安装/);
  } finally { void origInit; rmSync(dir, { recursive: true, force: true }); c2.initCom2ComCore({ appendInstallLog() {}, loadConfig: () => cfg.defaultConfig(), saveConfig() {}, runPowerShell: () => ({ ok: false, stdout: '', stderr: '', error: 'not initialized' }) }); }
});

test('com2com 端口对选择支持后续编号并优先健康的端口对', () => {
  const mk = (n, port, status = 'OK', problem = 0) => ({ instanceId: 'COM0COM\\PORT\\' + n, friendlyName: 'com0com - serial port emulator (' + port + ')', port, status, problem });
  const ports = [mk('CNCA0', 'COM9', 'Error', 10), mk('CNCB0', 'COM10'), mk('CNCA1', 'COM11'), mk('CNCB1', 'COM12')];
  const pair = c2.pickCom2ComPair(ports);
  assert.deepEqual(pair && [pair.dte, pair.peer], ['COM11', 'COM12']);
  assert.equal(c2.pickCom2ComPair([ports[0]]), null);
  const one = c2.pickCom2ComPair([mk('CNCA2', 'COM21'), mk('CNCB2', 'COM22')]);
  assert.deepEqual(one && [one.dte, one.peer], ['COM21', 'COM22']);
});

test('com2com 未分配端口对时运行时会拒绝启动（不再拼出 --com 空参数）', async () => {
  const c = { ...sample(), dteMode: 'com2com', dteAddress: '', com2comPeerPort: '' };
  assert.equal(cfg.com2comPairMissing(c), true);
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dmodem-c2-blank-'));
  try {
    writeFileSync(path.join(dir, 'config.env'), cfg.serializeConfig(c), 'utf8');
    copyFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'whoami.exe'), path.join(dir, 'dmodemd.exe'));
    const r = core.startModem(dir, path.join(dir, 'no-such-app.exe'));
    assert.equal(r.ok, false);
    assert.match(r.message, /com2com/);
    assert.equal(existsSync(path.join(dir, 'runtime', 'state.json')), false);
    const rc = await core.runModemWorker(dir);
    assert.equal(rc, 1);
    const st = JSON.parse(readFileSync(path.join(dir, 'runtime', 'state.json'), 'utf8'));
    assert.equal(st.status, 'error');
    assert.match(st.message, /com2com/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('elevateCom2ComApply 不复用上一次的 com2com-apply.json 成功结果', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dmodem-c2-stale-'));
  const nf = createRequire(import.meta.url)('node:fs');
  const rt = path.join(dir, 'runtime');
  try {
    nf.mkdirSync(rt, { recursive: true });
    writeFileSync(path.join(rt, 'com2com-apply.json'), JSON.stringify({ ok: true, message: 'OLD SUCCESS' }));
    const origRm = nf.rmSync;
    nf.rmSync = function (p, ...args) {
      if (String(p).endsWith('com2com-apply.json')) { const e = new Error('simulated EBUSY'); e.code = 'EBUSY'; throw e; }
      return origRm.call(nf, p, ...args);
    };
    let r;
    try {
      c2.initCom2ComCore({
        appendInstallLog() {}, loadConfig: () => cfg.defaultConfig(), saveConfig() {},
        runPowerShell: () => ({ ok: true, stdout: 'ELEVATE_ERROR=simulated UAC cancel', stderr: '' }),
      });
      r = c2.elevateCom2ComApply(dir, 'C:\\no-such.exe');
    } finally { nf.rmSync = origRm; }
    assert.equal(r.ok, false, '旧的成功结果不能当成本次提权安装的结果');
    assert.match(r.message, /无法取得/);
    const leftover = nf.readdirSync(rt).filter((n) => n.startsWith('com2com-apply-'));
    assert.deepEqual(leftover, []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const NET_RAW = {
  adapters: [
    { alias: 'msst0', description: 'msst0 Tunnel', guid: '{VPN1}', ifIndex: 4, status: 'Up', hardware: false, virtual: true, media: 'IP', physical: 'Unspecified', ndis: 0, ipv4: ['172.22.249.140'], ipv6: [], routeMetric: 20 },
    { alias: '以太网', description: 'Realtek PCIe GbE Family Controller', guid: '{ETH1}', ifIndex: 8, status: 'Up', hardware: true, virtual: false, media: '802.3', physical: '802.3', ndis: 14, ipv4: ['192.168.1.2'], ipv6: [], routeMetric: 2 },
    { alias: '宽带连接', description: 'WAN Miniport (PPPOE)', guid: '{PPP1}', ifIndex: 9, status: 'Up', hardware: false, virtual: true, media: 'Connection Oriented WAN', physical: 'Unspecified', ndis: 0, ipv4: ['10.0.0.7'], ipv6: [], routeMetric: 10 },
    { alias: 'vEthernet (Default Switch)', description: 'Hyper-V Virtual Ethernet Adapter', guid: '{HV1}', ifIndex: 39, status: 'Up', hardware: false, virtual: true, media: '802.3', physical: 'Unspecified', ndis: 0, ipv4: ['172.23.208.1'], ipv6: [], routeMetric: null },
    { alias: 'isatap.{X}', description: 'Microsoft ISATAP Adapter', guid: '{IS1}', ifIndex: 6, status: 'Up', hardware: false, virtual: true, media: 'Tunnel', physical: 'Unspecified', ndis: 0, ipv4: [], ipv6: ['fe80::1'], routeMetric: null },
    { alias: 'VPN 连接', description: 'WAN Miniport (PPTP)', guid: '{VPN2}', ifIndex: 14, status: 'Disconnected', hardware: false, virtual: true, media: 'Connection Oriented WAN', physical: 'Unspecified', ndis: 0, ipv4: [], ipv6: [], routeMetric: null },
  ],
  proxy: { enabled: false, server: '', pac: '', autoDetect: false },
};
function np(over = {}) { return net.parseNetProbeOutput(net.NET_MARK_BEGIN + '\n' + JSON.stringify({ ...NET_RAW, ...over }) + '\n' + net.NET_MARK_END); }

test('网络路径开关默认全关，强制直连时只选择直连网卡', () => {
  const d = cfg.defaultConfig();
  assert.equal(d.netUseSystemProxy, false); assert.equal(d.netAllowPpp, false); assert.equal(d.netAllowVpn, false);
  assert.equal(d.faxEnabled, true);
  const oldText = 'SIP_LOGIN=1:p@h:5060\nSIP_PORT=5060\n';
  const old = cfg.parseConfig(oldText);
  assert.equal(old.netUseSystemProxy, false);
  const legacyProxy = cfg.parseConfig('SIP_LOGIN=1:p@h:5060\nSIP_PROXY=1.2.3.4:5060\n');
  assert.equal(legacyProxy.netUseSystemProxy, true); // 旧配置显式填过 SIP_PROXY → 迁移为开启 assert.equal(old.netAllowPpp, false); assert.equal(old.netAllowVpn, false); assert.equal(old.faxEnabled, true);
  const c = sample();
  const p = np();
  assert.ok(p && p.adapters.length === 6);
  const kinds = Object.fromEntries(p.adapters.map((a) => [a.ifIndex, a.kind]));
  assert.equal(kinds[4], 'vpn'); assert.equal(kinds[8], 'direct'); assert.equal(kinds[9], 'ppp'); assert.equal(kinds[6], 'other');
  const plan = net.planNetwork(c, p);
  assert.equal(plan.ok, true); assert.equal(plan.mode, 'direct'); assert.equal(plan.ifIndex, 8);
  assert.deepEqual(plan.addresses, ['192.168.1.2']); assert.equal(plan.sipProxy, null);
  assert.match(plan.detail, /直连/); assert.match(plan.detail, /以太网/);
  assert.equal(plan.detail.includes('VPN'), false);
  assert.match(net.networkAvailabilityText(p), /直连网卡：以太网/);
  assert.equal(net.parseNetProbeOutput('garbage'), null);
});

test('开启 VPN / PPP 开关：路径不可用时明确报错，可用时绑定对应接口', () => {
  const c = sample();
  const noVpn = np({ adapters: NET_RAW.adapters.filter((a) => !a.description.includes('Tunnel')) });
  const bad = net.planNetwork({ ...c, netAllowVpn: true }, noVpn);
  assert.equal(bad.ok, false); assert.match(bad.message, /VPN/);
  const vpn = net.planNetwork({ ...c, netAllowVpn: true }, np());
  assert.equal(vpn.ok, true); assert.equal(vpn.mode, 'vpn'); assert.equal(vpn.ifIndex, 4); assert.deepEqual(vpn.addresses, ['172.22.249.140']);
  const ppp = net.planNetwork({ ...c, netAllowPpp: true }, np());
  assert.equal(ppp.ok, true); assert.equal(ppp.mode, 'ppp'); assert.equal(ppp.ifIndex, 9);
  // both enabled: lower default-route metric wins (ppp 10 < vpn 20)
  const both = net.planNetwork({ ...c, netAllowPpp: true, netAllowVpn: true }, np());
  assert.equal(both.ok, true); assert.equal(both.mode, 'ppp');
  const noPpp = np({ adapters: NET_RAW.adapters.map((a) => a.ifIndex === 9 ? { ...a, status: 'Disconnected', ipv4: [] } : a) });
  assert.match(net.planNetwork({ ...c, netAllowPpp: true }, noPpp).message, /PPP/);
});

test('系统代理开关：读取 Windows 代理设置（或手动 SIP 出站代理），无可用代理时明确报错', () => {
  const c = sample();
  const off = net.planNetwork(c, np({ proxy: { enabled: true, server: '127.0.0.1:7890', pac: '', autoDetect: false } }));
  assert.equal(off.sipProxy, null); // 开关关闭时即使 Windows 有代理也不用
  const on = net.planNetwork({ ...c, netUseSystemProxy: true }, np({ proxy: { enabled: true, server: '127.0.0.1:7890', pac: '', autoDetect: false } }));
  assert.equal(on.ok, true); assert.equal(on.sipProxy, '127.0.0.1:7890'); assert.ok(on.warnings.some((w) => w.includes('SIP')));
  const multi = net.planNetwork({ ...c, netUseSystemProxy: true }, np({ proxy: { enabled: true, server: 'http=10.0.0.1:3128;socks=127.0.0.1:1080', pac: '', autoDetect: false } }));
  assert.equal(multi.sipProxy, '127.0.0.1:1080');
  const cNoManual = { ...c, proxyHost: '', proxyPort: null };
  const none = net.planNetwork({ ...cNoManual, netUseSystemProxy: true }, np());
  assert.equal(none.ok, false); assert.match(none.message, /系统代理/);
  const pac = net.planNetwork({ ...cNoManual, netUseSystemProxy: true }, np({ proxy: { enabled: false, server: '', pac: 'http://wpad/a.pac', autoDetect: true } }));
  assert.equal(pac.ok, false); assert.match(pac.message, /PAC/);
  // sample 自带 proxyHost：Windows 代理没开时走「手动 SIP 出站代理」的 fallback。
  const man = net.planNetwork({ ...c, netUseSystemProxy: true, proxyHost: 'sip-proxy.example', proxyPort: 5070 }, np());
  assert.equal(man.ok, true); assert.equal(man.sipProxy, 'sip-proxy.example:5070');
});

test('调制解调器复验：标准56000驱动、ATX3、关闭硬件流控（DCB）', () => {
  const FLOW_OFF = '1C 00 00 00 00 C2 01 00 11 10 00 00 00 00 0A 00 0A 00 08 00 00 11 13 00 00 00 00 00';
  const FLOW_ON = '1C 00 00 00 00 C2 01 00 15 20 00 00 00 00 0A 00 0A 00 08 00 00 11 13 00 00 00 00 00';
  assert.equal(c2.parseModemDcb(FLOW_OFF).flowControlOff, true);
  assert.equal(c2.parseModemDcb(FLOW_ON).flowControlOff, false);
  assert.equal(c2.parseModemDcb(FLOW_ON).outxCtsFlow, true);
  const base = JSON.parse(JSON.stringify(PROBE_SAMPLE));
  base.modems = [{ name: 'D-Modem (com2com)', instanceId: 'ROOT\\MODEM\\0005', status: 'OK', problem: 0, service: 'Modem' }];
  base.modemAttach = [{ key: '0006', attachedTo: 'COM10', friendlyName: 'D-Modem (com2com)', driverDesc: '标准 56000 bps 调制解调器', infPath: 'mdmgen.inf', instanceId: 'ROOT\\MODEM\\0005', init: 'ATX3<cr>', dcbHex: FLOW_OFF }];
  assert.deepEqual(c2.modemReadinessProblems(base, 'COM10'), []);
  assert.ok(c2.modemReadinessProblems({ ...base, modemAttach: [{ ...base.modemAttach[0], init: 'AT&F<cr>' }] }, 'COM10').some((x) => x.includes('ATX3')));
  assert.ok(c2.modemReadinessProblems({ ...base, modemAttach: [{ ...base.modemAttach[0], dcbHex: FLOW_ON }] }, 'COM10').some((x) => x.includes('硬件流控')));
  assert.ok(c2.modemReadinessProblems({ ...base, modemAttach: [{ ...base.modemAttach[0], driverDesc: 'Standard Modem', infPath: 'mdmgen.inf' }] }, 'COM10').some((x) => x.includes('56000')));
  assert.ok(c2.modemReadinessProblems(base, 'COM11').some((x) => x.includes('COM11')));
});

test('DMODEM_STATUS_FILE 的实时连接统计可解析；未连接时速率为 0', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dmodem-live-'));
  try {
    const f = path.join(dir, 'live-status.json');
    writeFileSync(f, JSON.stringify({ schema: 1, ts: Date.now(), link: 'online', offhook: true, txRate: 53333, rxRate: 62666, modulation: 'V91', protocol: 'LAPM', compression: 'V44', fax: false }), 'utf8');
    const s = core.readLiveStatusFile(f);
    assert.equal(s.link, 'online'); assert.equal(s.txRate, 53333); assert.equal(s.rxRate, 62666); assert.equal(s.modulation, 'V91');
    writeFileSync(f, '{broken', 'utf8');
    assert.equal(core.readLiveStatusFile(f), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('v2.0.4：扬声器监听端口按安装目录推导、在 43100–44099 内并避开 SIP/DTE 端口', () => {
  const a = cfg.monitorPortFor('C:\\D-Modem A');
  assert.equal(a, cfg.monitorPortFor('C:\\D-Modem A'));
  assert.equal(a, cfg.monitorPortFor('c:\\d-modem a'));
  assert.ok(a >= 43100 && a <= 44099);
  const b = cfg.monitorPortFor('C:\\D-Modem B');
  assert.notEqual(a, b);
  // 与本地 SIP 端口相撞时挪到下一位（面板与启动器用同一函数、同一 cfg）。
  const sipAvoid = cfg.monitorPortFor('C:\\D-Modem A', { sipPort: a, dteMode: 'tcp', dteAddress: '127.0.0.1:2323' });
  assert.equal(sipAvoid, a + 1);
  const dteAvoid = cfg.monitorPortFor('C:\\D-Modem A', { sipPort: 5060, dteMode: 'tcp', dteAddress: '127.0.0.1:' + a });
  assert.equal(dteAvoid, a + 1);
});

test('v2.0.4：DMODEM_MONITOR_PORT 只来自解析后的监听端口，外部残留值会被清除', () => {
  const c = sample();
  const on = cfg.buildModemEnv(c, { PATH: 'x', DMODEM_MONITOR_PORT: '9999' }, { ifIndex: null, addresses: [], sipProxy: null, monitorPort: 43275 });
  assert.equal(on.DMODEM_MONITOR_PORT, '43275');
  const off = cfg.buildModemEnv(c, { PATH: 'x', DMODEM_MONITOR_PORT: '9999' });
  assert.equal(off.DMODEM_MONITOR_PORT, undefined);
  assert.ok(core.buildReadme(c).includes('扬声器监听'));
  assert.ok(core.buildReadme(c).includes('ATD07623453409-0'));
  assert.ok(core.buildReadme(c).includes('183'));
});

test('v2.0.4：监听 UDP 包校验：648 字节 DMON 头 + 640 字节立体声 PCM', () => {
  assert.equal(audioMon.MONITOR_PACKET_BYTES, 648);
  assert.equal(audioMon.MONITOR_FRAME_BYTES, 640);
  const pkt = Buffer.alloc(648);
  pkt.write('DMON', 0, 'ascii');
  pkt[8] = 0x34; pkt[9] = 0x12; pkt[647] = 0x7f;
  const pcm = audioMon.monitorPacketPcm(pkt);
  assert.equal(pcm.length, 640);
  assert.equal(pcm[0], 0x34);
  assert.equal(pcm[639], 0x7f);
  assert.equal(audioMon.monitorPacketPcm(Buffer.alloc(647)), null);
  const wrongMagic = Buffer.from(pkt); wrongMagic[0] = 0x58;
  assert.equal(audioMon.monitorPacketPcm(wrongMagic), null);
});

test('v2.2.0 com2com 双架构负载：x64 WHCP 9 文件 / x86 i386 CyberCircuits 7 文件（哈希与 manifest 一致）', () => {
  const nf = createRequire(import.meta.url)('node:fs');
  const nodeCrypto = createRequire(import.meta.url)('node:crypto');
  const h = (b) => nodeCrypto.createHash('sha256').update(b).digest('hex');
  assert.equal(Object.keys(c2.COM2COM_FILES).length, 9);
  assert.equal(Object.keys(c2.COM2COM_XP_FILES).length, 7);
  assert.equal(c2.com2comExpectedSigner('x64'), 'Microsoft Windows Hardware Compatibility Publisher');
  assert.equal(c2.com2comExpectedSigner('ia32'), 'CyberCircuits');
  for (const [name, meta] of Object.entries(c2.COM2COM_XP_FILES)) {
    const b = c2.com2comAsset(name, 'ia32');
    assert.equal(b.length, meta.bytes, name);
    assert.equal(h(b), meta.sha256, name);
  }
  for (const [name, meta] of Object.entries(c2.COM2COM_FILES)) assert.equal(h(c2.com2comAsset(name, 'x64')), meta.sha256, name);
  // x86 dmodemd 与 XP koffi 的哈希和 core 常量一致
  const dx = nf.readFileSync(new URL('../payload/dmodemd-x86.exe', import.meta.url));
  assert.equal(h(dx), core.EXPECTED_DMODEM_SHA256_X86);
  assert.equal(core.expectedDmodemdSha256('ia32'), core.EXPECTED_DMODEM_SHA256_X86);
  assert.equal(core.expectedDmodemdSha256('x64'), core.EXPECTED_DMODEM_SHA256_X64);
  const kx = nf.readFileSync(new URL('../vendor/koffi-xp/koffi.node', import.meta.url));
  assert.equal(h(kx), '55f962c7c29b3b2621e63849c34e69d59090fcaed5144da7ae7aa8e61c1746fc');
});

test('v2.2.0 旧系统探测脚本为 PowerShell 2.0 兼容实现；Win8+ x64 仍用现代脚本', () => {
  const legacyCom = c2.com2comProbeScriptFor('ia32', '5.1.2600');
  const legacyNet = net.netProbeScriptFor('ia32', '5.1.2600');
  const banned = ['Get-CimInstance', 'Get-PnpDevice', 'Get-PnpDeviceProperty', 'ConvertTo-Json', 'ConvertFrom-Json', '-Directory', 'Get-NetAdapter', 'Get-NetRoute', 'Get-NetIPAddress', '[ordered]'];
  for (const script of [legacyCom, legacyNet]) for (const b of banned) assert.equal(script.includes(b), false, 'PS2 不支持的写法: ' + b);
  assert.ok(legacyCom.includes('Get-WmiObject'));
  assert.ok(legacyCom.includes('CyberCircuits'));
  assert.ok(legacyNet.includes('Win32_NetworkAdapter') && legacyNet.includes('Win32_IP4RouteTable'));
  assert.ok(c2.com2comProbeScriptFor('x64', '10.0.19045').includes('Get-CimInstance'));
  assert.ok(net.netProbeScriptFor('x64', '10.0.19045').includes('Get-NetAdapter'));
  assert.ok(c2.com2comProbeScriptFor('x64', '6.1.7601').includes('Get-WmiObject'));
  assert.ok(c2.com2comProbeScriptFor('x64', '6.1.7601').includes('Microsoft Windows Hardware Compatibility Publisher'));
  assert.ok(net.netProbeScriptFor('x64', '6.0.6002').includes('Win32_IP4RouteTable'));
});

test('v2.2.0 英文模式下的新增依赖检测项（含签名主体/XP 门槛文案）无残留中文', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dmodem-i18n-deps-'));
  try {
    v220.initUiLang('en');
    const rep = v220.detectDependencies(sample(), dir);
    const text = v220.formatDependencyReport(rep);
    assert.equal(text.includes('未On'), false, 'broken mixed-language translation: ' + text);
    const v220Titles = new Set(['Windows version', 'Processor architecture', 'Secure Boot', 'Desktop shortcut component', 'Windows XP Service Pack', 'com2com driver', 'Driver signature status']);
    const checked = rep.items.filter((i) => v220Titles.has(i.title));
    assert.ok(checked.length >= 4, 'expected v2.2.0 detection items');
    for (const item of checked) {
      assert.equal(/[\u3400-\u9fff]/.test(item.title + ' ' + item.detail), false, 'English item still contains Chinese: ' + item.title + ' — ' + item.detail);
    }
  } finally {
    v220.setUiLang('zh');
    rmSync(dir, { recursive: true, force: true });
  }
});

test('v2.2.0 legacyCom2ComProbeScript 对签名主体中的单引号做 PowerShell 转义', () => {
  const s = v220.legacyCom2ComProbeScript("O'Brien");
  assert.ok(s.includes("$expectedSigner = 'O''Brien'"), 'signer literal was not escaped');
});
