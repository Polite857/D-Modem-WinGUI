import { extractKoffiForCurrentProcess } from './core';

/** 仅初始化一次 Win32 FFI；koffi 原生驱动已内嵌到单文件 exe，启动时释放到用户缓存。 */
export interface Win32Api {
  k: any;
  user32: any;
  gdi32: any;
  kernel32: any;
  comctl32: any;
  WndProcProto: any;
  WNDCLASSEXW: any;
  MSG: any;
  RECT: any;
  POINT: any;
  GetModuleHandleW: (p: any) => number;
  GetDpiForSystem: () => number;
  GetDpiForWindow: (hwnd: number) => number;
  GetSystemMetrics: (index: number) => number;
  SystemParametersInfoW: (action: number, param: number, out: any, winIni: number) => number;
  LoadCursorW: (instance: number, name: number) => number;
  LoadIconW: (instance: number, name: number) => number;
  RegisterClassExW: (wc: any) => number;
  UnregisterClassW: (name: string, instance: number) => number;
  CreateWindowExW: (ex: number, cls: string, title: string, style: number, x: number, y: number, w: number, h: number, parent: number, menu: number, instance: number, param: any) => number;
  DefWindowProcW: (hwnd: number, msg: number, wParam: number, lParam: number) => number;
  DestroyWindow: (hwnd: number) => number;
  ShowWindow: (hwnd: number, cmd: number) => number;
  UpdateWindow: (hwnd: number) => number;
  GetMessageW: (msg: any, hwnd: number, min: number, max: number) => number;
  PeekMessageW: (msg: any, hwnd: number, min: number, max: number, remove: number) => number;
  WaitMessage: () => void;
  TranslateMessage: (msg: any) => number;
  DispatchMessageW: (msg: any) => number;
  PostQuitMessage: (code: number) => void;
  SendMessageW: (hwnd: number, msg: number, wParam: number | bigint, lParam: number | bigint) => number;
  SendMessageStrW: (hwnd: number, msg: number, wParam: number, text: string) => number;
  SetWindowTextW: (hwnd: number, text: string) => number;
  GetWindowTextW: (hwnd: number, buf: any, max: number) => number;
  GetWindowTextLengthW: (hwnd: number) => number;
  EnableWindow: (hwnd: number, enable: number) => number;
  SetFocus: (hwnd: number) => number;
  SetForegroundWindow: (hwnd: number) => number;
  SetCapture: (hwnd: number) => number;
  ReleaseCapture: () => number;
  GetCursorPos: (out: any) => number;
  GetWindowRect: (hwnd: number, out: any) => number;
  MessageBoxW: (hwnd: number, text: string, caption: string, type: number) => number;
  SetTimer: (hwnd: number, id: number, ms: number, cb: any) => number;
  KillTimer: (hwnd: number, id: number) => number;
  MoveWindow: (hwnd: number, x: number, y: number, w: number, h: number, repaint: number) => number;
  GetDlgCtrlID: (hwnd: number) => number;
  GetClientRect: (hwnd: number, out: any) => number;
  AdjustWindowRectEx: (rect: any, style: number, menu: number, exStyle: number) => number;
  InvalidateRect: (hwnd: number, rect: any, erase: number) => number;
  SetProcessDpiAwarenessContext: (ctx: number) => number;
  GetSysColorBrush: (index: number) => number;
  LoadLibraryW: (name: string) => number;
  CreateFontW: (h: number, w: number, esc: number, orient: number, weight: number, italic: number, underline: number, strike: number, charset: number, outPrec: number, clipPrec: number, quality: number, pitch: number, face: string) => number;
  CreateSolidBrush: (color: number) => number;
  DeleteObject: (obj: number) => number;
  SetBkColor: (hdc: number, color: number) => number;
  SetTextColor: (hdc: number, color: number) => number;
  SetBkMode: (hdc: number, mode: number) => number;
  InitCommonControls: () => void;
  SetWindowPos: (hwnd: number, after: number, x: number, y: number, cx: number, cy: number, flags: number) => number;
  PostMessageW: (hwnd: number, msg: number, wParam: number, lParam: number) => number;
  IsDialogMessageW: (hwnd: number, msg: any) => number;
  GetConsoleWindow: () => number;
  GetConsoleProcessList: (buf: any, count: number) => number;
}

