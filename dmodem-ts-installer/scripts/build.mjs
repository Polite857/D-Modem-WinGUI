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
const versionNums = VERSION.split('.').map(Number);
log('版本', VERSION);
const sha = (data) => createHash('sha256').update(data).digest('hex');
const expected = 'e42e255d8cac7808c198d9903b470332c4b71c2381152470fda6f8f5a7b57427';
const payloadPath = path.join(root, 'payload', 'dmodemd.exe');
const payload = fs.readFileSync(payloadPath);
if (sha(payload) !== expected) throw new Error('payload/dmodemd.exe 的 SHA-256 与预期不符；请使用未修改的 D-Modem 1.0.0 Windows 发行版主程序。');

const require = createRequire(import.meta.url);
const koffiPkg = path.dirname(require.resolve('@koromix/koffi-win32-x64/package.json'));
const koffiNode = path.join(koffiPkg, 'win32_x64', 'koffi.node');
if (!fs.existsSync(koffiNode)) throw new Error('找不到 koffi Windows x64 原生模块：' + koffiNode);
// 内置 JavaScript 引擎：Node Legacy v24.24.0（第三方为 Windows XP+ 构建的现代 Node.js）。
// 构建不再使用 Node 26 的 --build-sea：Node Legacy 基于 Node 24，需要 --experimental-sea-config + postject 注入。
const legacyExe = process.env.DMODEM_NODE_EXE || path.join(root, 'out', 'node-legacy', 'x64', 'node-v24.24.0-win-x64', 'node.exe');
if (!fs.existsSync(legacyExe)) throw new Error('找不到 Node Legacy node.exe：' + legacyExe + '\n请从 https://github.com/Alex313031/node-legacy/releases/tag/v24.24.0 下载 node-v24.24.0-win-x64.zip 并解压到 out/node-legacy/x64/node-v24.24.0-win-x64/，或用 DMODEM_NODE_EXE 指定。');
const legacyVersion = spawnSync(legacyExe, ['-p', 'process.versions.node'], { encoding: 'utf8' }).stdout.trim();
if (legacyVersion !== '24.24.0') throw new Error('DMODEM_NODE_EXE 必须是 Node Legacy v24.24.0（当前 ' + legacyVersion + '）');
const nodeExe = legacyExe;
log('内置引擎: Node Legacy v' + legacyVersion + ' | 构建宿主 Node ' + process.version, '| payload', payload.length, 'bytes | koffi', fs.statSync(koffiNode).size, 'bytes');
const postjectCli = path.join(root, 'node_modules', 'postject', 'dist', 'cli.js');
if (!fs.existsSync(postjectCli)) throw new Error('缺少 postject：请运行 npm install（Node 24 SEA 需要 postject 注入 NODE_SEA_BLOB）。');
const postjectPkg = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', 'postject', 'package.json'), 'utf8'));

const mainOut = path.join(root, 'out', 'main.cjs');
log('esbuild 打包 TypeScript → CommonJS');
await build({
  entryPoints: [path.join(root, 'src', 'main.ts')],
  outfile: mainOut,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  logLevel: 'info',
  sourcemap: false,
  legalComments: 'none',
});

