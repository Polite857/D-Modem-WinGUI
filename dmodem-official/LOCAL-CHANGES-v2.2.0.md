# dmodem-official local changes — D-Modem-WinGUI v2.2.0

Upstream baseline: https://github.com/D-Modem/D-Modem commit
`28debd2afd5eac734197754d182cc25387a81c49` (same as v2.1.1).

This working tree adds the Windows XP x86 (32-bit) build support on top of the v2.1.1 local
changes (12 files, +916/−39; see LOCAL-CHANGES-v2.1.1.md / .patch). The v2.2.0 delta is
**4 modified files and 2 new files**:

| File | What |
|---|---|
| `cmake/libre.cmake` | qwave is linked only when DMODEM_WINNT >= 0x0600 (no qwave.dll on XP); for Win32 32-bit libre builds define HAVE_QOS_FLOWID / HAVE_PQOS_FLOWID (its check_type_size fails on i686 because qos2.h's ULONG and udp.c's own UINT32 differ) and force-include cmake/xp-socket-compat.h; link cmake/qos-stubs.c as `dmodem_qos_stubs` for DMODEM_WINNT < 0x0600. |
| `cmake/qos-stubs.c` (new) | WinXP x86 stubs for the four optional QoS functions libre's udp.c references (QOSCreateHandle / QOSCloseHandle / QOSAddSocketToFlow / QOSRemoveSocketFromFlow). They return FALSE + ERROR_NOT_SUPPORTED; dmodemd's SIP path never calls udp_settos. |
| `cmake/xp-socket-compat.h` (new, force-included into libre's C files for the 32-bit build) | Lowers `_WIN32_WINNT` to 0x0501 for libre (which otherwise sets 0x0A00), supplies WinXP inet_pton/inet_ntop via WSAStringToAddressA and an RFC 5952 IPv6 formatter, defines the missing getaddrinfo flags (AI_ADDRCONFIG / AI_NUMERICSERV as 0), CALG_SHA_256 (0x800c) and the QOS types/prototypes qos2.h does not expose below 0x0600. Removes the ws2_32 inet_pton/inet_ntop imports (Vista+ exports XP lacks). |
| `frontend/dmodemd/windows_dte.cpp` | CancelIoEx is resolved at run time from kernel32 (GetProcAddress) and falls back to CancelIo on XP (5 call sites now use `cancel_io_ex`); getaddrinfo uses AI_NUMERICSERV only when the SDK declares it (XP: AI_PASSIVE only). |
| `frontend/dmodemd/portable.h` | For `_WIN32_WINNT < 0x0600`: inline inet_pton via WSAStringToAddressA (sip.cpp's numeric IPv4/IPv6 parsing). |
| `frontend/dmodemd/run_loop.cpp` | The console control handler is a named WINAPI function (a captureless lambda is cdecl on 32-bit MinGW and cannot convert to the __stdcall PHANDLER_ROUTINE). |

The exact delta is `LOCAL-CHANGES-v2.2.0.patch` (unified diff against the v2.1.1 snapshot's
dmodem-official files, which already include all v2.1.1 local changes). All other source files are
byte-identical to the v2.1.1 snapshot (checked by SHA-256).

## XP x86 build used for the shipped payload

- Tools: `E:\DSH\toolchain\w64devkit\bin\i686-w64-mingw32-g++` (GCC 16.2.0), cmake, ninja.
- Wrapper: `E:\DSH\build-x86-wrapper` (copy of the v2.1.1 mingw-w64 wrapper with the i686 toolchain file
  `i686-w64-mingw32-toolchain.cmake`): adds `-include re_mingw_threads.h` to CMAKE_C/CXX_FLAGS and
  patches libre's HAVE_THREADS; the dependency source trees (libre v4.12.0, mbedtls v3.6.7) were copied
  from the x64 build tree (out of the public tree).
- Configure: `cmake -S build-x86-wrapper -B build-win-x86 -G Ninja -DCMAKE_TOOLCHAIN_FILE=.../i686-w64-mingw32-toolchain.cmake -DDMODEM_WINNT=0x0501 -DDMODEM_USB=OFF -DDMODEM_TESTS=OFF -DDMODEM_DMODEMD=ON`.
- Linker: `-static -Wl,--major-subsystem-version=5,--minor-subsystem-version=1` (PE subsystem 5.01, machine i386).
- `i686-w64-mingw32-strip.exe -s` → `payload/dmodemd-x86.exe`, 3,843,584 bytes,
  SHA-256 `28d65857944a4d51cc35277ac9f10f8ff0632153248b9610296926aaeaa879f0`.
- Import audit (objdump -p, 240 unique imports): ADVAPI32 14, IPHLPAPI 1, KERNEL32 85, msvcrt 107,
  WINMM 2, WS2_32 5, WSOCK32 26. No Vista+ functions (GetTickCount64, SRWLock/condition variables,
  InitOnce, Fls*, CancelIoEx, inet_pton/inet_ntop, etc. are absent); IPHLPAPI is only GetAdaptersInfo;
  WS2_32 only WSADuplicateSocketW / WSASocketW / WSAStringToAddressA / freeaddrinfo / getaddrinfo.
- `dmodemd-x86.exe -v` prints `D-Modem: version 1.0.0 Dec 25 2026 13:11:19` on the Windows 11 host.

**Not verified on a real Windows XP machine** (no XP hardware/VM run was part of this build).