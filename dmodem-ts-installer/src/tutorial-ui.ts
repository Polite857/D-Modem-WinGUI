import { spawn } from 'node:child_process';
import { appendFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as os from 'node:os';
import * as path from 'node:path';
import * as sea from 'node:sea';
import { NativeWindow } from './ui';
import { num } from './win32';
import { probeCom2Com, modemReadinessProblems } from './com2com';
import { loadConfig } from './core';

const W = 1040;
const H = 848;
function tutorialDebug(msg: string): void {
  try { appendFileSync(path.join(os.tmpdir(), 'D-Modem-tutorial-debug.log'), new Date().toISOString() + ' ' + msg + '\r\n', 'utf8'); } catch { /* ignore */ }
}

const T = {
  title: 1001, sub: 1002, reasons: 1003, flow: 1004, props: 1005, status: 1006,
  bDev: 1010, bPhone: 1011, bCheck: 1012, bClose: 1013, step0: 1020,
};

/** 把内嵌的教程插图画到临时文件夹，用 Win32 的 LoadImageW/STM_SETIMAGE 显示。 */
function tutorialAsset(name: string): Buffer {
  if (sea.isSea()) return Buffer.from(sea.getRawAsset(name));
  return readFileSync(path.resolve(__dirname, '..', 'assets', name));
}

/**
 * 安装完成后立即弹出的“系统调制解调器设置教程”。
 * 当安装器无法自动完成 标准56000bps 调制解调器的绑定/配置时，由安装完成页自动创建并进入本窗口的消息循环。
 */
export class TutorialWindow extends NativeWindow {
  private peerPort = 'COM10';
  private dtePort = 'COM9';
  private bitmaps: number[] = [];

  constructor(opts: { installDir: string; reasons?: string[] }) {
    super({ title: 'D-Modem 系统调制解调器设置教程', baseWidth: W, baseHeight: H });
    this.onDestroyed = () => {
      for (const h of this.bitmaps) { try { this.w.DeleteObject(h); } catch { /* ignore */ } }
      this.bitmaps = [];
    };
    try {
      const c = loadConfig(opts.installDir);
      this.peerPort = c.com2comPeerPort || this.peerPort;
      this.dtePort = c.dteAddress || this.dtePort;
    } catch { /* 用默认端口文字 */ }
    this.onCommand = (id, notification) => this.handleCommand(id, notification);
    this.onCloseRequest = () => true;
    this.buildUi(opts.reasons || []);
  }

  private addBitmap(id: number, asset: string, x: number, y: number, w: number, h: number): void {
    try {
      const bytes = tutorialAsset(asset);
      const file = path.join(os.tmpdir(), 'D-Modem-tutorial-' + createHash('sha256').update(bytes).digest('hex').slice(0, 12) + '-' + asset);
      writeFileSync(file, bytes);
      try {
        const LoadImageW = this.w.user32.func('uintptr_t __stdcall LoadImageW(uintptr_t hInst, const wchar_t *name, uint type, int cx, int cy, uint fuLoad)');
        // 控件的像素大小由 addControl 按 this.scale 放大/缩小，位图也按同一比例加载，避免被裁切或留白。
        const cw = Math.max(1, Math.round(w * this.scale));
        const ch = Math.max(1, Math.round(h * this.scale));
        const hbmp = num(LoadImageW(0, file, 0 /* IMAGE_BITMAP */, cw, ch, 0x0010 /* LR_LOADFROMFILE */));
        if (!hbmp) { tutorialDebug('LoadImageW returned 0 for ' + file + ' err=' + (num(this.w.kernel32.func('uint32_t __stdcall GetLastError()')()) << 0)); return; }
        const hwnd = this.addControl('STATIC', id, '', x, y, w, h, 0x000E /* SS_BITMAP */, 0);
        const old = num(this.w.SendMessageW(hwnd, 0x0172 /* STM_SETIMAGE */, 0, hbmp));
        if (old) { try { this.w.DeleteObject(old); } catch { /* ignore */ } }
        this.bitmaps.push(hbmp);
        tutorialDebug('bitmap loaded ' + file + ' hbmp=' + hbmp + ' hwnd=' + hwnd);
      } finally {
        // v2.2.3: LoadImageW(LR_LOADFROMFILE) 返回的 HBITMAP 已经复制了像素数据，临时 BMP 文件
        // 在加载后就不再需要。立即删除，避免每次打开教程都在 %TEMP% 留下 2 个文件（旧 L8）。
        try { rmSync(file, { force: true }); } catch { /* ignore */ }
      }
    } catch (err) { tutorialDebug('addBitmap exception: ' + (err instanceof Error ? err.message : String(err))); /* 图片只是帮助理解；没有图也保留 6 步文字 */ }
  }

  private buildUi(reasons: string[]): void {
    this.addStatic(T.title, '系统调制解调器设置教程（自动绑定未完成）', 28, 14, 900, 38, { font: this.fontTitle, color: this.accentColor });
    this.addStatic(T.sub, 'D-Modem 已安装完成。下面的 6 步在设备管理器中手动设置一次系统调制解调器；完成后可用“重新检测绑定状态”复验。', 28, 53, 984, 24, { font: this.fontSmall, color: this.accentColor });
    const why = reasons.length ? ('未通过原因：' + reasons.join('；')) : '未通过原因：自动绑定或配置校验没有通过。';
    this.addStatic(T.reasons, why.slice(0, 420), 28, 78, 984, 42, { font: this.fontSmall, color: this.redColor });
    this.addBitmap(T.flow, 'tutorial-flow.bmp', 28, 124, 980, 150);
    this.addBitmap(T.props, 'tutorial-props.bmp', 28, 280, 980, 190);
    const steps = [
      '① 打开设备管理器并添加调制解调器\r\nWin+X → 设备管理器。\r\n菜单“操作”→ “添加旧版硬件”。\r\n下一步 → “安装我手动从列表选择的\r\n硬件（高级）”→ 下一步 → 类别选\r\n“调制解调器”→ 下一步。',
      '② 选择“标准 56000 bps 调制解调器”驱动\r\n厂商：“(标准调制解调器类型)”\r\n型号：“标准 56000 bps 调制解调器”\r\n（不要选“标准调制解调器”）\r\n下一步 → 下一步。',
      '③ 选择 D-Modem 对应的虚拟串口\r\n在端口列表选 ' + this.peerPort + '\r\n（D-Modem 的对端虚拟串口，不是\r\nD-Modem 自己占用的 ' + this.dtePort + '）\r\n下一步 → 完成。\r\n若没有该端口：确认 com0com 端口在。',
      '④ 设置初始化指令 ATX3\r\n设备管理器中双击“D-Modem (com2com)”\r\n→ 属性 → “高级”选项卡\r\n→ “额外的初始化命令”填 ATX3\r\n（不要带引号）→ 确定。',
      '⑤ 关闭硬件流控\r\n同一属性窗口 → “调制解调器”选项卡\r\n→ 取消勾选“硬件流控制”\r\n→ 确定。',
      '⑥ 验证调制解调器可用\r\nD-Modem 控制面板保持“运行中”。\r\n属性 → “诊断” → “查询调制解调器”。\r\n能查询到响应即成功。第三方传真软件\r\n选择“D-Modem (com2com)”调制解调器；\r\n发 AT+FCLASS=? 应返回 (0,1,2,2.0)。',
    ];
    const cols = [28, 364, 700];
    for (let i = 0; i < steps.length; i++) {
      const col = i % 3; const row = Math.floor(i / 3);
      this.addStatic(T.step0 + i, steps[i], cols[col], 480 + row * 136, 312, 130, { font: this.fontSmall });
    }
    this.addStatic(T.status, '手动完成后，点“重新检测绑定状态”复查：设备、驱动、ATX3 与硬件流控。', 28, 758, 720, 24, { font: this.fontSmall, color: this.mutedColor });
    this.addButton(T.bDev, '打开设备管理器', 28, 792, 150, 34);
    this.addButton(T.bPhone, '打开电话和调制解调器设置', 188, 792, 210, 34);
    this.addButton(T.bCheck, '重新检测绑定状态', 408, 792, 170, 34);
    this.addButton(T.bClose, '关闭教程', W - 148, 792, 120, 34);
  }

  private openTool(kind: 'devmgmt' | 'telephon'): void {
    try {
      const cmd = kind === 'devmgmt' ? 'Start-Process devmgmt.msc' : 'Start-Process telephon.cpl';
      const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { detached: true, stdio: 'ignore', windowsHide: true });
      child.on('error', () => { try { this.setControlText(T.status, '无法自动打开，请按上面的步骤手动操作。'); } catch { /* ignore */ } });
      child.unref();
    } catch { /* 用户也可以按教程手动打开 */ }
  }

  private recheck(): void {
    try {
      const env = probeCom2Com();
      const problems = modemReadinessProblems(env, this.peerPort);
      if (!problems.length) {
        this.setControlText(T.status, '✓ 复查通过：' + this.peerPort + ' 已绑定标准 56000 bps 调制解调器，ATX3 已设置，硬件流控已关闭。');
        this.setColor(T.status, this.greenColor);
      } else {
        this.setControlText(T.status, '仍未通过：' + problems.join('；'));
        this.setColor(T.status, this.redColor);
      }
    } catch (err) {
      this.setControlText(T.status, '复查失败：' + (err instanceof Error ? err.message : String(err)));
      this.setColor(T.status, this.redColor);
    }
  }

  private handleCommand(id: number, _notification: number): void {
    if (id === T.bDev) { this.openTool('devmgmt'); return; }
    if (id === T.bPhone) { this.openTool('telephon'); return; }
    if (id === T.bCheck) { this.recheck(); return; }
    if (id === T.bClose) { this.close(); return; }
  }
}
