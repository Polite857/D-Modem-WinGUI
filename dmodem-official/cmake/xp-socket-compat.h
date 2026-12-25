/*
 * SPDX-License-Identifier: AGPL-3.0-only
 * Copyright (C) 2026 D-Modem Authors
 *
 * v2.2.0 Windows XP x86 build: what libre 4.12 needs when it is compiled for
 * Windows XP.  Force-included into every C file of libre (cmake/libre.cmake).
 *
 * libre's cmake/re-config.cmake defines _WIN32_WINNT=0x0A00 for its WIN32
 * build.  With that, ws2tcpip.h declares inet_pton/inet_ntop and the link
 * imports them from ws2_32.dll - functions Windows XP's ws2_32.dll does not
 * export (they are Vista+), so dmodemd.exe would fail to load on XP.
 * Lowering _WIN32_WINNT here (before the headers) and providing these two
 * functions on top of Windows 2000+ APIs removes those imports.
 */
#ifndef DMODEM_XP_SOCKET_COMPAT_H
#define DMODEM_XP_SOCKET_COMPAT_H

#ifdef _WIN32
#ifdef _WIN32_WINNT
#undef _WIN32_WINNT
#endif
#define _WIN32_WINNT 0x0501
#endif

#include <winsock2.h>
#include <ws2tcpip.h>
#include <stdio.h>
#include <string.h>

#ifdef _WIN32
#if defined(_WIN32_WINNT) && (_WIN32_WINNT < 0x0600)

/* getaddrinfo flags Windows XP's ws2tcpip.h does not declare (Vista+).
   Passing 0 is the old behaviour: no such hint. */
#ifndef AI_ADDRCONFIG
#define AI_ADDRCONFIG 0
#endif
#ifndef AI_NUMERICSERV
#define AI_NUMERICSERV 0
#endif

/* CryptoAPI's SHA-256 algorithm id (Windows Vista+ headers; the value is
   defined by the API).  libre's hmac_sha1.c names it for hmac_sha256. */
#ifndef CALG_SHA_256
#define CALG_SHA_256 0x0000800c
#endif

/* qos2.h is empty below _WIN32_WINNT 0x0600.  The QOS types and functions
   libre's src/udp/udp.c names when WIN32 are declared here for XP; the
   functions are the harmless stubs of cmake/qos-stubs.c (no qwave.dll on
   Windows XP, QoS is optional). */
#ifndef QOS_NON_ADAPTIVE_FLOW
typedef ULONG QOS_FLOWID, *PQOS_FLOWID;
typedef enum _QOS_TRAFFIC_TYPE {
	QOSTrafficTypeBestEffort,
	QOSTrafficTypeBackground,
	QOSTrafficTypeExcellentEffort,
	QOSTrafficTypeAudioVideo,
	QOSTrafficTypeVoice,
	QOSTrafficTypeControl
} QOS_TRAFFIC_TYPE, *PQOS_TRAFFIC_TYPE;
typedef struct _QOS_VERSION {
	USHORT MajorVersion;
	USHORT MinorVersion;
} QOS_VERSION, *PQOS_VERSION;
#define QOS_NON_ADAPTIVE_FLOW 0x00000002
WINBOOL WINAPI QOSCreateHandle(PQOS_VERSION Version, PHANDLE QOSHandle);
WINBOOL WINAPI QOSCloseHandle(HANDLE QOSHandle);
WINBOOL WINAPI QOSAddSocketToFlow(HANDLE QOSHandle, SOCKET Socket,
	PSOCKADDR DestAddr, QOS_TRAFFIC_TYPE TrafficType, DWORD Flags,
	PQOS_FLOWID FlowId);
WINBOOL WINAPI QOSRemoveSocketFromFlow(HANDLE QOSHandle, SOCKET Socket,
	QOS_FLOWID FlowId, DWORD Flags);
#endif

/* WSAStringToAddressA (Windows 2000+) parses numeric IPv4 and IPv6 strings.
   Returns 1 on success, 0 if the string is not an address of the family,
   -1 for another family - as inet_pton(3) on POSIX. */
static inline int inet_pton(int af, const char *src, void *dst)
{
	char buf[128];
	struct sockaddr_storage ss;
	int len = sizeof(ss);

	if (af != AF_INET && af != AF_INET6)
		return -1;
	if (!src || !dst)
		return 0;
	if (strlen(src) >= sizeof(buf))
		return 0;
	strcpy(buf, src);
	if (WSAStringToAddressA(buf, af, NULL,
			(struct sockaddr *)&ss, &len) != 0)
		return 0;
	if (af == AF_INET) {
		memcpy(dst, &((struct sockaddr_in *)&ss)->sin_addr, 4);
		return 1;
	}
	memcpy(dst, &((struct sockaddr_in6 *)&ss)->sin6_addr, 16);
	return 1;
}

/* The numeric text of an IPv4/IPv6 address (RFC 5952 for IPv6: the longest
   run of zero words is compressed).  As inet_ntop(3): dst, or NULL when the
   buffer is too small / the family is unknown. */
static inline const char *inet_ntop(int af, const void *src, char *dst,
		socklen_t size)
{
	char tmp[64];
	int n = -1;

	if (!dst || !src || size == 0)
		return NULL;
	if (af == AF_INET) {
		const unsigned char *b = (const unsigned char *)src;
		n = snprintf(tmp, sizeof(tmp), "%u.%u.%u.%u",
			b[0], b[1], b[2], b[3]);
	} else if (af == AF_INET6) {
		const unsigned short *w = (const unsigned short *)src;
		unsigned short a[8];
		int i, best = -1, bestlen = 0, cur = -1, curlen = 0;
		size_t o = 0;

		for (i = 0; i < 8; i++)
			a[i] = ntohs(w[i]);
		for (i = 0; i < 8; i++) {
			if (a[i] == 0) {
				if (cur < 0)
					cur = i;
				curlen++;
				if (curlen > bestlen) {
					best = cur;
					bestlen = curlen;
				}
			} else {
				cur = -1;
				curlen = 0;
			}
		}
		if (bestlen < 2)
			best = -1;
		/* RFC 5952: emit one "::" at the longest run of zero words,
		   then the remaining words separated by single colons. */
		for (i = 0; i < 8; ) {
			if (best == i) {
				tmp[o++] = ':';
				tmp[o++] = ':';
				i += bestlen;
				continue;
			}
			if (i > 0 && best != i)
				tmp[o++] = ':';
			o += (size_t)snprintf(tmp + o, sizeof(tmp) - o,
				"%x", a[i]);
			i++;
		}
		tmp[o] = 0;
		n = (int)o;
	}
	if (n < 0 || (socklen_t)n >= size)
		return NULL;
	memcpy(dst, tmp, (size_t)n + 1);
	return dst;
}

#endif /* _WIN32_WINNT < 0x0600 */
#endif /* _WIN32 */

#endif /* DMODEM_XP_SOCKET_COMPAT_H */
