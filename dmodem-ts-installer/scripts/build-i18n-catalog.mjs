import fs from 'node:fs';
const root='E:/DSH/dmodem-ts-installer';
const cn=JSON.parse(fs.readFileSync(root+'/out/cn-strings.json','utf8'));
const raw=JSON.parse(fs.readFileSync(root+'/out/i18n-en.raw.json','utf8'));
let manual={}; try{ manual=JSON.parse(fs.readFileSync(root+'/out/i18n-en.manual.json','utf8')); }catch{}
function unescapeSrc(s){ return s.replace(/\\(\\|'|"|n|r|t|b|f|v|0|x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4})/g,(m,c)=>{ if(c==='n')return '\n'; if(c==='r')return '\r'; if(c==='t')return '\t'; if(c==='b')return '\b'; if(c==='f')return '\f'; if(c==='v')return '\v'; if(c==='0')return '\0'; if(c[0]==='x')return String.fromCharCode(parseInt(c.slice(1),16)); if(c[0]==='u')return String.fromCharCode(parseInt(c.slice(1),16)); return c; }); }
function renameZh(s){ return s.replace(/D-Modem\s*安装(?:器|程序|向导)/g,'D-Modem-WinGUI').replace(/安装(?:器|程序|向导)/g,'D-Modem-WinGUI'); }
function renameEn(s){ return s.replace(/\b(?:the\s+)?(?:installer|installation program|install program|installation wizard|setup wizard|installer app)\b/gi,'D-Modem-WinGUI').replace(/D-Modem[\s-]+D-Modem-WinGUI/g,'D-Modem-WinGUI'); }
const catalog={}; let missing=[];
for (const [zhRaw] of cn){ const zh=unescapeSrc(zhRaw); const enRaw = manual[zhRaw] ?? raw[zhRaw]; if (enRaw===undefined){ missing.push(zhRaw); continue; } const k=renameZh(zh); const v=renameEn(unescapeSrc(enRaw)).replace(/D-Modem-WinGUI\s+D-Modem-WinGUI/g,'D-Modem-WinGUI'); catalog[k]=v; }
// extra UI strings introduced by v2.1.1
const extra={ 'JavaScript 启动方式：正在检测…':'JavaScript launch mode: checking…', '检测外部 JS 引擎':'Rescan engines', 'JavaScript 启动方式：':'JavaScript launch mode: ' };
for(const [k,v] of Object.entries(extra)) catalog[k]=v;
const overrides={ '刷新 com2com 状态':'Refresh status', 'D-Modem 摘机通话时，扬声器实时播放握手音：左声道=对方，右声道=D-Modem。取消勾选立即静音（无需重启）。':'While D-Modem is off-hook the speaker plays the handshake tone: left = other party, right = D-Modem. Uncheck to mute (no restart).' };
for(const [k,v] of Object.entries(overrides)) catalog[renameZh(k)]=v;
const overrides2={
 'D-Modem 是开源的软件调制解调器：通过 SIP 语音通道收发数据、传真和文本电话，无需调制解调器硬件。\n接下来会检查运行条件、配置 SIP，并把程序、配置和桌面控制面板安装到这台电脑。':'D-Modem is an open-source software modem: data, fax and text telephone over SIP, with no modem hardware.\nNext it checks this PC, configures SIP, and installs the program, settings and desktop control panel.',
 '本安装器不会设置开机自启，不写注册表启动项，也不创建计划任务。\nD-Modem 只会在你手动打开控制面板并点击“一键启动”后运行。\n默认安装到当前用户目录；安装 com2com 驱动时会通过 UAC 请求管理员权限。':'This installer adds no startup entries, Run keys or scheduled tasks.\nD-Modem runs only after you click "One-Click Start" in its Control Panel.\nInstalls under your user folder; the com2com driver installation requests admin rights via UAC.',
 '安装前请先确认下面三件事；安装 com2com 虚拟串口驱动时会通过 UAC 请求管理员权限。':'Before installing, check these three points. Installing the com2com driver will request admin rights via UAC.',
 '安装 com2com 驱动时通过 UAC 请求管理员权限 · 不设置开机自启':'Installing the com2com driver requests admin rights via UAC · No auto-start',
 '检查更新':'Updates',
 '刷新 com2com 状态':'Refresh status',
};
for(const [k,v] of Object.entries(overrides2)) catalog[renameZh(k)]=v;
// v2.1.1 收尾：英文界面比例/截断专项。英文比中文长，长句既要短，也要给多行留高度。
const overrides3={
 '欢迎安装 D-Modem':'Welcome to D-Modem',
 '选择安装位置':'Choose install folder',
 '配置 SIP 账号':'Configure SIP account',
 '常用运行设置':'Runtime settings',
 '检查环境并开始安装':'Check & install',
 '安装完成，可以开始使用':'Installation complete',
 '安装前请先确认下面三件事；安装 com2com 虚拟串口驱动时会通过 UAC 请求管理员权限。':'Before you begin: installing the com2com driver will request admin rights via UAC.',
 '选择 D-Modem 的主程序、配置、日志和控制面板要放到的文件夹。':'Choose where to place D-Modem, its configuration, logs and Control Panel.',
 '带 * 的项为必填；SIP 代理可选。安装器会把这些值写入共享的 config.env。':'Fields marked * are required. SIP proxy is optional. Saved to config.env.',
 '按需要调整；使用默认值也可以。安装后可在控制面板里继续修改。':'Adjust these if needed; defaults work. You can change them later in the Control Panel.',
 '安装器会检查运行条件、端口和目录权限；需要处理的问题会直接说明。':'Checks requirements, ports and folder permissions. Any blockers are shown below.',
 '直连注册服务器时，SIP 代理留空即可。若运营商或网络要求出站代理，请填写代理地址和端口（常用 5060）。':'Direct registration: leave SIP proxy blank. If an outbound proxy is required, enter its host and port (usually 5060).',
 '用户名、密码、注册服务器和端口是 D-Modem 的必填 SIP 配置。密码在屏幕上只显示掩码。\n请仅填写主机名或 IPv4 地址，不要带 sip: 或 http:// 前缀。\n文档提示：域名可能被解析为 IPv6 而无法注册，服务端地址优先填写 IPv4。':'Required: username, password, registrar server and port.\nEnter only a hostname or IPv4 address (no sip: or http:// prefix).\nIf a domain resolves to IPv6 and registration fails, use its IPv4 address.',
 '默认位置：':'Default: ',
 '（当前用户可写，无需管理员权限）':' (writable by you; no admin rights)',
 '安装 com2com 驱动时通过 UAC 请求管理员权限 · 不设置开机自启':'com2com setup uses UAC · No auto-start',
 '以后可双击桌面的 D-Modem 图标进入控制面板':'Desktop icon: D-Modem to reopen this panel',
 '本安装器不会设置开机自启，不写注册表启动项，也不创建计划任务。\nD-Modem 只会在你手动打开控制面板并点击“一键启动”后运行。\n默认安装到当前用户目录；安装 com2com 驱动时会通过 UAC 请求管理员权限。':'No auto-start entries or scheduled tasks are created.\nD-Modem runs only when you click "One-Click Start" in the Control Panel.\nInstalls under your user folder; com2com driver setup requests admin rights via UAC.',
 'D-Modem 是 AGPL-3.0-only 开源软件。安装程序只负责检测、配置、复制和启动，不修改主程序。':'D-Modem is AGPL-3.0-only open source. D-Modem-WinGUI checks, configures, copies and starts; it never modifies dmodemd.',
 '安装器已把控制面板、dmodemd.exe、共享配置 config.env 和桌面图标写入并校验。\n点击“立即启动 D-Modem”会启动调制解调器并打开控制面板；也可以只打开控制面板稍后启动。\n以后双击桌面的 D-Modem 图标即可进入控制面板。':'The Control Panel, dmodemd.exe, config.env and desktop icon were installed and verified.\n"Start D-Modem Now" starts the modem and opens the Control Panel. You can also open it and start later.\nNext time, open the panel from the D-Modem desktop icon.',
 '安装器会复制文件、写入共享配置、校验主程序并创建桌面 D-Modem 图标。\n若安全软件询问，请允许创建快捷方式或放行安装程序。':'D-Modem-WinGUI copies files, writes config.env, verifies the program and creates a desktop icon.\nIf security software asks, allow the shortcut or the Setup app.',
 '网络路径（三个开关默认关闭 = 强制直连，仅绑定直连网卡接口）':'Network path (all switches off = direct only, LAN interface only)',
 '连接速率（D-Modem 实时连接统计 · 每 0.7 秒刷新）':'Connection speed (live D-Modem stats · updates every 0.7 s)',
 '当前实际生效的网络路径：正在检测…':'Active network path: checking…',
 'D-Modem 摘机通话时，扬声器实时播放握手音：左声道=对方，右声道=D-Modem。取消勾选立即静音（无需重启）。':'While D-Modem is off-hook the speaker plays the handshake tone: left = other party, right = D-Modem. Uncheck to mute instantly.',
 '监听已开启：D-Modem 摘机后，将用扬声器实时播放握手音。':'Monitor on: handshake audio plays when D-Modem goes off-hook.',
 '密码留空不修改。保存后若 D-Modem 正在运行，会询问是否立即重启。':'Blank password = keep existing.\nIf running, you\'ll be asked to restart.',
 '留空 = 不修改已存密码':'Blank = keep existing',
 '手动 SIP 出站代理':'SIP proxy',
 'com2com: 自动\nTCP: host:port · COM5':'com2com: auto\nTCP: host:port · COM5',
 '当前日志（最多显示末尾 64 KB；密码已脱敏）':'Current log (last 64 KB shown; passwords masked)',
 '状态：正在检查…':'Status: checking…',
 '允许 T.38 传真（SIP_T38，默认开启）':'Allow T.38 fax (SIP_T38, default on)',
 '留空=默认，1–41；数值越小越稳':'Blank = default, 1–41; lower is steadier',
 '如 USA / CHN，作为 -c 参数':'e.g. USA / CHN (for -c)',
 'com2com: 自动\nTCP: host:port · COM5':'com2com: auto\nTCP: host:port',
 'com2com: 自动\nTCP: host:port':'com2com: auto\nTCP: host:port',
 '20–1000；现场文档建议 200，两端都设置效果更好':'20–1000 ms; 200 is recommended (set it at both ends)',
 'com2com 时安装时自动分配；TCP 如 127.0.0.1:2323':'Auto-assigned for com2com; TCP e.g. 127.0.0.1:2323',
 '允许 SIP over TCP（默认关闭）':'Allow SIP over TCP',
 '允许 T.38 传真（默认开启）':'Allow T.38 fax',
 '留空=默认；DSP_V91_K 取 1–41，数值越小越稳':'Blank = default; DSP_V91_K 1–41 (lower is steadier)',
 ' 可写入，将创建 D-Modem.lnk。':' is writable; D-Modem.lnk will be created.',
 '默认 com2com；COM 需已有串口；TCP 免驱动':'Default: com2com; COM: port; TCP: no driver',
 '本安装不会开机自启。需要停止或重启 D-Modem 时，请打开控制面板操作。':'No auto-start. Use the Control Panel to stop or restart D-Modem.',
};
for(const [k,v] of Object.entries(overrides3)) catalog[renameZh(k)]=v;


const lines=['// 自动生成：npm run i18n:catalog（scripts/build-i18n-catalog.mjs）。不要手改。','// 键 = 中文界面原文（已把旧称呼统一为 D-Modem-WinGUI），值 = 英文。','export const EN_CATALOG: Record<string, string> = '+JSON.stringify(catalog,null,1)+';',''].join('\n');
fs.writeFileSync(root+'/src/i18n-catalog.ts',lines);
console.log('catalog entries',Object.keys(catalog).length,'missing',missing.length);
if(missing.length) console.log(missing.slice(0,5).map(s=>JSON.stringify(s)).join('\n'));
