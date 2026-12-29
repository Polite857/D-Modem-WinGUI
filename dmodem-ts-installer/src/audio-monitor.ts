import { initWin32 } from './win32';

/**
 * 控制面板的扬声器监听。
 *
 * dmodemd 在摘机通话（有媒体流）期间每 20 ms 往 127.0.0.1 的监听端口发一个
 * UDP 包：8 字节头 "DMON" + 帧号(LE)，随后 160 个立体声 16-bit LE 采样
 * （左 = 对方发来的音频，右 = D-Modem 输出的音频）。本模块在面板的
 * WM_TIMER 里同步收包（Win32 消息循环阻塞时 Node 的 socket 事件不会运行，
 * 所以直接用 Winsock 的 recvfrom），经 winmm waveOut 以 8000 Hz 立体声播放。
 */

const HEADER_BYTES = 8;
const FRAME_SAMPLES = 160;
export const MONITOR_FRAME_BYTES = FRAME_SAMPLES * 4;
export const MONITOR_PACKET_BYTES = HEADER_BYTES + MONITOR_FRAME_BYTES;

const BLOCK_COUNT = 8;          // 8 x 20 ms = 160 ms 的 waveOut 缓冲
const START_FRAMES = 5;         // 先攒 100 ms 再出声，避免起播卡顿
const MAX_QUEUED = 30;          // 600 ms 以上积压：丢最旧的，保持实时
const IDLE_CLOSE_MS = 1200;
const WHDR_DONE = 0x00000001;
const WSAEWOULDBLOCK = 10035;
const FIONBIO = 0x8004667e;

export type SpeakerMonitorLevel = 'idle' | 'active' | 'error';
export type SpeakerMonitorStateHandler = (text: string, level: SpeakerMonitorLevel) => void;

interface WaveBlock {
  data: any;
  hdr: any;
  view: Uint8Array;
  busy: boolean;
}

