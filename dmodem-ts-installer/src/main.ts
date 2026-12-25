import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { initWin32 } from './win32';
import { detectDependencies, errorMessage, formatDependencyReport, performInstall, runModemWorker, runProbeCli, UserFacingError } from './core';
import { runInstaller } from './installer-ui';
import { runPanel } from './panel-ui';
import { applyCom2ComCore } from './com2com';
import { runCheckUpdateCli } from './update';
import { initUiLang, t, translate } from './i18n';
import { appExecutablePath } from './runtime';

function writeFatal(err: unknown): void {
  const file = path.join(os.tmpdir(), 'D-Modem-gui-fatal.log');
  const text = new Date().toISOString() + ' ' + (err instanceof Error ? (err.stack || err.message) : String(err)) + '\r\n';
  try { appendFileSync(file, text, 'utf8'); } catch { /* ignore */ }
}

function hideOwnedConsole(w: ReturnType<typeof initWin32>): void {
  try {
    const hwnd = Number(w.GetConsoleWindow());
    if (!hwnd) return;
    const buf = Buffer.alloc(64 * 4);
    const count = Number(w.GetConsoleProcessList(buf, 64));
    // 双击启动时控制台只属于本进程；隐藏它，避免安装向导背后出现黑框。
    // 若从已有终端启动则不动父控制台，以免把用户终端一起藏起来。
    if (count === 1) w.ShowWindow(hwnd, 0);
  } catch { /* 仅为体验优化，失败不影响 GUI */ }
}

async function main(): Promise<void> {
  initUiLang();
  const args = process.argv.slice(2);
  if (args[0] === '--probe-port') {
    process.exitCode = await runProbeCli(args.slice(1));
    return;
  }
  if (args[0] === '--check-update') {
    // 更新检查工作进程：--check-update <out.json> [url]。在子进程中做网络请求，GUI 用 WM_TIMER 轮询结果文件，不阻塞消息循环。
    process.exitCode = await runCheckUpdateCli(args[1] || '', args[2]);
    return;
  }
  if (args[0] === '--install-cli') {
    // 自动化/验收入口：--install-cli <plan.json> <result.json>；不创建窗口，不替代正常 GUI 向导。
    const planFile = args[1] || '';
    const outFile = args[2] || '';
    let ok = false;
    try {
      const plan = JSON.parse(readFileSync(planFile, 'utf8'));
      const installDir = String(plan.installDir || '');
      // 与 GUI 向导相同：安装前先做环境/端口/权限检测并把结果写入 logs\install.log。
      const report = detectDependencies(plan.config, installDir);
      if (!report.ok) throw new UserFacingError('依赖检测未通过：' + formatDependencyReport(report));
      const result = performInstall({
        installDir,
        config: report.config,
        progress: (fraction, message) => { try { process.stdout.write(Math.round(fraction * 100) + '% ' + message + '\n'); } catch { /* ignore */ } },
      });
      if (outFile) writeFileSync(outFile, JSON.stringify({ ok: true, result }, null, 2), 'utf8');
      ok = true;
    } catch (err) {
      try { if (outFile) writeFileSync(outFile, JSON.stringify({ ok: false, message: errorMessage(err) }, null, 2), 'utf8'); } catch { /* ignore */ }
      try { process.stderr.write('安装失败：' + errorMessage(err) + '\n'); } catch { /* ignore */ }
    }
    process.exitCode = ok ? 0 : 1;
    return;
  }
  if (args[0] === '--modem-worker') {
    const dir = args[1] || path.dirname(appExecutablePath());
    process.exitCode = await runModemWorker(dir);
    return;
  }
  if (args[0] === '--com2com-apply') {
    // 由安装器通过 ShellExecute Verb=RunAs 启动的提权助手：安装 com2com 驱动、创建虚拟串口对并注册调制解调器。
    const dir = args[1] || path.dirname(appExecutablePath());
    const resultFile = args[2] || '';
    try { const w0 = initWin32(); hideOwnedConsole(w0); } catch { /* 仅为隐藏控制台 */ }
    let result: Awaited<ReturnType<typeof applyCom2ComCore>> | null = null;
    try {
      result = await applyCom2ComCore(dir);
    } catch (err) {
      try {
        result = { ok: false, message: 'com2com 提权助手异常：' + (err instanceof Error ? err.message : String(err)), warnings: [], log: [], driverInstalled: false, driverSigner: '', dtePort: '', peerPort: '', modemAttached: false, modemPartial: false, modemMessage: '', createdPair: false, modemVerified: false, tutorialRequired: false, tutorialReasons: [] };
      } catch { /* ignore */ }
    }
    if (result && resultFile) { try { writeFileSync(resultFile, JSON.stringify(result, null, 2), 'utf8'); } catch { /* ignore */ } }
    process.exitCode = result?.ok ? 0 : 1;
    return;
  }
  const w = initWin32();
  hideOwnedConsole(w);
  if (args[0] === '--panel') {
    const dir = args[1] || path.dirname(appExecutablePath());
    runPanel(dir);
    return;
  }
  // 安装到目录后 exe 会改名为 D-Modem.exe；即使被直接双击（不带 --panel）也进入控制面板。
  const appExe = appExecutablePath();
  const isInstalledCopy = path.basename(appExe).toLowerCase() === 'd-modem.exe' && existsSync(path.join(path.dirname(appExe), 'config.env'));
  if (isInstalledCopy) {
    runPanel(path.dirname(appExe));
    return;
  }
  runInstaller();
}

void main().catch((err) => {
  writeFatal(err);
  try {
    const w = initWin32();
    w.MessageBoxW(0, t('D-Modem 无法启动：', 'D-Modem cannot start: ') + translate(errorMessage(err)) + t('\n\n详细信息已写入临时目录的 D-Modem-gui-fatal.log。', '\n\nDetails were written to D-Modem-gui-fatal.log in the temporary folder.'), 'D-Modem', 0x10);
  } catch { /* ignore */ }
  process.exitCode = 1;
});
