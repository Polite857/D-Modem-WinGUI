import { appendFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { initWin32, C, rgb, num, type Win32Api } from './win32';
import { translate } from './i18n';

export interface NativeWindowOptions {
  title: string;
  baseWidth: number;
  baseHeight: number;
  bgColor?: number;
}

export interface ControlHandle {
  hwnd: number;
  kind: string;
  /** 文本可自动缩字号时记录宽度（设计单位）与候选字体。 */
  fit?: { width: number; candidates: number[] };
}

/** Window class names must be unique in one process: the installer plus its tutorial window. */
let nativeWindowSeq = 0;

/**
 * 轻量 Win32 原生窗口基类：只使用 user32/gdi32/comctl32，不使用 WebView、浏览器或 Electron。
 * 所有控件通过 Win32 CreateWindowExW 创建；koffi 的注册回调把消息分派给 TypeScript。
 */
export class NativeWindow {
  readonly w: Win32Api;
  hwnd = 0;
  scale = 1;
  width = 0;
  height = 0;
  baseWidth: number;
  baseHeight: number;
  title: string;
  bgColor: number;
  textColor = rgb(27, 36, 50);
  mutedColor = rgb(89, 103, 122);
  accentColor = rgb(18, 78, 170);
  greenColor = rgb(12, 120, 77);
  orangeColor = rgb(166, 84, 0);
  redColor = rgb(184, 38, 38);
  fontTitle = 0;
  fontHeading = 0;
  fontBody = 0;
  fontSmall = 0;
  fontButton = 0;
  fontBold = 0;
  fontLog = 0;
  fontTiny = 0;
  onCommand: ((id: number, notification: number, lParam: number) => void) | null = null;
  onTimer: ((id: number) => void) | null = null;
  onCloseRequest: (() => boolean) | null = null;
  onDestroyed: (() => void) | null = null;

  private controls = new Map<number, ControlHandle>();
  private hwndToId = new Map<number, number>();
  private colors = new Map<number, number>();
  private classAtom = 0;
  private hInstance = 0;
  private className = 'DModemTsNativeWindow_' + process.pid + '_' + (++nativeWindowSeq);
  private wndProcPtr: bigint | null = null;
  private getLastErrorFunc: any = null;
  private bgBrush = 0;
  private createdBrush = false;
  private running = false;
  private measureApi: any = null;
  private uiErrorFile = path.join(os.tmpdir(), 'dmodem-ui-error-' + process.pid + '.log');
  /** v2.2.1: own capture-based move/size state; never run DefWindowProcW's modal drag loop. */
  private dragState: {
    mode: 'move' | 'size'; edge: number;
    startX: number; startY: number;
    left: number; top: number; right: number; bottom: number;
  } | null = null;
  /** Nested modal dialogs are deferred to the outer JS loop to bound Koffi callback depth. */
  private modalDepth = 0;
  private deferredDialogs: Array<{ text: string; caption: string; flags: number }> = [];

  constructor(opts: NativeWindowOptions) {
    this.w = initWin32();
    this.getLastErrorFunc = this.w.kernel32.func('uint __stdcall GetLastError()');
    this.title = translate(opts.title);
    this.baseWidth = opts.baseWidth;
    this.baseHeight = opts.baseHeight;
    this.bgColor = opts.bgColor ?? rgb(255, 255, 255);
    this.bgBrush = num(this.w.CreateSolidBrush(this.bgColor));
    this.createdBrush = true;
    this.hInstance = num(this.w.GetModuleHandleW(null));

    let work = { left: 0, top: 0, right: 0, bottom: 0 };
    let workOk = false;
    try { workOk = num(this.w.SystemParametersInfoW(C.SPI_GETWORKAREA, 0, work, 0)) !== 0; } catch { /* fallback */ }
    const scrW = num(this.w.GetSystemMetrics(C.SM_CXSCREEN)) || 1920;
    const scrH = num(this.w.GetSystemMetrics(C.SM_CYSCREEN)) || 1080;
    if (!workOk || work.right - work.left < 600 || work.bottom - work.top < 400) work = { left: 0, top: 0, right: scrW, bottom: scrH };
    const workW = work.right - work.left;
    const workH = work.bottom - work.top;
    const dpi = num(this.w.GetDpiForSystem()) || 96;
    this.scale = Math.min(dpi / 96, (workW * 0.96) / this.baseWidth, (workH * 0.94) / this.baseHeight);
    if (!Number.isFinite(this.scale) || this.scale <= 0.5) this.scale = 1;

    const style = (C.WS_CAPTION | C.WS_SYSMENU | C.WS_MINIMIZEBOX) >>> 0;
    const exStyle = 0;
    const rc = { left: 0, top: 0, right: Math.round(this.baseWidth * this.scale), bottom: Math.round(this.baseHeight * this.scale) };
    num(this.w.AdjustWindowRectEx(rc, style, 0, exStyle));
    this.width = rc.right - rc.left;
    this.height = rc.bottom - rc.top;
    const x = work.left + Math.max(0, Math.floor((workW - this.width) / 2));
    const y = work.top + Math.max(0, Math.floor((workH - this.height) / 2));

    this.wndProcPtr = this.w.k.register((hwnd: any, msg: number, wParam: any, lParam: any) => this.windowProc(num(hwnd), msg, num(wParam), num(lParam), true), this.w.k.pointer(this.w.WndProcProto));
    const wc = {
      cbSize: this.w.k.sizeof(this.w.WNDCLASSEXW), style: 0, lpfnWndProc: this.wndProcPtr,
      cbClsExtra: 0, cbWndExtra: 0, hInstance: this.hInstance, hIcon: num(this.w.LoadIconW(this.hInstance, 1)),
      hCursor: num(this.w.LoadCursorW(0, 32512)), hbrBackground: this.bgBrush, lpszMenuName: null,
      lpszClassName: this.className, hIconSm: num(this.w.LoadIconW(this.hInstance, 1)),
    };
    const atomRaw = this.w.RegisterClassExW(wc);
    this.classAtom = num(atomRaw);
    if (!this.classAtom) throw new Error('无法注册 Win32 窗口类（错误码 ' + this.lastError() + '）');
    this.hwnd = num(this.w.CreateWindowExW(exStyle, this.className, this.title, style, x, y, this.width, this.height, 0, 0, this.hInstance, null));
    if (!this.hwnd) throw new Error('无法创建 Win32 窗口（错误码 ' + this.lastError() + '）');

    this.fontTitle = this.makeFont(26, 700);
    this.fontHeading = this.makeFont(20, 700);
    this.fontBody = this.makeFont(15, 400);
    this.fontSmall = this.makeFont(13, 400);
    this.fontButton = this.makeFont(15, 400);
    this.fontBold = this.makeFont(15, 600);
    this.fontLog = this.makeFont(13, 400);
    this.fontTiny = this.makeFont(12, 400);
  }

  private lastError(): number {
    try { return num(this.getLastErrorFunc()); } catch { return 0; }
  }

  private makeFont(size: number, weight: number): number {
    const h = -Math.max(8, Math.round(size * this.scale));
    return num(this.w.CreateFontW(h, 0, 0, 0, weight, 0, 0, 0, 1, 0, 0, 5, 0, 'Microsoft YaHei UI'));
  }

  private px(v: number): number { return Math.round(v * this.scale); }

  protected addControl(kind: string, id: number, text: string, x: number, y: number, w: number, h: number, style: number, font = this.fontBody, parent = 0): number {
    const parentHwnd = parent || this.hwnd;
    const hwnd = num(this.w.CreateWindowExW(0, kind, text, (style | C.WS_CHILD | C.WS_VISIBLE) >>> 0, this.px(x), this.px(y), this.px(w), this.px(h), parentHwnd, id, this.hInstance, null));
    if (!hwnd) throw new Error('无法创建控件 ' + kind + '（ID ' + id + '，错误码 ' + this.lastError() + '）');
    this.controls.set(id, { hwnd, kind });
    this.hwndToId.set(hwnd, id);
    if (font) this.w.SendMessageW(hwnd, C.WM_SETFONT, num(font), 1);
    return hwnd;
  }

  /** GDI 文字宽度测量（用于英文界面自动缩小过长标签的字体，避免被控件裁切/重叠）。失败时返回 0（退回原字号）。 */
  private textPixelWidth(text: string, font: number): number {
    try {
      if (!this.measureApi) {
        const SIZE = this.w.k.struct('DModemTextSize', { cx: 'int32_t', cy: 'int32_t' });
        this.measureApi = {
          SIZE,
          GetDC: this.w.user32.func('uintptr_t __stdcall GetDC(uintptr_t hwnd)'),
          ReleaseDC: this.w.user32.func('int __stdcall ReleaseDC(uintptr_t hwnd, uintptr_t hdc)'),
          SelectObject: this.w.gdi32.func('uintptr_t __stdcall SelectObject(uintptr_t hdc, uintptr_t obj)'),
          GetTextExtentPoint32W: this.w.gdi32.func('int __stdcall GetTextExtentPoint32W(uintptr_t hdc, const wchar_t *s, int len, _Out_ DModemTextSize *sz)'),
        };
      }
      const m = this.measureApi;
      const hdc = num(m.GetDC(0));
      if (!hdc) return 0;
      try {
        const old = m.SelectObject(hdc, font);
        const sz = { cx: 0, cy: 0 };
        m.GetTextExtentPoint32W(hdc, text, text.length, sz);
        m.SelectObject(hdc, old);
        return num(sz.cx);
      } finally { m.ReleaseDC(0, hdc); }
    } catch { return 0; }
  }

  /** 在候选字号中挑第一个能放进控件宽度的字体；都放不下就选最小号。 */
  private fitFont(label: string, w: number, candidates: number[]): number {
    const seen = new Set<number>();
    const list: number[] = [];
    for (const f of candidates) { if (f && !seen.has(f)) { seen.add(f); list.push(f); } }
    if (!list.length) return this.fontBody;
    const limit = Math.max(40, this.px(w) - this.px(24));
    const lines = label.split(/\r?\n/);
    for (const f of list) {
      let widest = 0;
      for (const line of lines) widest = Math.max(widest, this.textPixelWidth(line, f));
      if (widest <= limit) return f;
    }
    return list[list.length - 1];
  }

  /** 记住控件可用于后续 setControlText 动态文本的字号适配参数。 */
  private rememberFit(id: number, width: number, candidates: number[]): void {
    const c = this.controls.get(id);
    if (!c) return;
    const seen = new Set<number>();
    const list: number[] = [];
    for (const f of candidates) { if (f && !seen.has(f)) { seen.add(f); list.push(f); } }
    if (list.length) c.fit = { width, candidates: list };
  }

  addStatic(id: number, text: string, x: number, y: number, w: number, h: number, opts: { font?: number; color?: number; align?: 'left' | 'center' | 'right'; noPrefix?: boolean } = {}): number {
    const align = opts.align === 'right' ? 2 : opts.align === 'center' ? 1 : 0;
    const style = (C.SS_NOPREFIX | align) >>> 0;
    const label = translate(text);
    // 中文标签短、英文长：英文模式自动缩小过长标签的字体，避免被裁切或压到相邻控件。
    const baseFont = opts.font ?? this.fontBody;
    const font = this.fitFont(label, w, [baseFont, this.fontSmall, this.fontTiny]);
    const hwnd = this.addControl('STATIC', id, label, x, y, w, h, style, font);
    this.rememberFit(id, w, [baseFont, this.fontSmall, this.fontTiny]);
    if (opts.color !== undefined) this.colors.set(id, opts.color);
    return hwnd;
  }

  addGroupBox(id: number, text: string, x: number, y: number, w: number, h: number): number {
    const label = translate(text);
    const font = this.fitFont(label, w, [this.fontBold, this.fontSmall, this.fontTiny]);
    this.rememberFit(id, w, [this.fontBold, this.fontSmall, this.fontTiny]);
    return this.addControl('BUTTON', id, label, x, y, w, h, C.BS_GROUPBOX, font);
  }

  addButton(id: number, text: string, x: number, y: number, w: number, h: number, opts: { font?: number; default?: boolean } = {}): number {
    const style = (opts.default ? C.BS_DEFPUSHBUTTON : C.BS_PUSHBUTTON) | C.WS_TABSTOP;
    const label = translate(text);
    const font = this.fitFont(label, w, [opts.font ?? this.fontButton, this.fontSmall, this.fontTiny]);
    this.rememberFit(id, w, [opts.font ?? this.fontButton, this.fontSmall, this.fontTiny]);
    return this.addControl('BUTTON', id, label, x, y, w, h, style, font);
  }

  addEdit(id: number, text: string, x: number, y: number, w: number, h: number, opts: { password?: boolean; multiline?: boolean; readOnly?: boolean; number?: boolean; font?: number; noBorder?: boolean; verticalScroll?: boolean } = {}): number {
    let style = (opts.noBorder ? 0 : C.WS_BORDER) | C.WS_TABSTOP;
    if (opts.multiline) style = (style & ~C.WS_TABSTOP) | C.ES_MULTILINE | C.ES_AUTOVSCROLL | (opts.verticalScroll ? C.WS_VSCROLL : 0);
    else style |= C.ES_AUTOHSCROLL;
    if (opts.password) style |= C.ES_PASSWORD;
    if (opts.readOnly) style |= C.ES_READONLY;
    if (opts.number) style |= C.ES_NUMBER;
    if (opts.multiline) style |= C.ES_NOHIDESEL;
    return this.addControl('EDIT', id, text, x, y, w, h, style >>> 0, opts.font ?? this.fontBody);
  }

  addCheckbox(id: number, text: string, x: number, y: number, w: number, h: number, checked: boolean, font = this.fontBody): number {
    const label = translate(text);
    const fitted = this.fitFont(label, w - 18, [font, this.fontSmall, this.fontTiny]);
    const hwnd = this.addControl('BUTTON', id, label, x, y, w, h, (C.BS_AUTOCHECKBOX | C.WS_TABSTOP) >>> 0, fitted);
    this.rememberFit(id, w - 18, [font, this.fontSmall, this.fontTiny]);
    this.w.SendMessageW(hwnd, C.BM_SETCHECK, checked ? 1 : 0, 0);
    return hwnd;
  }

  addCombo(id: number, items: string[], selectedIndex: number, x: number, y: number, w: number, dropdownHeight = 180): number {
    const hwnd = this.addControl('COMBOBOX', id, '', x, y, w, dropdownHeight, (C.CBS_DROPDOWNLIST | C.WS_VSCROLL | C.WS_TABSTOP) >>> 0, this.fontBody);
    for (const item of items) this.w.SendMessageStrW(hwnd, C.CB_ADDSTRING, 0, translate(item));
    this.w.SendMessageW(hwnd, C.CB_SETCURSEL, Math.max(0, selectedIndex), 0);
    return hwnd;
  }

  addProgress(id: number, x: number, y: number, w: number, h: number): number {
    const hwnd = this.addControl('msctls_progress32', id, '', x, y, w, h, 1 /* PBS_SMOOTH */ >>> 0, this.fontSmall);
    this.w.SendMessageW(hwnd, C.PBM_SETRANGE32, 0, 100);
    this.w.SendMessageW(hwnd, C.PBM_SETPOS, 0, 0);
    return hwnd;
  }

  setControlText(id: number, text: string): void {
    const c = this.controls.get(id);
    if (!c) return;
    // 只翻译显示文本；EDIT 控件里是配置值（主机名、密码等），必须保持原样。
    const label = c.kind === 'EDIT' ? text : translate(text);
    if (c.fit) this.w.SendMessageW(c.hwnd, C.WM_SETFONT, num(this.fitFont(label, c.fit.width, c.fit.candidates)), 1);
    this.w.SetWindowTextW(c.hwnd, label);
    this.w.InvalidateRect(c.hwnd, null, 1);
    this.w.UpdateWindow(c.hwnd);
  }

  /** 不翻译地设置显示文本（语言切换按钮等本身需要原样显示的标签用）。 */
  setControlTextRaw(id: number, text: string): void {
    const c = this.controls.get(id);
    if (!c) return;
    if (c.fit) this.w.SendMessageW(c.hwnd, C.WM_SETFONT, num(this.fitFont(text, c.fit.width, c.fit.candidates)), 1);
    this.w.SetWindowTextW(c.hwnd, text);
    this.w.InvalidateRect(c.hwnd, null, 1);
    this.w.UpdateWindow(c.hwnd);
  }

  /** 更新只读展示型 EDIT（报告、完成摘要）；与配置输入框不同，这些文本需要翻译。 */
  setDisplayText(id: number, text: string): void {
    const c = this.controls.get(id);
    if (!c) return;
    this.w.SetWindowTextW(c.hwnd, translate(text));
    this.w.InvalidateRect(c.hwnd, null, 1);
    this.w.UpdateWindow(c.hwnd);
  }

  getControlText(id: number): string {
    const c = this.controls.get(id);
    if (!c) return '';
    const len = Math.max(0, num(this.w.GetWindowTextLengthW(c.hwnd)));
    const buf = Buffer.alloc((len + 2) * 2);
    const n = num(this.w.GetWindowTextW(c.hwnd, buf, len + 2));
    return buf.toString('utf16le', 0, Math.max(0, n) * 2);
  }

  setEnabled(id: number, enabled: boolean): void { const c = this.controls.get(id); if (c) this.w.EnableWindow(c.hwnd, enabled ? 1 : 0); }
  setVisible(id: number, visible: boolean): void { const c = this.controls.get(id); if (c) this.w.ShowWindow(c.hwnd, visible ? C.SW_SHOW : C.SW_HIDE); }
  focus(id: number): void { const c = this.controls.get(id); if (c) { this.w.SetFocus(c.hwnd); this.w.SendMessageW(c.hwnd, 0x00B1 /* EM_SETSEL */, 0, -1); } }
  moveControl(id: number, x: number, y: number, w: number, h: number): void { const c = this.controls.get(id); if (c) this.w.MoveWindow(c.hwnd, this.px(x), this.px(y), this.px(w), this.px(h), 1); }
  getChecked(id: number): boolean { const c = this.controls.get(id); return !!c && num(this.w.SendMessageW(c.hwnd, C.BM_GETCHECK, 0, 0)) === 1; }
  setChecked(id: number, checked: boolean): void { const c = this.controls.get(id); if (c) this.w.SendMessageW(c.hwnd, C.BM_SETCHECK, checked ? 1 : 0, 0); }
  getComboSelection(id: number): number { const c = this.controls.get(id); return c ? num(this.w.SendMessageW(c.hwnd, C.CB_GETCURSEL, 0, 0)) : -1; }
  setComboSelection(id: number, index: number): void { const c = this.controls.get(id); if (c) this.w.SendMessageW(c.hwnd, C.CB_SETCURSEL, index, 0); }
  setProgress(id: number, percent: number): void { const c = this.controls.get(id); if (c) this.w.SendMessageW(c.hwnd, C.PBM_SETPOS, Math.max(0, Math.min(100, Math.round(percent))), 0); }
  setColor(id: number, color: number | null): void { if (color === null) this.colors.delete(id); else this.colors.set(id, color); const c = this.controls.get(id); if (c) { this.w.InvalidateRect(c.hwnd, null, 1); this.w.UpdateWindow(c.hwnd); } }
  getControlHwnd(id: number): number { return this.controls.get(id)?.hwnd ?? 0; }

  setText(id: number, text: string): void { this.setControlText(id, text); }

  setLogText(id: number, text: string): void {
    const c = this.controls.get(id);
    if (!c) return;
    this.w.SetWindowTextW(c.hwnd, translate(text));
    const end = num(this.w.GetWindowTextLengthW(c.hwnd));
    this.w.SendMessageW(c.hwnd, C.EM_SETSEL, end, end);
    this.w.SendMessageW(c.hwnd, C.EM_SCROLLCARET, 0, 0);
    this.w.UpdateWindow(c.hwnd);
  }

  messageBox(text: string, caption = this.title, flags = C.MB_OK | C.MB_ICONINFORMATION): number {
    // v2.2.1: MessageBoxW runs a nested Win32 modal loop. If we are already
    // inside one (or inside a Koffi callback chain), defer it to the outer
    // JS message loop so native callback frames never stack up.
    if (this.modalDepth > 0) {
      this.deferredDialogs.push({ text, caption, flags });
      if (this.hwnd) this.w.PostMessageW(this.hwnd, C.WM_APP + 1, 0, 0);
      return 0;
    }
    this.modalDepth++;
    try {
      return num(this.w.MessageBoxW(this.hwnd, translate(text), translate(caption), flags));
    } finally {
      this.modalDepth--;
      // 外层模态框关闭后再投递一次，避免模态期间 WM_APP+1 反复自投递空转。
      if (this.deferredDialogs.length && this.hwnd) this.w.PostMessageW(this.hwnd, C.WM_APP + 1, 0, 0);
    }
  }

  confirm(text: string, caption = this.title): boolean {
    return this.messageBox(text, caption, C.MB_YESNO | C.MB_ICONQUESTION) === C.IDYES;
  }

  setTimer(id: number, ms: number): void { this.w.SetTimer(this.hwnd, id, ms, null); }

  show(): void {
    if (!this.hwnd) return;
    // 第一次 ShowWindow 可能被 STARTUPINFO 的 wShowWindow=SW_HIDE（windowsHide:true）覆盖；
    // 第二次调用才会按 SW_SHOW 正常显示。正常双击时两次调用也无害。
    this.w.ShowWindow(this.hwnd, C.SW_SHOW);
    this.w.ShowWindow(this.hwnd, C.SW_SHOW);
    this.w.UpdateWindow(this.hwnd);
    this.w.SetForegroundWindow(this.hwnd);
  }
  hideConsoleIfOwned(): void {
    try {
      const cw = num(this.w.GetConsoleWindow());
      if (!cw) return;
      const buf = Buffer.alloc(16 * 4);
      const count = num(this.w.GetConsoleProcessList(buf, 16));
      if (count === 1) this.w.ShowWindow(cw, 0);
    } catch { /* 忽略：只是控制台闪烁优化 */ }
  }
  close(): void { if (this.hwnd) this.w.DestroyWindow(this.hwnd); }

  protected track(ids: number[], ...more: Array<number | number[]>): void {
    for (const each of more) { if (Array.isArray(each)) ids.push(...each); else ids.push(each); }
  }

  private windowProc(hwnd: number, msg: number, wParam: number, lParam: number, fromNative = false): number {
    try {
      if (!this.hwnd) this.hwnd = hwnd;
      // v2.2.1: if this WndProc was invoked from a native callback (another
      // modal loop is already pumping messages), never call DefWindowProcW
      // for a message that starts yet another modal loop; post it to the
      // outer JS loop instead.
      if (fromNative && this.isModalLoopMessage(msg, wParam)) {
        this.w.PostMessageW(hwnd, msg, wParam, lParam);
        return 0;
      }
      switch (msg) {
        case C.WM_COMMAND: {
          const id = wParam & 0xffff;
          const notification = (wParam >>> 16) & 0xffff;
          try { this.onCommand?.(id, notification, lParam); } catch (err) { this.reportUiError(err); }
          return 0;
        }
        case C.WM_TIMER:
          try { this.onTimer?.(wParam & 0xffff); } catch (err) { this.reportUiError(err); }
          return 0;
        case C.WM_DESTROY:
          this.running = false;
          this.deferredDialogs.length = 0;
          try { this.onDestroyed?.(); } catch { /* ignore */ }
          this.w.PostQuitMessage(0);
          return 0;
        case C.WM_CLOSE: {
          let allow = true;
          try { allow = this.onCloseRequest ? this.onCloseRequest() : true; } catch { allow = true; }
          if (!allow) return 0;
          return num(this.w.DefWindowProcW(hwnd, msg, wParam, lParam));
        }
        case C.WM_APP + 1:
          this.flushDeferredDialogs();
          return 0;
        case C.WM_NCLBUTTONDOWN: {
          if (this.beginDrag(hwnd, wParam & 0xffff)) return 0;
          return num(this.w.DefWindowProcW(hwnd, msg, wParam, lParam));
        }
        case C.WM_NCLBUTTONDBLCLK: {
          if ((wParam & 0xffff) === C.HTCAPTION) {
            this.w.ShowWindow(hwnd, this.isMaximizedWindow(hwnd) ? C.SW_RESTORE : C.SW_MAXIMIZE);
            return 0;
          }
          return num(this.w.DefWindowProcW(hwnd, msg, wParam, lParam));
        }
        case C.WM_SYSCOMMAND: {
          const sc = wParam & 0xfff0;
          if (sc === C.SC_MOVE || sc === C.SC_SIZE) {
            if (this.beginDrag(hwnd, sc === C.SC_MOVE ? C.HTCAPTION : C.HTBOTTOMRIGHT)) return 0;
          }
          return num(this.w.DefWindowProcW(hwnd, msg, wParam, lParam));
        }
        case C.WM_MOUSEMOVE:
          if (this.dragState) { this.updateDrag(); return 0; }
          break;
        case C.WM_LBUTTONUP:
          if (this.dragState) { this.endDrag(); return 0; }
          break;
        case C.WM_CAPTURECHANGED:
          this.dragState = null;
          break;
        case C.WM_CTLCOLORSTATIC: return this.ctlColor(num(wParam), num(lParam), true);
        case C.WM_CTLCOLOREDIT: return this.ctlColor(num(wParam), num(lParam), false);
        default: return num(this.w.DefWindowProcW(hwnd, msg, wParam, lParam));
      }
      return 0;
    } catch (err) {
      this.reportUiError(err);
      return 0;
    }
  }

  /** Messages for which DefWindowProcW would enter a nested Win32 modal loop. */
  private isModalLoopMessage(msg: number, wParam: number): boolean {
    if (msg === C.WM_NCLBUTTONDOWN || msg === C.WM_NCLBUTTONDBLCLK) return true;
    if (msg === C.WM_SYSCOMMAND) {
      const sc = wParam & 0xfff0;
      return sc === C.SC_MOVE || sc === C.SC_SIZE || sc === C.SC_MOUSEMENU || sc === C.SC_KEYMENU;
    }
    return false;
  }

  /** Capture-based move/size: replaces DefWindowProcW's modal move/size loop. */
  private beginDrag(hwnd: number, hit: number): boolean {
    const isCaption = hit === C.HTCAPTION;
    const isEdge = hit >= C.HTLEFT && hit <= C.HTBOTTOMRIGHT;
    if (!isCaption && !isEdge) return false;
    const pt = { x: 0, y: 0 };
    const rc = { left: 0, top: 0, right: 0, bottom: 0 };
    try {
      if (!num(this.w.GetCursorPos(pt)) || !num(this.w.GetWindowRect(hwnd, rc))) return false;
      this.dragState = {
        mode: isCaption ? 'move' : 'size', edge: hit,
        startX: pt.x, startY: pt.y,
        left: rc.left, top: rc.top, right: rc.right, bottom: rc.bottom,
      };
      this.w.SetCapture(hwnd);
      return true;
    } catch { this.dragState = null; return false; }
  }

  private updateDrag(): void {
    const d = this.dragState;
    if (!d) return;
    const pt = { x: 0, y: 0 };
    try {
      if (!num(this.w.GetCursorPos(pt))) return;
      const dx = pt.x - d.startX;
      const dy = pt.y - d.startY;
      if (d.mode === 'move') {
        this.w.SetWindowPos(this.hwnd, 0, d.left + dx, d.top + dy, 0, 0,
          C.SWP_NOSIZE | C.SWP_NOZORDER | C.SWP_NOACTIVATE);
        return;
      }
      const minW = Math.max(200, Math.round(this.baseWidth * this.scale * 0.45));
      const minH = Math.max(160, Math.round(this.baseHeight * this.scale * 0.35));
      const edge = d.edge;
      const grabLeft = edge === C.HTLEFT || edge === C.HTTOPLEFT || edge === C.HTBOTTOMLEFT;
      const grabRight = edge === C.HTRIGHT || edge === C.HTTOPRIGHT || edge === C.HTBOTTOMRIGHT;
      const grabTop = edge === C.HTTOP || edge === C.HTTOPLEFT || edge === C.HTTOPRIGHT;
      const grabBottom = edge === C.HTBOTTOM || edge === C.HTBOTTOMLEFT || edge === C.HTBOTTOMRIGHT;
      let l = d.left, t = d.top, r = d.right, b = d.bottom;
      if (grabLeft) l = Math.min(d.left + dx, r - minW);
      if (grabRight) r = Math.max(d.right + dx, l + minW);
      if (grabTop) t = Math.min(d.top + dy, b - minH);
      if (grabBottom) b = Math.max(d.bottom + dy, t + minH);
      this.w.SetWindowPos(this.hwnd, 0, l, t, r - l, b - t, C.SWP_NOZORDER | C.SWP_NOACTIVATE);
    } catch { /* ignore transient FFI errors during drag */ }
  }

  private endDrag(): void {
    this.dragState = null;
    try { this.w.ReleaseCapture(); } catch { /* ignore */ }
  }

  private isMaximizedWindow(hwnd: number): boolean {
    try {
      const rc = { left: 0, top: 0, right: 0, bottom: 0 };
      if (!num(this.w.GetWindowRect(hwnd, rc))) return false;
      const scrW = num(this.w.GetSystemMetrics(C.SM_CXSCREEN)) || 1920;
      const scrH = num(this.w.GetSystemMetrics(C.SM_CYSCREEN)) || 1080;
      return rc.left <= 0 && rc.top <= 0 && rc.right >= scrW && rc.bottom >= scrH;
    } catch { return false; }
  }

  private flushDeferredDialogs(): void {
    // 模态对话框的嵌套循环里也会收到 WM_APP+1；此时不能再弹框，否则会不断
    // 重新入队并自投递，把 UI 线程打成 100% CPU 空转。
    if (this.modalDepth > 0) return;
    const next = this.deferredDialogs.shift();
    if (!next) return;
    try { this.messageBox(next.text, next.caption, next.flags); } catch { /* ignore */ }
    if (this.deferredDialogs.length && this.hwnd) this.w.PostMessageW(this.hwnd, C.WM_APP + 1, 0, 0);
  }
  private ctlColor(hdc: number, ctrlHwnd: number, _isStatic: boolean): number {
    const id = this.hwndToId.get(ctrlHwnd);
    this.w.SetBkMode(hdc, C.TRANSPARENT);
    this.w.SetBkColor(hdc, this.bgColor);
    this.w.SetTextColor(hdc, id !== undefined ? (this.colors.get(id) ?? this.textColor) : this.textColor);
    return num(this.bgBrush);
  }

  private reportUiError(err: unknown): void {
    const message = err instanceof Error ? (err.stack || err.message) : String(err);
    const shortMessage = err instanceof Error ? err.message : String(err);
    try { appendFileSync(this.uiErrorFile, new Date().toISOString() + ' ' + message + '\r\n', 'utf8'); } catch { /* ignore */ }
    try { this.messageBox('操作未能完成：' + shortMessage, this.title, C.MB_OK | C.MB_ICONERROR); } catch { /* ignore */ }
  }

  runMessageLoop(): number {
    this.running = true;
    let result = 0;
    try {
      for (;;) {
        const msg: any = {};
        // v2.2.2: 阻塞式 GetMessageW 会按需合成 WM_TIMER / WM_PAINT；
        // v2.2.1 的 PeekMessageW + WaitMessage 在空闲消息队列上永远等不到合成消息，
        // 导致 250ms 更新检查轮询定时器（以及面板的 40ms/700ms 定时器）全部停摆，
        // 界面停在“检查更新…”并失去刷新。仍由 JS 直接分派给 windowProc，
        // 不经过 DispatchMessageW FFI，保持 v2.2.1 的非重入保证。
        const r = num(this.w.GetMessageW(msg, 0, 0, 0));
        if (r <= 0) { if (r === -1) result = 1; break; }
        try {
          // IsDialogMessageW is only for keyboard navigation (Tab/Enter/Esc);
          // passing mouse or SysCommand messages to it can SendMessage them
          // back through the Koffi callback and defeat the deferral guard.
          const m = num(msg.message);
          if ((m === C.WM_KEYDOWN || m === C.WM_SYSKEYDOWN || m === C.WM_CHAR) &&
              num(this.w.IsDialogMessageW(this.hwnd, msg)) !== 0) continue;
        } catch { /* 继续普通分派 */ }
        this.w.TranslateMessage(msg);
        // v2.2.3: v2.2.1 为了规避 Koffi 回调重入，把 DispatchMessageW 换成了对所有消息
        // 直接调用本类 windowProc。但 windowProc 只认识主窗口的消息，子控件（BUTTON /
        // EDIT / COMBOBOX / STATIC 等）的队列消息会被送到 DefWindowProcW，而不是该控件
        // 自己的窗口过程，于是真实鼠标点击永远不会产生 BN_CLICKED（v2.2.2 的烟测用
        // BM_CLICK 直接 SendMessage 给控件，绕过了消息循环，因此假通过）。
        // 现在只对主窗口保留直接分派（fromNative=false，维持非重入保证）；子控件消息
        // 必须交给 DispatchMessageW，让系统控件自己的窗口过程处理输入。
        if (num(msg.hwnd) === this.hwnd) {
          this.windowProc(num(msg.hwnd), num(msg.message), num(msg.wParam), num(msg.lParam), false);
        } else {
          this.w.DispatchMessageW(msg);
        }
        if (!this.running) break;
      }
    } finally {
      try { if (this.wndProcPtr !== null) this.w.k.unregister(this.wndProcPtr); } catch { /* ignore */ }
      try { this.w.UnregisterClassW(this.className, this.hInstance); } catch { /* ignore */ }
      for (const h of [this.fontTitle, this.fontHeading, this.fontBody, this.fontSmall, this.fontButton, this.fontBold, this.fontLog, this.fontTiny]) {
        if (h) { try { this.w.DeleteObject(h); } catch { /* ignore */ } }
      }
      if (this.createdBrush && this.bgBrush) { try { this.w.DeleteObject(this.bgBrush); } catch { /* ignore */ } }
    }
    return result;
  }
}
