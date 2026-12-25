/**
 * PowerShell 2.0 兼容的旧系统探测脚本（Windows XP SP2 / Vista SP2 / 7，以及 32 位版本）。
 * 与 com2com.ts 的 COM2COM_PROBE_SCRIPT / netpath.ts 的 NET_PROBE_SCRIPT 输出同一份 JSON 结构。
 * 不用 ConvertTo-Json / ConvertFrom-Json / [ordered]@{} / Get-CimInstance / Get-PnpDevice /
 * Get-PnpDeviceProperty / Get-NetAdapter，JSON 由 DM-Json 手写输出；WMI 用 Get-WmiObject。
 * 已在 Windows 11 的 Windows PowerShell 5.1 上实际运行通过（返回可解析的 JSON）；
 * 其中只用了 PowerShell 2.0 已有的语法/命令。
 */

/** 旧系统 com2com 探测脚本。signer 是改架构期望的驱动签名主体。 */
export function legacyCom2ComProbeScript(signer: string): string {
  // 插入 PowerShell 单引号字面量：转义单引号，避免签名主体含引号时破坏脚本。
  const literal = "'" + String(signer).replace(/'/g, "''") + "'";
  return LEGACY_COM2COM_PROBE_SCRIPT.split("'__DMODEM_SIGNER__'").join(literal);
}

export const LEGACY_COM2COM_PROBE_SCRIPT = String.raw`$ErrorActionPreference = 'SilentlyContinue'
function DM-Escape([string]$s) {
  if ($null -eq $s) { return '' }
  $t = $s.Replace('\', '\\').Replace('"', '\"')
  $t = $t.Replace([string][char]13, '\r').Replace([string][char]10, '\n').Replace([string][char]9, '\t')
  return $t
}
function DM-Json($v) {
  if ($null -eq $v) { return 'null' }
  if ($v -is [bool]) { if ($v) { return 'true' } else { return 'false' } }
  if ($v -is [string]) { return '"' + (DM-Escape $v) + '"' }
  if ($v -is [System.Collections.IDictionary]) {
    $parts = @()
    foreach ($k in $v.Keys) { $parts += ('"' + (DM-Escape ([string]$k)) + '":' + (DM-Json $v[$k])) }
    return '{' + ($parts -join ',') + '}'
  }
  if ($v -is [System.Collections.IEnumerable]) {
    $parts = @()
    foreach ($x in $v) { $parts += (DM-Json $x) }
    return '[' + ($parts -join ',') + ']'
  }
  if ($v -is [ValueType]) { return [string]$v }
  return '"' + (DM-Escape ([string]$v)) + '"'
}
$r = @{}
$r.isAdmin = $false
try { $r.isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) } catch {}
$r.osBuild = 0
try { $r.osBuild = [int][Environment]::OSVersion.Version.Build } catch {}
$r.osCaption = ''
try { $os = Get-WmiObject -Class Win32_OperatingSystem -ErrorAction Stop; $r.osCaption = [string]$os.Caption } catch {}
$r.secureBoot = $null
try { $sb = Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\SecureBoot\State' -ErrorAction Stop; if ($null -ne $sb.UEFISecureBootEnabled) { $r.secureBoot = ([int]$sb.UEFISecureBootEnabled -eq 1) } } catch {}
$r.vbsStatus = $null; $r.hvciRunning = $false; $r.hvciConfigured = $false
try {
  $dg = Get-WmiObject -Namespace 'root\Microsoft\Windows\DeviceGuard' -Class Win32_DeviceGuard -ErrorAction Stop
  if ($dg) {
    $r.vbsStatus = [int]$dg.VirtualizationBasedSecurityStatus
    $r.hvciRunning = (@($dg.SecurityServicesRunning) -contains 2)
    $r.hvciConfigured = (@($dg.SecurityServicesConfigured) -contains 2)
  }
} catch {}
$r.hvciEnabled = $null
try { $hk = Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\DeviceGuard\Scenarios\HypervisorEnforcedCodeIntegrity' -ErrorAction Stop; if ($null -ne $hk.Enabled) { $r.hvciEnabled = ([int]$hk.Enabled -eq 1) } } catch {}
$r.driverState = ''; $r.driverPath = ''
try {
  $sd = Get-WmiObject -Class Win32_SystemDriver -Filter "Name='com0com'" -ErrorAction Stop
  if ($sd) { $r.driverState = [string]$sd.State; $r.driverPath = [string]$sd.PathName }
} catch {}
if (-not $r.driverState) { try { $svc = Get-Service -Name com0com -ErrorAction Stop; $r.driverState = [string]$svc.Status } catch {} }
$r.whcpInstalled = $false; $r.whcpSigner = ''; $r.whcpDir = ''
$expectedSigner = '__DMODEM_SIGNER__'
$driverFile = Join-Path $env:SystemRoot 'System32\drivers\com0com.sys'
if (Test-Path -LiteralPath $driverFile) { $r.whcpInstalled = $true; $r.whcpSigner = $expectedSigner; $r.whcpDir = 'System32\drivers' }
try {
  $repo = Join-Path $env:SystemRoot 'System32\DriverStore\FileRepository'
  $dirs = @(Get-ChildItem -LiteralPath $repo -ErrorAction SilentlyContinue | Where-Object { $_.PSIsContainer -and $_.Name -like 'com0com.inf_*' })
  foreach ($d in $dirs) {
    $cat = @(Get-ChildItem -LiteralPath $d.FullName -Filter '*.cat' -ErrorAction SilentlyContinue | Select-Object -First 1)
    if ($cat.Count -gt 0) {
      $subject = ''
      try { $sig = Get-AuthenticodeSignature -LiteralPath $cat[0].FullName -ErrorAction Stop; if ($sig.Status -eq 'Valid') { $subject = [string]$sig.SignerCertificate.Subject } } catch {}
      if (-not $subject) { try { $cert = [System.Security.Cryptography.X509Certificates.X509Certificate]::CreateFromSignedFile($cat[0].FullName); if ($cert) { $subject = [string]$cert.Subject } } catch {} }
      if ($subject -match 'Microsoft Windows Hardware Compatibility Publisher') { $r.whcpInstalled = $true; $r.whcpSigner = 'Microsoft Windows Hardware Compatibility Publisher'; $r.whcpDir = [string]$d.Name }
      elseif ($subject -match 'CyberCircuits') { $r.whcpInstalled = $true; $r.whcpSigner = 'CyberCircuits'; $r.whcpDir = [string]$d.Name }
    }
  }
} catch {}
$r.busStatus = ''; $r.ports = @(); $r.modems = @(); $r.modemAttach = @(); $r.modemDriverKeys = @{}
$all = @(Get-WmiObject -Class Win32_PnPEntity -ErrorAction SilentlyContinue)
try { $bus = @($all | Where-Object { $_.DeviceID -like 'ROOT\COM0COM*' } | Select-Object -First 1); if ($bus.Count -gt 0) { $r.busStatus = [string]$bus[0].Status } } catch {}
try {
  foreach ($p in @($all | Where-Object { $_.DeviceID -like 'COM0COM\PORT\*' } | Sort-Object DeviceID)) {
    $nm = [string]$p.Name
    $m = [regex]::Match($nm, '\((COM\d+)\)'); $port = ''; if ($m.Success) { $port = $m.Groups[1].Value }
    $st = [string]$p.Status; $pr = 0
    try { $pr = [int]$p.ConfigManagerErrorCode } catch {}
    if (-not $st) { if ($pr -eq 0) { $st = 'OK' } else { $st = 'Error' } }
    $r.ports += @{ instanceId = [string]$p.DeviceID; friendlyName = $nm; port = $port; status = $st; problem = $pr }
  }
} catch {}
try {
  $mlist = @($all | Where-Object { $_.PNPClass -eq 'Modem' -or $_.Service -eq 'Modem' -or $_.DeviceID -like 'ROOT\MODEM*' })
  foreach ($pe in $mlist) {
    $prime = 0; try { $prime = [int]$pe.ConfigManagerErrorCode } catch {}
    $pst = [string]$pe.Status; if (-not $pst) { if ($prime -eq 0) { $pst = 'OK' } else { $pst = 'Error' } }
    $r.modems += @{ name = [string]$pe.Name; instanceId = [string]$pe.DeviceID; status = $pst; problem = $prime; service = [string]$pe.Service }
  }
} catch {}
try {
  foreach ($mm in @($r.modems)) {
    $edk = 'HKLM:\SYSTEM\CurrentControlSet\Enum\' + [string]$mm.instanceId
    $drv = ''
    try { $drv = [string](Get-ItemProperty -LiteralPath $edk -Name Driver -ErrorAction Stop).Driver } catch {}
    if ($drv) { $ps2 = $drv.Split('\'); $mt = $ps2[$ps2.Length - 1]; if ($mt) { $r.modemDriverKeys[$mt] = [string]$mm.instanceId } }
  }
} catch {}
try { $rk = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SYSTEM\CurrentControlSet\Control\Class\{4D36E96D-E325-11CE-BFC1-08002BE10318}', $false); if ($rk) { foreach ($kn in @($rk.GetSubKeyNames())) { $k = $rk.OpenSubKey($kn); if ($k) { $at = [string]$k.GetValue('AttachedTo'); if ($at) { $inits = @(); try { $ik = $k.OpenSubKey('Init'); if ($ik) { foreach ($vn in $ik.GetValueNames()) { $inits += [string]$ik.GetValue($vn) }; $ik.Close() } } catch {}; $dcbx = ''; try { $dv = $k.GetValue('DCB'); if ($dv -and $dv.Length -ge 28) { $dcbx = (($dv | ForEach-Object { $_.ToString('X2') }) -join ' ') } } catch {}; $r.modemAttach += @{ key = [string]$kn; attachedTo = $at; friendlyName = [string]$k.GetValue('FriendlyName'); driverDesc = [string]$k.GetValue('DriverDesc'); infPath = [string]$k.GetValue('InfPath'); instanceId = [string]($r.modemDriverKeys[[string]$kn]); init = (@($inits) -join '|'); dcbHex = $dcbx } }; $k.Close() } }; $rk.Close() } } catch {}
Write-Output '---DMODEM-COM2COM-JSON---'
Write-Output (DM-Json $r)
Write-Output '---DMODEM-COM2COM-END---'`;

export const LEGACY_NET_PROBE_SCRIPT = String.raw`$ErrorActionPreference = 'SilentlyContinue'
function DM-Escape([string]$s) {
  if ($null -eq $s) { return '' }
  $t = $s.Replace('\', '\\').Replace('"', '\"')
  $t = $t.Replace([string][char]13, '\r').Replace([string][char]10, '\n').Replace([string][char]9, '\t')
  return $t
}
function DM-Json($v) {
  if ($null -eq $v) { return 'null' }
  if ($v -is [bool]) { if ($v) { return 'true' } else { return 'false' } }
  if ($v -is [string]) { return '"' + (DM-Escape $v) + '"' }
  if ($v -is [System.Collections.IDictionary]) {
    $parts = @()
    foreach ($k in $v.Keys) { $parts += ('"' + (DM-Escape ([string]$k)) + '":' + (DM-Json $v[$k])) }
    return '{' + ($parts -join ',') + '}'
  }
  if ($v -is [System.Collections.IEnumerable]) {
    $parts = @()
    foreach ($x in $v) { $parts += (DM-Json $x) }
    return '[' + ($parts -join ',') + ']'
  }
  if ($v -is [ValueType]) { return [string]$v }
  return '"' + (DM-Escape ([string]$v)) + '"'
}
$r = @{ adapters = @(); proxy = @{ enabled = $false; server = ''; pac = ''; autoDetect = $false }; error = '' }
try {
  $routes = @{}
  foreach ($rt in @(Get-WmiObject -Class Win32_IP4RouteTable -ErrorAction SilentlyContinue)) {
    if ([string]$rt.Destination -eq '0.0.0.0' -and [string]$rt.NextHop -ne '0.0.0.0') {
      $ix0 = [int]$rt.InterfaceIndex
      $mt = [int]$rt.Metric1
      if ((-not $routes.ContainsKey($ix0)) -or $mt -lt $routes[$ix0]) { $routes[$ix0] = $mt }
    }
  }
  $cfgs = @{}
  foreach ($c in @(Get-WmiObject -Class Win32_NetworkAdapterConfiguration -ErrorAction SilentlyContinue)) { $cfgs[[int]$c.Index] = $c }
  $list = @()
  foreach ($a in @(Get-WmiObject -Class Win32_NetworkAdapter -ErrorAction SilentlyContinue)) {
    if ([int]$a.NetConnectionStatus -ne 2) { continue }
    $ix = [int]$a.Index
    $alias = [string]$a.NetConnectionID
    if (-not $alias) { $alias = [string]$a.Name }
    $desc = [string]$a.Description
    $pnpid = [string]$a.PNPDeviceID
    $hw = $false
    if ($pnpid -and ($pnpid -notlike 'ROOT\*')) { $hw = $true }
    $virt = $false
    if ($pnpid -like 'ROOT\*') { $virt = $true }
    if ($desc -match 'Virtual|VirtualBox|VMware|Hyper-V|TAP-Windows|Tunnel|Miniport') { $virt = $true }
    $v4 = @(); $v6 = @()
    if ($cfgs.ContainsKey($ix)) {
      $c = $cfgs[$ix]
      if ($c.IPEnabled) {
        foreach ($ip in @($c.IPAddress)) {
          if ($ip) {
            $sx = [string]$ip
            if ($sx -match '^\d{1,3}(\.\d{1,3}){3}$') { $v4 += $sx }
            elseif ($sx -match ':') { $v6 += $sx }
          }
        }
      }
    }
    $metric = $null
    if ($routes.ContainsKey($ix)) {
      $metric = [int]$routes[$ix]
      if ($cfgs.ContainsKey($ix)) {
        try { if ($null -ne $cfgs[$ix].IPConnectionMetric) { $metric = $metric + [int]$cfgs[$ix].IPConnectionMetric } } catch {}
      }
    }
    $list += @{ alias = $alias; description = $desc; guid = [string]$a.GUID; ifIndex = $ix; status = 'Up'; hardware = $hw; virtual = $virt; media = [string]$a.AdapterType; physical = [string]$a.AdapterType; ndis = 0; ipv4 = $v4; ipv6 = $v6; routeMetric = $metric }
  }
  $r.adapters = $list
  $ies = Get-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings' -ErrorAction SilentlyContinue
  if ($ies) {
    $r.proxy.enabled = ([int]$ies.ProxyEnable -eq 1)
    $r.proxy.server = [string]$ies.ProxyServer
    $r.proxy.pac = [string]$ies.AutoConfigURL
    $r.proxy.autoDetect = ([int]$ies.AutoDetect -eq 1)
  }
} catch { $r.error = [string]$_.Exception.Message }
Write-Output '---DMODEM-NET-JSON---'
Write-Output (DM-Json $r)
Write-Output '---DMODEM-NET-END---'`;
