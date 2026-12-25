/**
 * Windows 版本门槛与旧系统探测分支的纯函数（v2.2.0）。
 *
 * 发行矩阵：
 *   x64 内置 Node 版 / x64 NoNode 版：Windows Vista SP2+ x64（6.0.6002+，及 Windows 7/8/8.1/10/11 x64）
 *   x86 版：Windows XP SP2+（5.1.2600）及之后的 32 位 Windows
 *
 * Windows XP 的 build 号永远是 2600（SP1/SP2/SP3 相同），SP 版本另由 CSDVersion 判断
 * （见 windowsXpServicePackSupported）；Vista 的 build 号 6002 即 SP2。
 */

export interface ParsedWindowsRelease { major: number; minor: number; build: number; }

export function parseWindowsRelease(release: string): ParsedWindowsRelease {
  const parts = String(release || '').split('.');
  return { major: Number(parts[0] || '0') || 0, minor: Number(parts[1] || '0') || 0, build: Number(parts[2] || '0') || 0 };
}

/** 该 os.release() 与进程架构是否在 v2.2.0 的支持范围。arch 参数仅为单测可指定。 */
export function windowsReleaseSupported(release: string, arch: string = process.arch): boolean {
  if (arch !== 'x64' && arch !== 'ia32') return false;
  const v = parseWindowsRelease(release);
  if (arch === 'ia32') {
    // Windows XP x86（5.1.2600；SP2+ 另由 detectDependencies 的 CSDVersion 检查）
    if (v.major === 5) return v.minor === 1 && v.build >= 2600;
    // 32 位 Vista / 7 / 8 / 8.1 / 10 / 11
    return v.major >= 6;
  }
  // x64：Vista SP2（6.0.6002）/ 7 / 8 / 8.1 / 10 / 11。Windows XP x64（5.2）不在支持范围。
  if (v.major >= 10) return true;
  if (v.major === 6) {
    if (v.minor === 0) return v.build >= 6002;
    return v.build >= 7600;
  }
  return false;
}

export function windowsReleaseName(release: string): string {
  const v = parseWindowsRelease(release);
  if (v.major >= 10) return v.build >= 22000 ? 'Windows 11' : 'Windows 10';
  if (v.major === 6) {
    if (v.minor === 0) return 'Windows Vista';
    if (v.minor === 1) return 'Windows 7';
    return 'Windows 8 / 8.1';
  }
  if (v.major === 5 && v.minor === 1) return 'Windows XP';
  if (v.major === 5 && v.minor === 2) return 'Windows XP x64';
  return 'Windows ' + release;
}

/** Windows 8 / 8.1 / 10 / 11（6.2.9200+）：有 PowerShell 3+ 的 Get-CimInstance / Get-NetAdapter 等。 */
export function isModernWindowsRelease(release: string): boolean {
  const v = parseWindowsRelease(release);
  return v.major > 6 || (v.major === 6 && v.build >= 9200);
}

/**
 * 该环境是否使用 PowerShell 2.0 兼容探测脚本（WMI Get-WmiObject / 注册表 / 手写 JSON）。
 * - x86 版一律走 legacy 脚本（XP SP2 只有 PowerShell 2.0；32 位新系统也兼容）。
 * - x64 版只在 Vista / 7（6.0 / 6.1，无常驻的 PowerShell 3+ cmdlet）走 legacy；8+ 仍用现代脚本。
 */
export function windowsNeedsLegacyProbes(release: string, arch: string = process.arch): boolean {
  return arch === 'ia32' || !isModernWindowsRelease(release);
}

/** Windows XP 的 ServicePack 文本（registry CSDVersion，例如 'Service Pack 3'）是否 >= SP2。 */
export function windowsXpServicePackSupported(csdVersion: string): boolean {
  const m = /service\s*pack\s*(\d+)/i.exec(String(csdVersion || ''));
  if (!m) return false;
  return Number(m[1]) >= 2;
}

/** Windows XP 的 CSDVersion 是空/无 SP 文本时返回 0。 */
export function windowsXpServicePackNumber(csdVersion: string): number {
  const m = /service\s*pack\s*(\d+)/i.exec(String(csdVersion || ''));
  return m ? Number(m[1]) : 0;
}
