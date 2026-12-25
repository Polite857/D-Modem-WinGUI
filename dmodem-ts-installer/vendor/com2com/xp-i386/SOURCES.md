# com2com XP / 32-bit payload (com0com 3.0.0.0 i386, CyberCircuits signed)

These 7 files are the i386 part of the com0com 3.0.0.0 signed package. They are used by the
32-bit `D-Modem-Setup-x86.exe` build only (process.arch == ia32). The 64-bit built-in payload
(`vendor/com2com/payload/`, Microsoft WHCP signed) is left untouched and is selected only by
the x64 build. **Never mix the two payloads on one machine.**

## Where the bytes came from

- Upstream package: `com0com-3.0.0.0-i386-and-x64-signed.zip` (SourceForge, 2017-07-13),
  SHA-256 `6e5d4359865277430d4ae88c73fb7e648a0ed8e81aea5002478179cfcb0bb0e1` according to the
  SourceForge file metadata (direct download returned HTTP 403 during research).
- Bytes used here: the GitHub mirror `BrickBot/Archive` release asset
  `com0com-3.0.0.0-Win-x86_x64_ManualInstall-Signed.zip` (293,928 B,
  SHA-256 `343c6ab0b4aafbc8092f1362aa6b931683955182a7c3afde903ef4d23df8036b`), directory `i386/`.
  The mirror's amd64/ files are byte-identical to the Microsoft WHCP x64 payload already in
  `vendor/com2com/payload/`, which supports the same-upstream claim. Verify both hashes again before release.
- The `i386/` directory has no separate `cncport.cat`/`comport.cat`: all three INF files share the
  single `com0com.cat` catalog. That is why only 7 files (not 9) are packaged.

## Files (manifest.json is authoritative)

| File | Bytes | SHA-256 |
|---|---:|---|
| com0com.sys | 71,088 | 5f6b3f03160cd4a539337c79b44242dfad6095d1752dae94271dd6e20d733c02 |
| com0com.cat | 10,595 | 4e7a71c21e867190ed8c02d41bcc224682ca1162eb20193160c6fef21b1a2bad |
| com0com.inf | 3,635 | d4e49d561800d1dad11dacd803b21d85e04523eb15c85a28cf7c94e5867231ec |
| cncport.inf | 3,100 | 2485cf4073418d6051c16289dab47663c0d6d7fd1b02a1b7f7f4241b97f5a2ed |
| comport.inf | 3,182 | e901239f3b05a952d2bb63fd9f30b6898521c4e943bbc1d03219cf09ee42a517 |
| setupc.exe | 17,840 | 201e3ce5f2fbe501fb8ca125e1874d7d2d757761eb3a86dddaf324704fca7da3 |
| setup.dll | 63,408 | 6dd5b57c7236f3c5170eb40825505fc8d1327c7a5098eec8267a3b2b8cec4649 |

Optional GUI `setupg.exe` (requires .NET 2.0) and the vendor `ReadMe.txt` are not embedded.

## Signature and Windows XP notes

- Authenticode signer: CyberCircuits (CN=CyberCircuits, O=CyberCircuits, C=NZ), an SPC
  catalog signature (2016-01-04 .. 2018-01-27, expired), **not** WHQL/WHCP and not a
  Microsoft Windows Hardware Compatibility Publisher signature. Windows XP x86 does not enforce
  kernel-mode driver signing, so the driver can be installed; Windows XP x64 and modern 64-bit
  Windows must keep using the WHCP x64 payload (com2com.ts selects by process architecture).
- PE headers: com0com.sys native subsystem, OS 6.0 / subsystem version 5.0; setupc.exe and
  setup.dll GUI subsystem, OS 6.0 / subsystem 5.0. XP's loader uses the subsystem version.
- Windows XP has no pnputil.exe and no DriverStore. The XP branch of com2com.ts runs
  `setupc.exe install PortName=COM# PortName=COM#` and then `setupc.exe update`, temporarily
  setting `HKLM\Software\Policies\Microsoft\Windows\DeviceInstall\Settings\SuppressNewHWUI=1`
  (per the com0com ReadMe) and restoring the previous value afterwards.
- Driver-present detection on XP checks `System32\drivers\com0com.sys`, the `com0com` service
  and the CyberCircuits catalog; it does not scan the DriverStore.

## Licence / source

GPL-2.0-or-later. See `LICENSE-GPL-2.0.txt` (same text as `licenses/com0com-GPL-2.0.txt`) and
`SOURCE-OFFER.txt`. Upstream: https://com0com.sourceforge.net/ · source package
`com0com-3.0.0.0.zip` SHA-256 `6751e911f73980b23cc878a456eb99d1dc6d0603c11c1d3ced109abe1c556380`.
