/*
 * SPDX-License-Identifier: AGPL-3.0-only
 * Copyright (C) 2026 D-Modem Authors
 *
 * v2.2.0 Windows XP x86 build: qwave.dll (Windows Vista+) does not exist on
 * Windows XP.  libre's src/udp/udp.c references these four optional QoS
 * functions on every WIN32 build, so with qwave removed from the link line
 * they are provided here as harmless stubs that report failure.
 * Nothing on dmodemd's SIP/DTE path calls udp_settos/sip_settos; the QoS
 * hints are optional and their absence does not affect SIP or RTP.
 */
#include <winsock2.h>
#include <windows.h>
/* qos2.h is empty when _WIN32_WINNT < 0x0600; this file only needs its types. */
#undef _WIN32_WINNT
#define _WIN32_WINNT 0x0600
#include <qos2.h>

WINBOOL WINAPI QOSCreateHandle(PQOS_VERSION Version, PHANDLE QOSHandle)
{
	(void)Version;
	(void)QOSHandle;
	SetLastError(ERROR_NOT_SUPPORTED);
	return FALSE;
}

WINBOOL WINAPI QOSCloseHandle(HANDLE QOSHandle)
{
	(void)QOSHandle;
	SetLastError(ERROR_NOT_SUPPORTED);
	return FALSE;
}

WINBOOL WINAPI QOSAddSocketToFlow(HANDLE QOSHandle, SOCKET Socket,
	PSOCKADDR DestAddr, QOS_TRAFFIC_TYPE TrafficType, DWORD Flags,
	PQOS_FLOWID FlowId)
{
	(void)QOSHandle; (void)Socket; (void)DestAddr;
	(void)TrafficType; (void)Flags; (void)FlowId;
	SetLastError(ERROR_NOT_SUPPORTED);
	return FALSE;
}

WINBOOL WINAPI QOSRemoveSocketFromFlow(HANDLE QOSHandle, SOCKET Socket,
	QOS_FLOWID FlowId, DWORD Flags)
{
	(void)QOSHandle; (void)Socket; (void)FlowId; (void)Flags;
	SetLastError(ERROR_NOT_SUPPORTED);
	return FALSE;
}
