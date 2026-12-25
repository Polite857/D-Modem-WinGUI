# koffi.node for the Windows XP / 32-bit build

- Size: 2,836,554 bytes
- SHA-256: `55f962c7c29b3b2621e63849c34e69d59090fcaed5144da7ae7aa8e61c1746fc`
- Component: Koffi 3.5.1 (MIT, Copyright (c) 2026 Niels Martignène), N-API 8.
- Source: https://registry.npmjs.org/koffi/-/koffi-3.5.1.tgz (MIT).
- Built from that source with `i686-w64-mingw32-g++` (w64devkit GCC 16.2.0), `_WIN32_WINNT=0x0501`,
  `WINVER=0x0501`, subsystem version 5.01, PE32 x86.

## Why rebuild

The official `@koromix/koffi-win32-ia32@3.5.1` prebuilt `koffi.node` (1,290,240 B,
`4824a553eb7e9db56c845b4e3e97017268fa6cda429fa246d612bd9c24ff9379`) statically imports
Vista+ kernel32 functions (GetTickCount64, SRW locks, condition variables, InitOnce, Fls*, etc.)
and NODE.EXE, so it cannot load in a renamed 32-bit Node Legacy SEA on Windows XP.

## Changes relative to koffi 3.5.1 source

1. `GetTickCount64()` -> `GetTickCount()` (base.cc).
2. `FILE_END_OF_FILE_INFO` / `SetFileInformationByHandle` -> `SetFilePointerEx` + `SetEndOfFile`.
3. `SHGetKnownFolderPath(FOLDERID_...)` -> `SHGetFolderPathW(CSIDL_APPDATA / CSIDL_LOCAL_APPDATA)`.
4. `inet_pton` -> a small IPv4 `inet_addr` shim (no Vista+ import).
5. `GetUserPreferredUILanguages` -> compile it only for `_WIN32_WINNT >= 0x0600`, else
   `GetUserDefaultUILanguage()`.
6. `NAPI_EXTERN` and Koffi's uv import are emptied; the napi_* / uv_* imports are resolved
   dynamically with `GetProcAddress(GetModuleHandleW(NULL), ...)` (the executable is renamed to
   D-Modem-Setup-x86.exe / D-Modem.exe, so a static NODE.EXE import would fail).

The generated object has 198 imports from ADVAPI32, KERNEL32, msvcrt, ole32, SHELL32, USER32 and
WS2_32 only: zero Vista+ imports and zero NODE.EXE static imports (objdump/win import audit in
`out/v220/research/`). It was loaded with `process.dlopen` by the 32-bit Node Legacy v24.24.0
`node.exe` on the Windows 11 build host and loaded user32/kernel32 functions successfully.

**Not yet verified on a real Windows XP machine.** The 32-bit Node Legacy template itself
(out/node-legacy/x86) is the official `node-v24.24.0-win-x86.zip` node.exe
(SHA-256 43bcce3b33e53638062f662917221935ddfbbd1fdddbd4652b2e3fae244368f0, subsystem 5.01).

License text: `licenses/Koffi-MIT.txt`.