/** 校验一个监听 UDP 包并返回其 640 字节立体声 PCM（不复制，生命周期同 packet）。 */
export function monitorPacketPcm(packet: Buffer): Buffer | null {
  if (packet.length !== MONITOR_PACKET_BYTES) return null;
  if (packet[0] !== 0x44 || packet[1] !== 0x4d || packet[2] !== 0x4f || packet[3] !== 0x4e) return null;
  return packet.subarray(HEADER_BYTES);
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export class SpeakerMonitor {
  private port: number;
  private enabled = true;
  private onState: SpeakerMonitorStateHandler;
  private k: any = null;
  private ws: any = null;
  private wave: any = null;
  private sockType: any = null;
  private whType: any = null;
  private whSize = 0;
  private wsaStarted = false;
  private sock: number | null = null;
  private recvBuf: Buffer = Buffer.alloc(2048);
  private queue: Buffer[] = [];
  private hwo: number | null = null;
  private blocks: WaveBlock[] = [];
  private started = false;
  private lastActiveAt = 0;
  private lastText = '';

  constructor(port: number, onState: SpeakerMonitorStateHandler) {
    this.port = port;
    this.onState = onState;
    if (this.openUdp()) {
      this.say('监听已开启：D-Modem 摘机后，将用扬声器实时播放握手音。', 'idle');
    }
  }

  private say(text: string, level: SpeakerMonitorLevel): void {
    if (text === this.lastText) return;
    this.lastText = text;
    try { this.onState(text, level); } catch { /* 界面状态文本失败不影响监听 */ }
  }

  /** 复选框：默认打开；关闭立即停声并释放端口，重新打开立即恢复。 */
  setEnabled(on: boolean): void {
    if (this.enabled === on) return;
    this.enabled = on;
    if (!on) {
      this.closeWave();
      this.closeUdp();
      this.queue.length = 0;
      this.say('监听已关闭。重新勾选即可打开（默认打开）。', 'idle');
      return;
    }
    this.queue.length = 0;
    if (this.openUdp()) this.say('监听已开启：D-Modem 摘机后，将用扬声器实时播放握手音。', 'idle');
  }

  /** 配置里的 SIP / DTE 端口变化时，监听端口也可能变（同一安装目录推导）。 */
  setPort(port: number): void {
    if (port === this.port) return;
    this.port = port;
    if (!this.enabled) return;
    this.closeWave();
    this.closeUdp();
    this.queue.length = 0;
    if (this.openUdp()) this.say('监听已切换端口：' + port + '。', 'idle');
  }

  /** 由面板的 WM_TIMER 每隔约 40 ms 调用：收包、回收已播完的缓冲、续入新帧。 */
  tick(): void {
    if (!this.enabled || this.sock === null) return;
    this.drainUdp();
    if (this.hwo !== null) this.reap();
    const busy = this.blocks.reduce((n, b) => n + (b.busy ? 1 : 0), 0);
    if (this.queue.length === 0 && busy === 0) {
      if (this.hwo !== null && Date.now() - this.lastActiveAt > IDLE_CLOSE_MS) {
        this.closeWave();
        this.say('监听已开启：D-Modem 已挂机，等待下一次摘机。', 'idle');
      }
      return;
    }
    this.lastActiveAt = Date.now();
    if (this.hwo === null) {
      if (this.queue.length < START_FRAMES) return;
      if (!this.openWave()) return;
    }
    if (!this.started) {
      if (this.queue.length < START_FRAMES) return;
      this.started = true;
      this.say('正在监听：扬声器实时播放 D-Modem 握手音（左=对方，右=D-Modem）。', 'active');
    }
    let busyNow = this.blocks.reduce((n, b) => n + (b.busy ? 1 : 0), 0);
    for (const b of this.blocks) {
      if (busyNow >= this.blocks.length) break;
      if (b.busy) continue;
      const frame = this.queue.shift();
      if (!frame) break;
      b.view.set(frame);
      this.k.encode(b.hdr, this.whType, {
        lpData: b.data, dwBufferLength: MONITOR_FRAME_BYTES, dwBytesRecorded: 0, dwUser: 0,
        dwFlags: 0, dwLoops: 0, lpNext: null, reserved: 0,
      });
      let rc = this.wave.prepare(this.hwo, b.hdr, this.whSize);
      if (rc === 0) rc = this.wave.write(this.hwo, b.hdr, this.whSize);
      if (rc !== 0) {
        try { this.wave.unprepare(this.hwo, b.hdr, this.whSize); } catch { /* ignore */ }
        this.failWave('waveOutWrite', rc);
        return;
      }
      b.busy = true;
      busyNow++;
    }
  }

  dispose(): void {
    this.enabled = false;
    this.closeWave();
    this.closeUdp();
    this.queue.length = 0;
    if (this.wsaStarted && this.ws) {
      try { this.ws.wsaCleanup(); } catch { /* ignore */ }
      this.wsaStarted = false;
    }
    this.ws = null;
  }

  // ---- Winsock（同步收，不依赖 Node 的 libuv 事件循环） ----

  private setup(): boolean {
    if (this.ws) return true;
    try {
      const k = initWin32().k;
      this.k = k;
      const ws2 = k.load('ws2_32.dll');
      const wsa = k.alloc('uint8_t', 512);
      const wsaRc = ws2.func('__stdcall', 'WSAStartup', 'int', ['uint16_t', 'void *'])(0x0202, wsa);
      k.free(wsa);
      if (wsaRc !== 0) {
        this.say('监听初始化失败：WSAStartup 错误 ' + wsaRc + '。', 'error');
        return false;
      }
      this.wsaStarted = true;
      this.sockType = k.struct(null, {
        sin_family: 'uint16_t', sin_port: 'uint16_t', sin_addr: 'uint32_t', sin_zero: k.array('uint8_t', 8),
      });
      this.ws = {
        socket: ws2.func('__stdcall', 'socket', 'uintptr_t', ['int', 'int', 'int']),
        bind: ws2.func('__stdcall', 'bind', 'int', ['uintptr_t', 'void *', 'int']),
        recvfrom: ws2.func('__stdcall', 'recvfrom', 'int', ['uintptr_t', 'void *', 'int', 'int', 'void *', 'void *']),
        ioctlsocket: ws2.func('__stdcall', 'ioctlsocket', 'int', ['uintptr_t', 'uint32_t', 'uint32_t *']),
        closesocket: ws2.func('__stdcall', 'closesocket', 'int', ['uintptr_t']),
        getLastError: ws2.func('__stdcall', 'WSAGetLastError', 'int', []),
        wsaCleanup: ws2.func('__stdcall', 'WSACleanup', 'int', []),
      };

      const winmm = k.load('winmm.dll');
      const WF = k.struct(null, {
        wFormatTag: 'uint16_t', nChannels: 'uint16_t', nSamplesPerSec: 'uint32_t', nAvgBytesPerSec: 'uint32_t',
        nBlockAlign: 'uint16_t', wBitsPerSample: 'uint16_t', cbSize: 'uint16_t',
      });
      const WH = k.struct(null, {
        lpData: 'void *', dwBufferLength: 'uint32_t', dwBytesRecorded: 'uint32_t', dwUser: 'uintptr_t',
        dwFlags: 'uint32_t', dwLoops: 'uint32_t', lpNext: 'void *', reserved: 'uintptr_t',
      });
      this.whType = WH;
      this.whSize = k.sizeof(WH);
      this.wave = {
        format: WF,
        getNumDevs: winmm.func('__stdcall', 'waveOutGetNumDevs', 'uint', []),
        open: winmm.func('__stdcall', 'waveOutOpen', 'uint32_t', [k.out('uintptr_t *'), 'int', k.pointer(WF), 'uintptr_t', 'uintptr_t', 'uint32_t']),
        prepare: winmm.func('__stdcall', 'waveOutPrepareHeader', 'uint32_t', ['uintptr_t', k.pointer(WH), 'uint32_t']),
        write: winmm.func('__stdcall', 'waveOutWrite', 'uint32_t', ['uintptr_t', k.pointer(WH), 'uint32_t']),
        unprepare: winmm.func('__stdcall', 'waveOutUnprepareHeader', 'uint32_t', ['uintptr_t', k.pointer(WH), 'uint32_t']),
        reset: winmm.func('__stdcall', 'waveOutReset', 'uint32_t', ['uintptr_t']),
        close: winmm.func('__stdcall', 'waveOutClose', 'uint32_t', ['uintptr_t']),
      };
      return true;
    } catch (err) {
      this.ws = null;
      this.say('监听组件初始化失败：' + errText(err), 'error');
      return false;
    }
  }

  private openUdp(): boolean {
    if (this.sock !== null) return true;
    if (!this.setup()) return false;
    try {
      const raw = this.ws.socket(2, 2, 17); // AF_INET, SOCK_DGRAM, IPPROTO_UDP
      if (raw === -1 || raw === 0xffffffff || (typeof raw === 'bigint' && (raw === -1n || raw === 0xffffffffffffffffn))) {
        this.say('无法创建监听套接字（Winsock 错误 ' + this.ws.getLastError() + '）。', 'error');
        return false;
      }
      const sock = Number(raw);
      const sa = this.k.alloc(this.sockType, 1);
      let rc = 0;
      try {
        this.k.encode(sa, this.sockType, {
          sin_family: 2,
          sin_port: ((this.port & 0xff) << 8) | ((this.port >> 8) & 0xff),
          sin_addr: 0x0100007f, // 127.0.0.1
          sin_zero: [0, 0, 0, 0, 0, 0, 0, 0],
        });
        rc = this.ws.bind(sock, sa, 16);
      } finally {
        this.k.free(sa);
      }
      if (rc !== 0) {
        const err = this.ws.getLastError();
        this.ws.closesocket(sock);
        this.say('扬声器监听端口 ' + this.port + ' 无法绑定（Winsock 错误 ' + err + '，可能被其他程序占用）。', 'error');
        return false;
      }
      const nb = new Uint32Array(1);
      nb[0] = 1;
      if (this.ws.ioctlsocket(sock, FIONBIO, nb) !== 0) {
        const err = this.ws.getLastError();
        this.ws.closesocket(sock);
        this.say('监听套接字无法设为非阻塞（Winsock 错误 ' + err + '）。', 'error');
        return false;
      }
      this.sock = sock;
      return true;
    } catch (err) {
      this.say('监听套接字初始化失败：' + errText(err), 'error');
      return false;
    }
  }

  private closeUdp(): void {
    if (this.sock !== null && this.ws) {
      try { this.ws.closesocket(this.sock); } catch { /* ignore */ }
    }
    this.sock = null;
  }

  private drainUdp(): void {
    if (this.sock === null || !this.ws) return;
    for (let i = 0; i < 64; i++) {
      const n = this.ws.recvfrom(this.sock, this.recvBuf, this.recvBuf.length, 0, null, null);
      if (n < 0) {
        const err = this.ws.getLastError();
        if (err !== WSAEWOULDBLOCK) this.say('监听接收失败（Winsock 错误 ' + err + '）。', 'error');
        break;
      }
      if (n !== MONITOR_PACKET_BYTES) continue;
      if (this.recvBuf[0] !== 0x44 || this.recvBuf[1] !== 0x4d || this.recvBuf[2] !== 0x4f || this.recvBuf[3] !== 0x4e) continue;
      this.queue.push(Buffer.from(this.recvBuf.subarray(HEADER_BYTES, MONITOR_PACKET_BYTES)));
    }
    if (this.queue.length > MAX_QUEUED) this.queue.splice(0, this.queue.length - MAX_QUEUED);
  }

  // ---- winmm waveOut ----

  private failWave(what: string, rc: number): void {
    this.say('扬声器输出失败（' + what + ' 错误 ' + rc + '）；监听暂停，D-Modem 本身不受影响。', 'error');
    this.closeWave();
  }

  private openWave(): boolean {
    if (this.hwo !== null) return true;
    try {
      if (Number(this.wave.getNumDevs()) === 0) {
        this.say('没有可用的扬声器输出设备，无法监听握手音（D-Modem 本身不受影响）。', 'error');
        return false;
      }
      const fmt = {
        wFormatTag: 1, nChannels: 2, nSamplesPerSec: 8000, nAvgBytesPerSec: 32000,
        nBlockAlign: 4, wBitsPerSample: 16, cbSize: 0,
      };
      const hout = [null];
      const rc = this.wave.open(hout, -1, fmt, 0, 0, 0); // WAVE_MAPPER, CALLBACK_NULL
      if (rc !== 0) {
        this.say('无法打开扬声器输出（waveOutOpen 错误 ' + rc + '）；D-Modem 本身不受影响。', 'error');
        return false;
      }
      this.hwo = Number(hout[0]);
      this.blocks = [];
      for (let i = 0; i < BLOCK_COUNT; i++) {
        const data = this.k.alloc('uint8_t', MONITOR_FRAME_BYTES);
        const hdr = this.k.alloc(this.whType, 1);
        this.blocks.push({ data, hdr, view: new Uint8Array(this.k.view(data, MONITOR_FRAME_BYTES)), busy: false });
      }
      this.started = false;
      return true;
    } catch (err) {
      this.say('打开扬声器输出失败：' + errText(err), 'error');
      this.closeWave();
      return false;
    }
  }

  private reap(): void {
    if (this.hwo === null) return;
    for (const b of this.blocks) {
      if (!b.busy) continue;
      let flags = 0;
      try { flags = Number(this.k.decode(b.hdr, this.whType).dwFlags) >>> 0; } catch { flags = 0; }
      if ((flags & WHDR_DONE) === 0) continue;
      try { this.wave.unprepare(this.hwo, b.hdr, this.whSize); } catch { /* ignore */ }
      b.busy = false;
    }
  }

  private closeWave(): void {
    if (this.hwo === null) return;
    const hwo = this.hwo;
    try { this.wave.reset(hwo); } catch { /* ignore */ }
    for (const b of this.blocks) {
      if (b.busy) { try { this.wave.unprepare(hwo, b.hdr, this.whSize); } catch { /* ignore */ } b.busy = false; }
      try { this.k.free(b.hdr); } catch { /* ignore */ }
      try { this.k.free(b.data); } catch { /* ignore */ }
    }
    try { this.wave.close(hwo); } catch { /* ignore */ }
    this.blocks = [];
    this.hwo = null;
    this.started = false;
  }
}
