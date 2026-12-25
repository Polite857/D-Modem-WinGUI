/**
 * 运行形态相关：内置 Node SEA、开发时 `node out/main.cjs`、以及 v2.2.0 的
 * 「无内置 Node」x64 原生启动器（D-Modem-Setup-NoNode-x64.exe）。
 * 原生启动器会设置 DMODEM_APP_EXE 指向自己（安装后复制为 D-Modem.exe），
 * 然后以外部 Node.js 运行释放出来的 out/main.cjs。
 */
import * as path from 'node:path';

/** 用户可见的“应用可执行文件”：SEA/开发时是 process.execPath；NoNode 启动器模式下是启动器 exe。 */
export function appExecutablePath(): string {
  const v = (process.env.DMODEM_APP_EXE || '').trim();
  return v ? path.resolve(v) : process.execPath;
}

/** true：当前进程由 NoNode 原生启动器以外部 Node.js 托管。 */
export function isHostedByLauncher(): boolean {
  return !!((process.env.DMODEM_APP_EXE || '').trim());
}

/** 无内置 Node 的托管布局里主脚本的路径（out/main.cjs）。仅 hosted 模式用得到。 */
export function hostedMainScriptPath(): string {
  return path.resolve(__dirname, 'main.cjs');
}