let api: Win32Api | null = null;

/** 绑定可选 Win32 API：Win7 上不存在的入口不抛出，退回安全的默认实现。 */
function optionalFunc(dll: any, prototype: string, fallback: (...args: any[]) => any): any {
  try { return dll.func(prototype); } catch { return fallback; }
}

export function initWin32(): Win32Api {
  if (api) return api;
  const nativeModule: { exports: any } = { exports: {} };
  process.dlopen(nativeModule as any, extractKoffiForCurrentProcess());
  const k: any = nativeModule.exports;
  const user32 = k.load('user32.dll');
  const gdi32 = k.load('gdi32.dll');
  const kernel32 = k.load('kernel32.dll');
  const comctl32 = k.load('comctl32.dll');
  // 让系统按屏幕 DPI 渲染，不产生位图拉伸模糊；同一进程只能设置一次。
  try {
    const setDpi = user32.func('int __stdcall SetProcessDpiAwarenessContext(intptr_t ctx)');
    setDpi(-4);
  } catch {
    // Windows 7 / 8 没有 SetProcessDpiAwarenessContext；使用 Vista+ 的系统 DPI 感知入口。
    try { user32.func('int __stdcall SetProcessDPIAware()')(); } catch { /* 若 manifest 已声明则忽略 */ }
  }
  try { comctl32.func('void __stdcall InitCommonControls()')(); } catch { /* 某些精简系统没有旧入口 */ }
  // Koffi 的 C 原型需要先声明被引用的具名结构体。
  k.struct('RECT', { left: 'int32_t', top: 'int32_t', right: 'int32_t', bottom: 'int32_t' });
  k.struct('POINT', { x: 'int32_t', y: 'int32_t' });
  k.struct('MSG', { hwnd: 'uintptr_t', message: 'uint', wParam: 'uintptr_t', lParam: 'intptr_t', time: 'uint32_t', pt: 'POINT', lPrivate: 'uint32_t' });
  const WndProcProto = k.proto('intptr_t __stdcall DModemWndProc(uintptr_t hwnd, uint msg, uintptr_t wParam, intptr_t lParam)');
  const WNDCLASSEXW = k.struct('WNDCLASSEXW', {
    cbSize: 'uint', style: 'uint', lpfnWndProc: k.pointer(WndProcProto), cbClsExtra: 'int', cbWndExtra: 'int',
    hInstance: 'uintptr_t', hIcon: 'uintptr_t', hCursor: 'uintptr_t', hbrBackground: 'uintptr_t',
    lpszMenuName: 'wchar_t *', lpszClassName: 'wchar_t *', hIconSm: 'uintptr_t',
  });

  const result: Win32Api = {
    k, user32, gdi32, kernel32, comctl32, WndProcProto, WNDCLASSEXW, MSG: k.type('MSG'), RECT: k.type('RECT'), POINT: k.type('POINT'),
    GetModuleHandleW: kernel32.func('uintptr_t __stdcall GetModuleHandleW(void *lpModuleName)'),
    GetDpiForSystem: optionalFunc(user32, 'uint __stdcall GetDpiForSystem()', () => 96),
    GetDpiForWindow: optionalFunc(user32, 'uint __stdcall GetDpiForWindow(uintptr_t hwnd)', () => 96),
    GetSystemMetrics: user32.func('int __stdcall GetSystemMetrics(int nIndex)'),
    SystemParametersInfoW: user32.func('int __stdcall SystemParametersInfoW(uint uiAction, uint uiParam, _Out_ RECT *pvParam, uint fWinIni)'),
    LoadCursorW: user32.func('uintptr_t __stdcall LoadCursorW(uintptr_t hInstance, uintptr_t lpCursorName)'),
    LoadIconW: user32.func('uintptr_t __stdcall LoadIconW(uintptr_t hInstance, uintptr_t lpIconName)'),
    RegisterClassExW: user32.func('ushort __stdcall RegisterClassExW(WNDCLASSEXW *wc)'),
    UnregisterClassW: user32.func('int __stdcall UnregisterClassW(const wchar_t *lpClassName, uintptr_t hInstance)'),
    CreateWindowExW: user32.func('uintptr_t __stdcall CreateWindowExW(uint dwExStyle, const wchar_t *lpClassName, const wchar_t *lpWindowName, uint dwStyle, int X, int Y, int nWidth, int nHeight, uintptr_t hWndParent, uintptr_t hMenu, uintptr_t hInstance, void *lpParam)'),
    DefWindowProcW: user32.func('intptr_t __stdcall DefWindowProcW(uintptr_t hwnd, uint msg, uintptr_t wParam, intptr_t lParam)'),
    DestroyWindow: user32.func('int __stdcall DestroyWindow(uintptr_t hwnd)'),
    ShowWindow: user32.func('int __stdcall ShowWindow(uintptr_t hwnd, int cmd)'),
    UpdateWindow: user32.func('int __stdcall UpdateWindow(uintptr_t hwnd)'),
    GetMessageW: user32.func('int __stdcall GetMessageW(_Out_ MSG *msg, uintptr_t hwnd, uint min, uint max)'),
    PeekMessageW: user32.func('int __stdcall PeekMessageW(_Out_ MSG *msg, uintptr_t hwnd, uint min, uint max, uint wRemoveMsg)'),
    WaitMessage: user32.func('void __stdcall WaitMessage()'),
    TranslateMessage: user32.func('int __stdcall TranslateMessage(MSG *msg)'),
    DispatchMessageW: user32.func('intptr_t __stdcall DispatchMessageW(MSG *msg)'),
    PostQuitMessage: user32.func('void __stdcall PostQuitMessage(int code)'),
    SendMessageW: user32.func('intptr_t __stdcall SendMessageW(uintptr_t hwnd, uint msg, uintptr_t wParam, intptr_t lParam)'),
    SendMessageStrW: user32.func('intptr_t __stdcall SendMessageW(uintptr_t hwnd, uint msg, uintptr_t wParam, const wchar_t *text)'),
    SetWindowTextW: user32.func('int __stdcall SetWindowTextW(uintptr_t hwnd, const wchar_t *text)'),
    GetWindowTextW: user32.func('int __stdcall GetWindowTextW(uintptr_t hwnd, void *buf, int max)'),
    GetWindowTextLengthW: user32.func('int __stdcall GetWindowTextLengthW(uintptr_t hwnd)'),
    EnableWindow: user32.func('int __stdcall EnableWindow(uintptr_t hwnd, int enable)'),
    SetFocus: user32.func('uintptr_t __stdcall SetFocus(uintptr_t hwnd)'),
    SetForegroundWindow: user32.func('int __stdcall SetForegroundWindow(uintptr_t hwnd)'),
    SetCapture: user32.func('uintptr_t __stdcall SetCapture(uintptr_t hWnd)'),
    ReleaseCapture: user32.func('int __stdcall ReleaseCapture()'),
    GetCursorPos: user32.func('int __stdcall GetCursorPos(_Out_ POINT *lpPoint)'),
    GetWindowRect: user32.func('int __stdcall GetWindowRect(uintptr_t hWnd, _Out_ RECT *lpRect)'),
    MessageBoxW: user32.func('int __stdcall MessageBoxW(uintptr_t hwnd, const wchar_t *text, const wchar_t *caption, uint type)'),
    SetTimer: user32.func('uintptr_t __stdcall SetTimer(uintptr_t hwnd, uintptr_t id, uint ms, void *cb)'),
    KillTimer: user32.func('int __stdcall KillTimer(uintptr_t hwnd, uintptr_t id)'),
    MoveWindow: user32.func('int __stdcall MoveWindow(uintptr_t hwnd, int x, int y, int w, int h, int repaint)'),
    GetDlgCtrlID: user32.func('int __stdcall GetDlgCtrlID(uintptr_t hwnd)'),
    GetClientRect: user32.func('int __stdcall GetClientRect(uintptr_t hwnd, _Out_ RECT *rc)'),
    AdjustWindowRectEx: user32.func('int __stdcall AdjustWindowRectEx(_Inout_ RECT *rc, uint style, int menu, uint exStyle)'),
    InvalidateRect: user32.func('int __stdcall InvalidateRect(uintptr_t hwnd, void *rc, int erase)'),
    SetProcessDpiAwarenessContext: optionalFunc(user32, 'int __stdcall SetProcessDpiAwarenessContext(intptr_t ctx)', () => 0),
    GetSysColorBrush: user32.func('uintptr_t __stdcall GetSysColorBrush(int index)'),
    LoadLibraryW: kernel32.func('uintptr_t __stdcall LoadLibraryW(const wchar_t *name)'),
    CreateFontW: gdi32.func('uintptr_t __stdcall CreateFontW(int cHeight, int cWidth, int cEscapement, int cOrientation, int cWeight, uint bItalic, uint bUnderline, uint bStrikeOut, uint iCharSet, uint iOutPrecision, uint iClipPrecision, uint iQuality, uint iPitchAndFamily, const wchar_t *pszFaceName)'),
    CreateSolidBrush: gdi32.func('uintptr_t __stdcall CreateSolidBrush(uint color)'),
    DeleteObject: gdi32.func('int __stdcall DeleteObject(uintptr_t obj)'),
    SetBkColor: gdi32.func('uint __stdcall SetBkColor(uintptr_t hdc, uint color)'),
    SetTextColor: gdi32.func('uint __stdcall SetTextColor(uintptr_t hdc, uint color)'),
    SetBkMode: gdi32.func('int __stdcall SetBkMode(uintptr_t hdc, int mode)'),
    InitCommonControls: comctl32.func('void __stdcall InitCommonControls()'),
    SetWindowPos: user32.func('int __stdcall SetWindowPos(uintptr_t hwnd, uintptr_t after, int x, int y, int cx, int cy, uint flags)'),
    PostMessageW: user32.func('int __stdcall PostMessageW(uintptr_t hwnd, uint msg, uintptr_t wParam, intptr_t lParam)'),
    IsDialogMessageW: user32.func('int __stdcall IsDialogMessageW(uintptr_t hwnd, MSG *msg)'),
    GetConsoleWindow: kernel32.func('uintptr_t __stdcall GetConsoleWindow()'),
    GetConsoleProcessList: kernel32.func('uint __stdcall GetConsoleProcessList(void *buf, uint count)'),
  };
  api = result;
  return result;
}