log('用 rcedit 写入图标、版本信息与 PerMonitorV2 / Common Controls v6 / asInvoker 清单到 Node Legacy 模板');
// 注意：pe-library/resedit 替换图标会让 Base Relocation 表损坏（postject 会报 Relocation corrupted）。
// rcedit（electron/rcedit）编辑后的 Node Legacy 模板经 postject 注入无该警告；所以资源编辑统一用 rcedit。
const templateExe = path.join(root, 'build', 'node-resource-template.exe');
fs.copyFileSync(nodeExe, templateExe);
const rceditExe = path.join(root, 'node_modules', 'rcedit', 'bin', 'rcedit-x64.exe');
if (!fs.existsSync(rceditExe)) throw new Error('缺少 rcedit：请运行 npm install。');
const rceditArgs = [
  templateExe,
  '--set-icon', path.join(root, 'assets', 'dmodem.ico'),
  '--set-file-version', VERSION + '.0',
  '--set-product-version', VERSION + '.0',
  '--set-version-string', 'FileDescription', 'D-Modem-WinGUI 安装向导与控制面板',
  '--set-version-string', 'ProductName', 'D-Modem-WinGUI',
  '--set-version-string', 'CompanyName', 'D-Modem',
  '--set-version-string', 'FileVersion', VERSION,
  '--set-version-string', 'ProductVersion', VERSION,
  '--set-version-string', 'InternalName', 'D-Modem-WinGUI',
  '--set-version-string', 'OriginalFilename', 'D-Modem-Setup.exe',
  '--set-version-string', 'LegalCopyright', 'D-Modem ' + VERSION + ' · AGPL-3.0-only',
  '--application-manifest', path.join(root, 'assets', 'app.manifest'),
];
const rce = spawnSync(rceditExe, rceditArgs, { stdio: 'inherit', cwd: root });
if (rce.error) throw rce.error;
if (rce.status !== 0) throw new Error('rcedit 编辑资源失败，退出码 ' + rce.status);
log('Node 模板已写入', templateExe);


const seaAssets = path.join(root, 'build', 'sea-assets');
fs.mkdirSync(seaAssets, { recursive: true });
const assetKoffi = path.join(seaAssets, 'koffi.node');
const assetDmodemd = path.join(seaAssets, 'dmodemd.exe');
fs.copyFileSync(koffiNode, assetKoffi);
fs.copyFileSync(payloadPath, assetDmodemd);
// com2com（com0com 3.0.0.0，Microsoft WHCP 签名驱动 + 官方签名用户态工具）内嵌负载。
const com2comManifest = JSON.parse(fs.readFileSync(path.join(root, 'vendor', 'com2com', 'manifest.json'), 'utf8'));
const com2comAssets = {};
for (const [name, meta] of Object.entries(com2comManifest)) {
  const src = path.join(root, 'vendor', 'com2com', 'payload', name);
  const bytes = fs.readFileSync(src);
  if (bytes.length !== meta.bytes || sha(bytes) !== meta.sha256) throw new Error('vendor/com2com/payload/' + name + ' 的 SHA-256/长度与 manifest.json 不一致');
  const dest = path.join(seaAssets, 'com2com', name);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  com2comAssets['com2com/' + name] = dest;
}
log('com2com 负载: ' + Object.keys(com2comManifest).length + ' 个文件，' + Object.values(com2comManifest).reduce((a, m) => a + m.bytes, 0) + ' bytes');
// 安装后图文教程的两张示意图（内嵌，教程窗口用 LoadImageW 从临时文件显示）。
const tutorialAssets = {};
for (const name of ['tutorial-flow.bmp', 'tutorial-props.bmp']) {
  const src = path.join(root, 'assets', name);
  if (!fs.existsSync(src)) throw new Error('缺少教程图资源：' + src);
  const dest = path.join(seaAssets, name);
  fs.copyFileSync(src, dest);
  tutorialAssets[name] = dest;
}
log('教程图: ' + Object.keys(tutorialAssets).join(', '));
const outputExe = path.join(root, 'dist', 'D-Modem-Setup.exe');
const seaBlob = path.join(root, 'build', 'sea-prep.blob');
const seaConfigPath = path.join(root, 'build', 'sea-config.json');
const seaConfig = {
  main: mainOut,
  mainFormat: 'commonjs',
  output: seaBlob,
  disableExperimentalSEAWarning: true,
  useSnapshot: false,
  useCodeCache: true,
  assets: { 'dmodemd.exe': assetDmodemd, 'koffi.node': assetKoffi, ...com2comAssets, ...tutorialAssets },
};
fs.writeFileSync(seaConfigPath, JSON.stringify(seaConfig, null, 2));
if (fs.existsSync(seaBlob)) fs.rmSync(seaBlob, { force: true });
log('调用 Node Legacy --experimental-sea-config 生成 SEA blob');
const seaRun = spawnSync(nodeExe, ['--experimental-sea-config', seaConfigPath], { stdio: 'inherit', cwd: root });
if (seaRun.error) throw seaRun.error;
if (seaRun.status !== 0) throw new Error('node --experimental-sea-config 失败，退出码 ' + seaRun.status);
if (!fs.existsSync(seaBlob)) throw new Error('没有生成 SEA blob：' + seaBlob);
// Node 24 的 SEA 需要 postject 把 NODE_SEA_BLOB 注入已写好图标/版本/清单的 Node Legacy 模板。
// 顺序必须是：先改模板资源，再注入 blob；反过来的话资源编辑可能破坏注入的 blob。
fs.copyFileSync(templateExe, outputExe);
log('postject 注入 NODE_SEA_BLOB →', outputExe);
const inject = spawnSync(process.execPath, [postjectCli, outputExe, 'NODE_SEA_BLOB', seaBlob, '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'], { stdio: 'inherit', cwd: root });
if (inject.error) throw inject.error;
if (inject.status !== 0) throw new Error('postject 注入失败，退出码 ' + inject.status);

