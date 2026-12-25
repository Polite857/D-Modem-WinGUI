import { build } from 'esbuild';
import * as PELibrary from 'pe-library';
import * as ResEdit from 'resedit';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
for (const d of ['out', 'build', 'dist']) fs.mkdirSync(path.join(root, d), { recursive: true });
const log = (...a) => console.log('[build]', ...a);
const VERSION = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
if (!/^\d+\.\d+\.\d+$/.test(VERSION)) throw new Error('package.json 的 version 必须是 x.y.z：' + VERSION);
const versionSrc = fs.readFileSync(path.join(root, 'src', 'version.ts'), 'utf8');
if (!versionSrc.includes("APP_VERSION = '" + VERSION + "'")) throw new Error('src/version.ts 的 APP_VERSION 与 package.json 的 version 不一致：' + VERSION);
log('版本', VERSION);
const sha = (data) => createHash('sha256').update(data).digest('hex');

const only = String(process.env.DMODEM_TARGETS || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
const want = (id) => only.length === 0 || only.includes(id);
log('构建目标:', only.length ? only.join(', ') : 'x64, x86, nonode（全部）');

const EXPECTED_X64 = 'e42e255d8cac7808c198d9903b470332c4b71c2381152470fda6f8f5a7b57427';
const EXPECTED_X86 = '28d65857f0330f0d43265e2131e96a7ae2d0b34f5ccf72df6f952575910c630a';
const EXPECTED_KOFFI_XP = '55f962c7c29b3b2621e63849c34e69d59090fcaed5144da7ae7aa8e61c1746fc';

const dmodemdX64 = path.join(root, 'payload', 'dmodemd.exe');
const dmodemdX86 = path.join(root, 'payload', 'dmodemd-x86.exe');
const b64 = fs.readFileSync(dmodemdX64);
if (sha(b64) !== EXPECTED_X64) throw new Error('payload/dmodemd.exe 的 SHA-256 与预期不符');
const b86 = fs.readFileSync(dmodemdX86);
if (sha(b86) !== EXPECTED_X86) throw new Error('payload/dmodemd-x86.exe 的 SHA-256 与预期不符');
const koffiXpPath = path.join(root, 'vendor', 'koffi-xp', 'koffi.node');
const koffiXp = fs.readFileSync(koffiXpPath);
if (sha(koffiXp) !== EXPECTED_KOFFI_XP) throw new Error('vendor/koffi-xp/koffi.node 的 SHA-256 与预期不符');
const koffiXpMeta = JSON.parse(fs.readFileSync(path.join(root, 'vendor', 'koffi-xp', 'meta.json'), 'utf8'));

const require = createRequire(import.meta.url);
const koffiPkg = path.dirname(require.resolve('@koromix/koffi-win32-x64/package.json'));
const koffiX64 = path.join(koffiPkg, 'win32_x64', 'koffi.node');
if (!fs.existsSync(koffiX64)) throw new Error('找不到 koffi Windows x64 原生模块：' + koffiX64);
const koffiVersion = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', 'koffi', 'package.json'), 'utf8')).version;

const postjectCli = path.join(root, 'node_modules', 'postject', 'dist', 'cli.js');
if (!fs.existsSync(postjectCli)) throw new Error('缺少 postject：请运行 npm install（Node 24 SEA 需要 postject 注入 NODE_SEA_BLOB）。');
const postjectPkg = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', 'postject', 'package.json'), 'utf8'));
const rceditExe = path.join(root, 'node_modules', 'rcedit', 'bin', 'rcedit-x64.exe');
if (!fs.existsSync(rceditExe)) throw new Error('缺少 rcedit：请运行 npm install。');

const mainOut = path.join(root, 'out', 'main.cjs');
log('esbuild 打包 TypeScript → CommonJS');
await build({
  entryPoints: [path.join(root, 'src', 'main.ts')], outfile: mainOut, bundle: true, platform: 'node', format: 'cjs',
  target: 'node24', logLevel: 'info', sourcemap: false, legalComments: 'none',
});

function rcedit(exePath, manifestPath, originalFilename, description) {
  const args = [
    exePath,
    '--set-icon', path.join(root, 'assets', 'dmodem.ico'),
    '--set-file-version', VERSION + '.0',
    '--set-product-version', VERSION + '.0',
    '--set-version-string', 'FileDescription', description,
    '--set-version-string', 'ProductName', 'D-Modem-WinGUI',
    '--set-version-string', 'CompanyName', 'D-Modem',
    '--set-version-string', 'FileVersion', VERSION,
    '--set-version-string', 'ProductVersion', VERSION,
    '--set-version-string', 'InternalName', 'D-Modem-WinGUI',
    '--set-version-string', 'OriginalFilename', originalFilename,
    '--set-version-string', 'LegalCopyright', 'D-Modem ' + VERSION + ' · AGPL-3.0-only',
    '--application-manifest', manifestPath,
  ];
  const r = spawnSync(rceditExe, args, { stdio: 'inherit', cwd: root });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error('rcedit 编辑资源失败，退出码 ' + r.status);
}

function readVersionExe(nodeExe) {
  const r = spawnSync(nodeExe, ['-p', 'process.versions.node'], { encoding: 'utf8' });
  if (r.error) throw r.error;
  return String(r.stdout || '').trim();
}

function verifySeaOutput(outFile, expectArch) {
  const finalBytes = fs.readFileSync(outFile);
  const checkExe = PELibrary.NtExecutable.from(finalBytes, { ignoreCert: true });
  const checkRes = PELibrary.NtExecutableResource.from(checkExe);
  const checkIcons = ResEdit.Resource.IconGroupEntry.fromEntries(checkRes.entries);
  const checkVersions = ResEdit.Resource.VersionInfo.fromEntries(checkRes.entries);
  const vInfo = checkVersions[0].getStringValues({ lang: 1033, codepage: 1200 });
  const opt = checkExe.newHeader.optionalHeader;
  let machine = 0;
  try { machine = checkExe.newHeader.fileHeader.machine; } catch { /* optional */ }
  log('产物:', outFile);
  log('大小:', finalBytes.length, 'bytes | subsystem:', opt.subsystem, '| subsystemVersion:', opt.majorSubsystemVersion + '.' + opt.minorSubsystemVersion, '| machine:', String(machine), '| icons:', checkIcons.map((g) => g.icons.length).join(','));
  log('FileDescription:', vInfo.FileDescription, '| SHA-256:', sha(finalBytes));
  if (opt.subsystem !== 3) throw new Error('模板子系统异常');
  if (!vInfo.FileDescription?.includes('D-Modem')) throw new Error('版本信息写入失败');
  if (expectArch === 'x86') {
    if (machine !== 0x14c) throw new Error('x86 产物 machine 不是 0x14c：' + machine);
    if (opt.majorSubsystemVersion !== 5 || opt.minorSubsystemVersion !== 1) throw new Error('x86 产物子系统版本不是 5.1：' + opt.majorSubsystemVersion + '.' + opt.minorSubsystemVersion);
  } else if (expectArch === 'x64') {
    if (machine !== 0x8664) throw new Error('x64 产物 machine 不是 0x8664：' + machine);
  }
  return finalBytes;
}

const com2comX64Manifest = JSON.parse(fs.readFileSync(path.join(root, 'vendor', 'com2com', 'manifest.json'), 'utf8'));
const com2comX86Manifest = JSON.parse(fs.readFileSync(path.join(root, 'vendor', 'com2com', 'xp-i386', 'manifest.json'), 'utf8'));

function stageCom2com(seaAssets, manifest, payloadDir) {
  const map = {};
  for (const [name, meta] of Object.entries(manifest)) {
    const src = path.join(payloadDir, name);
    const bytes = fs.readFileSync(src);
    if (bytes.length !== meta.bytes || sha(bytes) !== meta.sha256) throw new Error('com2com payload 的 SHA-256/长度与 manifest 不一致：' + src);
    const destDir = path.join(seaAssets, 'com2com');
    fs.mkdirSync(destDir, { recursive: true });
    const dest = path.join(destDir, name);
    fs.copyFileSync(src, dest);
    map['com2com/' + name] = dest;
  }
  return map;
}

const TARGET_SPECS = {
  x64: {
    outFile: 'D-Modem-Setup-x64.exe', infoFile: 'build-info.json', nodeExe: process.env.DMODEM_NODE_EXE || path.join(root, 'out', 'node-legacy', 'x64', 'node-v24.24.0-win-x64', 'node.exe'),
    manifest: path.join(root, 'assets', 'app.manifest'), dmodemd: dmodemdX64, dmodemdAsset: 'dmodemd.exe', expectedDmodemd: EXPECTED_X64,
    koffi: koffiX64, com2comManifest: com2comX64Manifest, com2comPayloadDir: path.join(root, 'vendor', 'com2com', 'payload'),
    signer: 'Microsoft Windows Hardware Compatibility Publisher', arch: 'x64',
  },
  x86: {
    outFile: 'D-Modem-Setup-x86.exe', infoFile: 'build-info-x86.json', nodeExe: process.env.DMODEM_NODE_X86_EXE || path.join(root, 'out', 'node-legacy', 'x86', 'node-v24.24.0-win-x86', 'node.exe'),
    manifest: path.join(root, 'assets', 'app-xp.manifest'), dmodemd: dmodemdX86, dmodemdAsset: 'dmodemd-x86.exe', expectedDmodemd: EXPECTED_X86,
    koffi: koffiXpPath, com2comManifest: com2comX86Manifest, com2comPayloadDir: path.join(root, 'vendor', 'com2com', 'xp-i386', 'payload'),
    signer: 'CyberCircuits', arch: 'ia32',
  },
};

async function buildSeaTarget(id) {
  const cfg = TARGET_SPECS[id];
  if (!fs.existsSync(cfg.nodeExe)) throw new Error('找不到 Node Legacy node.exe：' + cfg.nodeExe + '\n请从 https://github.com/Alex313031/node-legacy/releases/tag/v24.24.0 下载 node-v24.24.0-win-' + id + '.zip 并解压到 out/node-legacy/' + id + '/，或用环境变量指定。');
  const legacyVersion = readVersionExe(cfg.nodeExe);
  if (legacyVersion !== '24.24.0') throw new Error('Node Legacy 模板必须是 v24.24.0（当前 ' + legacyVersion + '）：' + cfg.nodeExe);
  log('[' + id + '] 内置引擎 Node Legacy v' + legacyVersion + '；模板 ' + cfg.nodeExe);

  const templateExe = path.join(root, 'build', 'node-resource-template-' + id + '.exe');
  fs.copyFileSync(cfg.nodeExe, templateExe);
  rcedit(templateExe, cfg.manifest, cfg.outFile, 'D-Modem-WinGUI 安装向导与控制面板');

  const seaAssets = path.join(root, 'build', 'sea-assets-' + id);
  fs.rmSync(seaAssets, { recursive: true, force: true });
  fs.mkdirSync(seaAssets, { recursive: true });
  const assets = {};
  const dmodemdAssetOut = path.join(seaAssets, cfg.dmodemdAsset);
  fs.copyFileSync(cfg.dmodemd, dmodemdAssetOut);
  assets[cfg.dmodemdAsset] = dmodemdAssetOut;
  const koffiOut = path.join(seaAssets, 'koffi.node');
  fs.copyFileSync(cfg.koffi, koffiOut);
  assets['koffi.node'] = koffiOut;
  Object.assign(assets, stageCom2com(seaAssets, cfg.com2comManifest, cfg.com2comPayloadDir));
  for (const name of ['tutorial-flow.bmp', 'tutorial-props.bmp']) {
    const src = path.join(root, 'assets', name);
    const dest = path.join(seaAssets, name);
    fs.copyFileSync(src, dest);
    assets[name] = dest;
  }
  log('[' + id + '] SEA assets: ' + Object.keys(assets).length + ' 个（com2com ' + Object.keys(cfg.com2comManifest).length + ' 文件，' + Object.values(cfg.com2comManifest).reduce((a, m) => a + m.bytes, 0) + ' bytes）');

  const seaBlob = path.join(root, 'build', 'sea-prep-' + id + '.blob');
  const seaConfigPath = path.join(root, 'build', 'sea-config-' + id + '.json');
  fs.writeFileSync(seaConfigPath, JSON.stringify({ main: mainOut, mainFormat: 'commonjs', output: seaBlob, disableExperimentalSEAWarning: true, useSnapshot: false, useCodeCache: true, assets }, null, 2));
  if (fs.existsSync(seaBlob)) fs.rmSync(seaBlob, { force: true });
  const seaRun = spawnSync(cfg.nodeExe, ['--experimental-sea-config', seaConfigPath], { stdio: 'inherit', cwd: root });
  if (seaRun.error) throw seaRun.error;
  if (seaRun.status !== 0) throw new Error('node --experimental-sea-config 失败，退出码 ' + seaRun.status);
  if (!fs.existsSync(seaBlob)) throw new Error('没有生成 SEA blob：' + seaBlob);

  const outputExe = path.join(root, 'dist', cfg.outFile);
  fs.copyFileSync(templateExe, outputExe);
  log('[' + id + '] postject 注入 NODE_SEA_BLOB → ' + outputExe);
  const inject = spawnSync(process.execPath, [postjectCli, outputExe, 'NODE_SEA_BLOB', seaBlob, '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'], { stdio: 'inherit', cwd: root });
  if (inject.error) throw inject.error;
  if (inject.status !== 0) throw new Error('postject 注入失败，退出码 ' + inject.status);

  const finalBytes = verifySeaOutput(outputExe, cfg.arch);
  const meta = {
    product: 'D-Modem-WinGUI', version: VERSION, target: id, arch: cfg.arch, builtAt: new Date().toISOString(), node: process.version,
    engine: { name: 'Node Legacy', version: legacyVersion, arch: cfg.arch, source: 'https://github.com/Alex313031/node-legacy/releases/tag/v24.24.0', mode: 'experimental-sea-config + postject NODE_SEA_BLOB', postject: postjectPkg.version, templateSha256: sha(fs.readFileSync(templateExe)) },
    file: cfg.outFile, bytes: finalBytes.length, sha256: sha(finalBytes),
    requirements: id === 'x86' ? 'Windows XP SP2+ x86 (also later 32-bit Windows)' : 'Windows Vista SP2+ x64',
    embedded: {
      dmodemd: { sha256: cfg.expectedDmodemd, bytes: fs.statSync(cfg.dmodemd).size, arch: cfg.arch },
      koffi: { version: id === 'x86' ? koffiXpMeta.version : koffiVersion, sha256: sha(fs.readFileSync(cfg.koffi)), bytes: fs.statSync(cfg.koffi).size, rebuiltForXp: id === 'x86' },
      com2com: { version: '3.0.0.0', driverSigner: cfg.signer, arch: cfg.arch, files: cfg.com2comManifest },
      tutorial: { flow: sha(fs.readFileSync(path.join(root, 'assets', 'tutorial-flow.bmp'))), props: sha(fs.readFileSync(path.join(root, 'assets', 'tutorial-props.bmp'))) },
    },
  };
  fs.writeFileSync(path.join(root, 'dist', cfg.infoFile), JSON.stringify(meta, null, 2));
  log('[' + id + '] build-info → dist/' + cfg.infoFile);
  return meta;
}

function findCompiler() {
  const candidates = [process.env.DMODEM_GXX, path.join(root, '..', 'toolchain', 'w64devkit', 'bin', 'g++.exe'), 'g++'];
  for (const c of candidates) {
    if (!c) continue;
    if (c === 'g++' || fs.existsSync(c)) return c;
  }
  throw new Error('找不到 x64 C++ 编译器（w64devkit g++）。可用 DMODEM_GXX 指定。');
}

function wideLiteral(s) {
  return 'L"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

async function buildNoNodeTarget() {
  const hosted = path.join(root, 'build', 'nonode-hosted');
  fs.rmSync(hosted, { recursive: true, force: true });
  fs.mkdirSync(hosted, { recursive: true });
  const specs = [];
  const add = (rel, src) => {
    const dest = path.join(hosted, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
    specs.push({ rel, dest, sha: sha(fs.readFileSync(dest)), bytes: fs.statSync(dest).size });
  };
  add('out\\main.cjs', mainOut);
  add('payload\\dmodemd.exe', dmodemdX64);
  add('node_modules\\@koromix\\koffi-win32-x64\\win32_x64\\koffi.node', koffiX64);
  for (const name of Object.keys(com2comX64Manifest)) add('vendor\\com2com\\payload\\' + name, path.join(root, 'vendor', 'com2com', 'payload', name));
  for (const name of ['tutorial-flow.bmp', 'tutorial-props.bmp']) add('assets\\' + name, path.join(root, 'assets', name));
  log('[nonode] hosted 资产: ' + specs.length + ' 个');

  const buildId = VERSION + '-' + sha(specs.map((s) => s.sha).join('|')).slice(0, 12);
  const hdr = ['#pragma once',
    '#define DMODEM_BUILD_ID ' + wideLiteral(buildId),
    '#define DMODEM_ASSET_COUNT ' + specs.length,
    'struct DModemAssetInfo { int id; const wchar_t *path; };',
    'static const DModemAssetInfo kAssets[DMODEM_ASSET_COUNT] = {'];
  specs.forEach((s, i) => hdr.push('  {' + (1001 + i) + ', ' + wideLiteral(s.rel) + '},'));
  hdr.push('};', 'static const int kAssetCount = DMODEM_ASSET_COUNT;', '');
  fs.writeFileSync(path.join(root, 'build', 'nonode-assets.h'), hdr.join('\n'));

  const rc = specs.map((s, i) => (1001 + i) + ' RCDATA "' + s.dest.replace(/\\/g, '/') + '"').join('\n') + '\n';
  const rcPath = path.join(root, 'build', 'nonode-launcher.rc');
  fs.writeFileSync(rcPath, rc);

  const gxx = findCompiler();
  const wres = path.join(path.dirname(gxx), 'windres.exe');
  const resObj = path.join(root, 'build', 'nonode-launcher-res.o');
  const resRun = spawnSync(fs.existsSync(wres) ? wres : 'windres', ['-O', 'coff', '-i', rcPath, '-o', resObj], { stdio: 'inherit' });
  if (resRun.error) throw resRun.error;
  if (resRun.status !== 0) throw new Error('windres 失败，退出码 ' + resRun.status);

  const outputExe = path.join(root, 'dist', 'D-Modem-Setup-NoNode-x64.exe');
  const gArgs = ['-std=c++17', '-O2', '-s', '-static', '-municode', '-DUNICODE', '-D_UNICODE',
    '-I', path.join(root, 'build'),
    path.join(root, 'launcher', 'nonode-launcher.cpp'), resObj, '-o', outputExe,
    '-Wl,--major-subsystem-version=6,--minor-subsystem-version=0', '-Wl,--major-os-version=6,--minor-os-version=0'];
  log('[nonode] 编译原生 x64 启动器 → ' + outputExe);
  const cc = spawnSync(gxx, gArgs, { stdio: 'inherit' });
  if (cc.error) throw cc.error;
  if (cc.status !== 0) throw new Error('g++ 编译 NoNode 启动器失败，退出码 ' + cc.status);

  // Icon / version info / manifest (the resource section with the RCDATA assets must survive rcedit).
  rcedit(outputExe, path.join(root, 'assets', 'app.manifest'), 'D-Modem-Setup-NoNode-x64.exe', 'D-Modem-WinGUI 安装向导与控制面板（NoNode x64）');

  const finalBytes = fs.readFileSync(outputExe);
  const checkExe = PELibrary.NtExecutable.from(finalBytes, { ignoreCert: true });
  const checkRes = PELibrary.NtExecutableResource.from(checkExe);
  let rcdata = 0;
  try { rcdata = checkRes.entries.filter((e) => e.type === 10).length; } catch { /* optional */ }
  log('[nonode] 大小:', finalBytes.length, '| SHA-256:', sha(finalBytes), '| RCDATA entries:', rcdata);
  if (rcdata !== specs.length) throw new Error('[nonode] rcedit 后 RCDATA 条目数量异常：预期 ' + specs.length + '，实测 ' + rcdata);

  const meta = {
    product: 'D-Modem-WinGUI', version: VERSION, target: 'x64-nonode', arch: 'x64', builtAt: new Date().toISOString(), node: process.version,
    engine: { name: 'external Node.js (no bundled runtime)', requires: 'Node.js >= 20.12 (node:sea); tested with Node.js v26.14.0', launcher: 'native x64 C++ launcher (launcher/nonode-launcher.cpp)', buildId, bundledNode: false },
    file: 'D-Modem-Setup-NoNode-x64.exe', bytes: finalBytes.length, sha256: sha(finalBytes),
    requirements: 'Windows Vista SP2+ x64; requires a user supplied Node.js 20.12 or newer',
    embedded: {
      mainCjs: { sha256: specs[0].sha, bytes: specs[0].bytes },
      dmodemd: { sha256: EXPECTED_X64, bytes: b64.length },
      koffi: { version: koffiVersion, sha256: sha(fs.readFileSync(koffiX64)), bytes: fs.statSync(koffiX64).size },
      com2com: { version: '3.0.0.0', driverSigner: 'Microsoft Windows Hardware Compatibility Publisher', files: com2comX64Manifest },
      tutorial: { flow: sha(fs.readFileSync(path.join(root, 'assets', 'tutorial-flow.bmp'))), props: sha(fs.readFileSync(path.join(root, 'assets', 'tutorial-props.bmp'))) },
    },
    launcher: { source: 'launcher/nonode-launcher.cpp', sha256: sha(fs.readFileSync(path.join(root, 'launcher', 'nonode-launcher.cpp'))), buildId, assets: specs.length },
    extractedLayout: '%LOCALAPPDATA%\\D-Modem\\hosted\\' + buildId,
  };
  fs.writeFileSync(path.join(root, 'dist', 'build-info-nonode.json'), JSON.stringify(meta, null, 2));
  log('[nonode] build-info → dist/build-info-nonode.json');
  return meta;
}

const metas = {};
if (want('x64')) metas.x64 = await buildSeaTarget('x64');
if (want('x86')) metas.x86 = await buildSeaTarget('x86');
if (want('nonode')) metas.nonode = await buildNoNodeTarget();

// 便捷汇总（README / dmodem.json / 报告取值）：三个文件目前都在 dist 里时写 dist/build-info-all.json。
const allFiles = [
  ['x64', 'D-Modem-Setup-x64.exe', 'Windows Vista SP2+ x64（内置 Node Legacy v24.24.0）'],
  ['x86', 'D-Modem-Setup-x86.exe', 'Windows XP SP2+ x86（内置 Node Legacy v24.24.0）'],
  ['x64-nonode', 'D-Modem-Setup-NoNode-x64.exe', 'Windows Vista SP2+ x64；需要外部 Node.js >= 20.12'],
];
const present = [];
for (const [id, file, req] of allFiles) {
  const p = path.join(root, 'dist', file);
  if (fs.existsSync(p)) { const bytes = fs.readFileSync(p); present.push({ id, file, bytes: bytes.length, sha256: sha(bytes), requirements: req }); }
}
if (present.length) fs.writeFileSync(path.join(root, 'dist', 'build-info-all.json'), JSON.stringify({ product: 'D-Modem-WinGUI', version: VERSION, builtAt: new Date().toISOString(), artifacts: present }, null, 2));
log('构建完成；dist 产物:', present.map((p) => p.file + ' (' + p.bytes + ' B)').join(' | '));