export const C = {
  WS_CHILD: 0x40000000, WS_VISIBLE: 0x10000000, WS_TABSTOP: 0x00010000, WS_BORDER: 0x00800000,
  WS_VSCROLL: 0x00200000, WS_CAPTION: 0x00c00000, WS_SYSMENU: 0x00080000, WS_MINIMIZEBOX: 0x00020000,
  WS_OVERLAPPEDWINDOW: 0x00cf0000, WS_HSCROLL: 0x00100000,
  ES_MULTILINE: 0x0004, ES_AUTOVSCROLL: 0x0040, ES_AUTOHSCROLL: 0x0080, ES_READONLY: 0x0800,
  ES_PASSWORD: 0x0020, ES_NOHIDESEL: 0x0100, ES_LEFT: 0, ES_NUMBER: 0x2000,
  BS_PUSHBUTTON: 0, BS_DEFPUSHBUTTON: 0x0001, BS_AUTOCHECKBOX: 0x0003,
  SS_LEFT: 0, SS_NOPREFIX: 0x0080, SS_ETCHEDHORZ: 0x0010, SS_ENDELLIPSIS: 0x4000,
  CBS_DROPDOWNLIST: 0x0003,
  SW_SHOW: 5, SW_HIDE: 0,
  WM_DESTROY: 0x0002, WM_CLOSE: 0x0010, WM_COMMAND: 0x0111, WM_TIMER: 0x0113, WM_SETFONT: 0x0030,
  WM_CTLCOLORSTATIC: 0x0138, WM_CTLCOLOREDIT: 0x0133, WM_GETMINMAXINFO: 0x0024,
  WM_QUIT: 0x0012, WM_KEYDOWN: 0x0100, WM_CHAR: 0x0102, WM_SYSKEYDOWN: 0x0104,
  WM_SYSCOMMAND: 0x0112, WM_NCLBUTTONDOWN: 0x00A1, WM_NCLBUTTONDBLCLK: 0x00A3,
  WM_MOUSEMOVE: 0x0200, WM_LBUTTONUP: 0x0202, WM_CAPTURECHANGED: 0x0215,
  WM_ENTERSIZEMOVE: 0x0231, WM_EXITSIZEMOVE: 0x0232, WM_APP: 0x8000,
  HTCAPTION: 2, HTLEFT: 10, HTRIGHT: 11, HTTOP: 12, HTTOPLEFT: 13, HTTOPRIGHT: 14,
  HTBOTTOM: 15, HTBOTTOMLEFT: 16, HTBOTTOMRIGHT: 17,
  SC_SIZE: 0xF000, SC_MOVE: 0xF010, SC_MOUSEMENU: 0xF090, SC_KEYMENU: 0xF100,
  PM_REMOVE: 0x0001, SW_RESTORE: 9, SW_MAXIMIZE: 3,
  BN_CLICKED: 0, CBN_SELCHANGE: 1,
  BM_SETCHECK: 0x00f1, BM_GETCHECK: 0x00f0,
  CB_ADDSTRING: 0x0143, CB_SETCURSEL: 0x014e, CB_GETCURSEL: 0x0147, CB_GETCOUNT: 0x0146,
  EM_SETSEL: 0x00b1, EM_SCROLLCARET: 0x00b7,
  PBM_SETRANGE32: 0x0406, PBM_SETPOS: 0x0402,
  BS_GROUPBOX: 0x0007,
  MB_OK: 0, MB_OKCANCEL: 1, MB_YESNO: 4, MB_ICONERROR: 0x10, MB_ICONWARNING: 0x30, MB_ICONINFORMATION: 0x40, MB_ICONQUESTION: 0x20, MB_DEFBUTTON2: 0x100,
  IDOK: 1, IDCANCEL: 2, IDYES: 6, IDNO: 7,
  COLOR_WINDOW: 5,
  TRANSPARENT: 1,
  SWP_NOSIZE: 0x0001, SWP_NOMOVE: 0x0002, SWP_NOZORDER: 0x0004, SWP_NOACTIVATE: 0x0010,
  SPI_GETWORKAREA: 0x0030,
  SM_CXSCREEN: 0, SM_CYSCREEN: 1,
  IMAGE_ICON: 1, LR_LOADFROMFILE: 0x10,
  GWLP_USERDATA: -21,
  RDW_INVALIDATE: 0x0001, RDW_ALLCHILDREN: 0x0080, RDW_UPDATENOW: 0x0100,
};

export function rgb(r: number, g: number, b: number): number {
  return (r & 255) | ((g & 255) << 8) | ((b & 255) << 16);
}

export function num(v: any): number {
  if (typeof v !== 'bigint') return v as number;
  const max = BigInt(Number.MAX_SAFE_INTEGER);
  if (v <= max && v >= -max) return Number(v);
  // Win32 的 GDI/USER 句柄常把 32 位值符号扩展成 0xFFFFFFFFxxxxxxxx。
  // 直接 Number(BigInt) 会丢失低位，导致 RegisterClassExW 收到无效画刷而失败。
  return Number(BigInt.asUintN(32, v));
}