const finalBytes = fs.readFileSync(outputExe);
const checkExe = PELibrary.NtExecutable.from(finalBytes, { ignoreCert: true });
const checkRes = PELibrary.NtExecutableResource.from(checkExe);
const checkIcons = ResEdit.Resource.IconGroupEntry.fromEntries(checkRes.entries);
const checkVersions = ResEdit.Resource.VersionInfo.fromEntries(checkRes.entries);
const vInfo = checkVersions[0].getStringValues({ lang: 1033, codepage: 1200 });
log('产物:', outputExe);
log('大小:', finalBytes.length, 'bytes | subsystem:', checkExe.newHeader.optionalHeader.subsystem, '| icons:', checkIcons.map((g) => g.icons.length).join(','));
log('FileDescription:', vInfo.FileDescription, '| SHA-256:', sha(finalBytes));
if (checkExe.newHeader.optionalHeader.subsystem !== 3) throw new Error('模板子系统异常');
if (!vInfo.FileDescription?.includes('D-Modem')) throw new Error('版本信息写入失败');
const metadata = {
  product: 'D-Modem-WinGUI',
  version: VERSION,
  builtAt: new Date().toISOString(),
  node: process.version,
  engine: { name: 'Node Legacy', version: legacyVersion, source: 'https://github.com/Alex313031/node-legacy/releases/tag/v24.24.0', mode: 'experimental-sea-config + postject NODE_SEA_BLOB', postject: postjectPkg.version, templateSha256: sha(fs.readFileSync(templateExe)) },
  file: 'D-Modem-Setup.exe',
  bytes: finalBytes.length,
  sha256: sha(finalBytes),
  embedded: {
    dmodemd: { sha256: expected, bytes: payload.length },
    koffi: { version: JSON.parse(fs.readFileSync(path.join(root, 'node_modules', 'koffi', 'package.json'), 'utf8')).version, sha256: sha(fs.readFileSync(koffiNode)), bytes: fs.statSync(koffiNode).size },
    com2com: { version: '3.0.0.0', driverSigner: 'Microsoft Windows Hardware Compatibility Publisher', files: com2comManifest },
    tutorial: { flow: sha(fs.readFileSync(path.join(root, 'assets', 'tutorial-flow.bmp'))), props: sha(fs.readFileSync(path.join(root, 'assets', 'tutorial-props.bmp'))) },
  },
};
fs.writeFileSync(path.join(root, 'dist', 'build-info.json'), JSON.stringify(metadata, null, 2));
log('build-info.json 已写入');
