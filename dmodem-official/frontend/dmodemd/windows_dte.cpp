/*
 * SPDX-License-Identifier: AGPL-3.0-only
 * Copyright (C) 2026 D-Modem Authors
 *
 *    windows_dte.cpp - dmodemd's DTE on Windows: a TCP connection, a
 *                      COM port or a named pipe (windows_dte.h)
 *
 */

#include <cerrno>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>

#include <aclapi.h>

#include <dcore.h>
#include <log.h>

#include "dm_types.h"
#include "portable.h"
#include "windows_dte.h"
#include "wire.h"

#define ERR(fmt, ...) fprintf(stderr, "error: " fmt, ##__VA_ARGS__)
#define DBG(fmt, ...) dcore::log_printf(1, "dte: " fmt, ##__VA_ARGS__)

namespace dmd {

namespace {

/* a reader thread to the main loop: ESC, then what it means (DSR_OFF:
   the DTE gone, DSR_ON: there) */
const unsigned char ESC = 0xff, DSR_OFF = 0x00, DSR_ON = 0x01;

/* the COM port's reader: how long it sleeps when the port has nothing
   (a read returns at once with what there is; Wine never ends an
   overlapped read that waits for the first character), and how long a
   write waits for the other end, in ms */
const DWORD READ_POLL_MS = 5, WRITE_WAIT_MS = 200;

/* a named pipe's buffers each way, and how often --pipe-connect tries
   a pipe that isn't there (yet), in ms */
const DWORD PIPE_BUFFER = DWORD{64} * 1024, CONNECT_RETRY_MS = 500;

/* CancelIoEx is Windows Vista+ (and the Windows XP SDK headers with
   _WIN32_WINNT 0x0501 do not declare it).  Resolve it at run time; on XP
   cancel all pending I/O of that handle with CancelIo instead (the pipe
   handles here have one overlapped operation at a time). */
typedef BOOL (WINAPI *DmodemCancelIoExFn)(HANDLE, LPOVERLAPPED);
BOOL cancel_io_ex(HANDLE h, LPOVERLAPPED ov)
{
	static DmodemCancelIoExFn fn = (DmodemCancelIoExFn)GetProcAddress(
		GetModuleHandleA("kernel32.dll"), "CancelIoEx");
	if (fn)
		return fn(h, ov);
	return CancelIo(h);
}

/* n octets to the stream socket fd, all of them (it waits) */
bool send_all(int fd, const char *p, s32 n)
{
	while (n > 0) {
		int r = fd_write(fd, p, n);
		if (r <= 0)
			return false;
		p += r;
		n -= r;
	}
	return true;
}

} // namespace

/*
 *    TCP
 */

/* the sockets closed */
TcpDte::~TcpDte()
{
	if (client_ >= 0)
		fd_close(client_);
	if (listen_ >= 0)
		fd_close(listen_);
}

/* see windows_dte.h */
bool TcpDte::open(const char *spec)
{
	std::string s = spec ? spec : "", host = "127.0.0.1", port = s;
	size_t colon = s.rfind(':');
	struct addrinfo hints = {}, *ai = nullptr;
	int on = 1;

	if (colon != std::string::npos) {
		host = s.substr(0, colon);
		port = s.substr(colon + 1);
		/* ([::1]:2323) */
		if (host.size() > 1 && host.front() == '[' &&
		    host.back() == ']')
			host = host.substr(1, host.size() - 2);
	}
	if (!net_init())
		return false;
	hints.ai_family = AF_UNSPEC;
	hints.ai_socktype = SOCK_STREAM;
#ifdef AI_NUMERICSERV
	hints.ai_flags = AI_PASSIVE | AI_NUMERICSERV;
#else
	/* (Windows XP's getaddrinfo has no AI_NUMERICSERV, but still takes a
	   numeric port string) */
	hints.ai_flags = AI_PASSIVE;
#endif
	if (getaddrinfo(host.empty() ? nullptr : host.c_str(), port.c_str(),
			&hints, &ai) || !ai) {
		ERR("--tcp %s: no such address\n", spec);
		return false;
	}
	listen_ = socket_cloexec(ai->ai_family, SOCK_STREAM, IPPROTO_TCP);
	if (listen_ < 0 ||
	    setsockopt((SOCKET)listen_, SOL_SOCKET, SO_EXCLUSIVEADDRUSE,
		       (const char *)&on, sizeof(on)) ||
	    bind((SOCKET)listen_, ai->ai_addr, (int)ai->ai_addrlen) ||
	    listen((SOCKET)listen_, 1)) {
		ERR("--tcp %s: can't listen there (error %d)\n", spec,
		    WSAGetLastError());
		freeaddrinfo(ai);
		if (listen_ >= 0)
			fd_close(listen_);
		listen_ = -1;
		return false;
	}
	freeaddrinfo(ai);
	set_nonblocking(listen_);
	where_ = (host.find(':') != std::string::npos ? "[" + host + "]" :
		  host) + ":" + port;
	return true;
}

/* the listener's connection while there is none; the modem's room
   after */
bool TcpDte::want_read(const dcore::Modem &m)
{
	return client_ < 0 || m.dte_space() > 0;
}

/* the DTE gone: a call hung up, its output dropped, the next connection
   awaited */
void TcpDte::drop(dcore::Modem &m, const char *why)
{
	DBG("%s: %s: hanging up\n", where_.c_str(), why);
	if (m.link_state() != dcore::LinkState::Idle)
		m.hangup();
	fd_close(client_);
	client_ = -1;
	out_.clear();
}

/* a connection taken, or its characters into the modem */
s16 TcpDte::serve(dcore::Modem &m)
{
	char buf[4096];
	s32 room = m.dte_space();
	int n;

	if (client_ < 0) {
		SOCKET s = accept((SOCKET)listen_, nullptr, nullptr);
		int on = 1;
		if (s == INVALID_SOCKET)
			return 0;
		client_ = (int)s;
		set_nonblocking(client_);
		setsockopt(s, IPPROTO_TCP, TCP_NODELAY, (const char *)&on,
			   sizeof(on));
		DBG("%s: a DTE connected\n", where_.c_str());
		return 0;
	}
	if (room <= 0)
		return 0;
	if (room > (s32)sizeof(buf))
		room = sizeof(buf);
	n = fd_read(client_, buf, room);
	if (n < 0) {
		if (errno == EAGAIN || errno == EINTR)
			return 0;
		drop(m, "the connection failed");
		return 0;
	}
	if (n == 0) {
		drop(m, "the DTE closed the connection");
		return 0;
	}
	m.dte_input(buf, n);
	return 0;
}

/* what waits, as much as the connection takes now */
void TcpDte::flush()
{
	while (client_ >= 0 && !out_.empty()) {
		int n = fd_write(client_, out_.data(), (int)out_.size());
		if (n <= 0) {
			if (n < 0 && errno != EAGAIN && errno != EINTR)
				out_.clear();
			return;
		}
		out_.erase(0, n);
	}
}

/* the modem's characters: to the connection, what it can't take now
   kept (up to BUFFER); with no connection they go nowhere */
s32 TcpDte::write(const char *buf, s32 n)
{
	s32 took = 0;

	if (n <= 0)
		return 0;
	if (client_ < 0)
		return n;
	flush();
	if (out_.empty()) {
		int done = fd_write(client_, buf, n);
		if (done < 0 && errno != EAGAIN && errno != EINTR)
			return 0;
		if (done > 0) {
			buf += done;
			n -= done;
			took = done;
		}
	}
	if (n > (s32)(BUFFER - out_.size()))
		n = (s32)(BUFFER - out_.size());
	if (n > 0)
		out_.append(buf, n);
	return took + (n > 0 ? n : 0);
}

/*
 *    a DTE read by a thread of its own
 */

/* the thread stopped, the pair and the event closed */
ThreadDte::~ThreadDte()
{
	stop();
	for (int fd : pair_)
		if (fd >= 0)
			fd_close(fd);
	if (quit_ev_)
		CloseHandle((HANDLE)quit_ev_);
}

/* see windows_dte.h */
bool ThreadDte::start()
{
	quit_ev_ = CreateEventA(nullptr, TRUE, FALSE, nullptr);
	if (!quit_ev_ || stream_pair(pair_) < 0) {
		ERR("%s: no socket pair\n", name_.c_str());
		return false;
	}
	set_nonblocking(pair_[0]);
	thread_ = std::thread([this] { reader(); });
	return true;
}

/* see windows_dte.h */
void ThreadDte::stop()
{
	if (!thread_.joinable())
		return;
	quit_ = true;
	SetEvent((HANDLE)quit_ev_);
	wake();
	thread_.join();
}

/* see windows_dte.h: p with ESC doubled */
bool ThreadDte::put(const unsigned char *p, s32 n)
{
	char out[2 * 512];
	s16 k = 0;

	for (s32 i = 0; i < n; i++) {
		out[k++] = (char)p[i];
		if (p[i] == ESC)
			out[k++] = (char)ESC;
		if (k >= (s16)sizeof(out) - 1 || i == n - 1) {
			if (!send_all(pair_[1], out, k))
				return false;
			k = 0;
		}
	}
	return true;
}

/* see windows_dte.h: ESC and DSR_ON or DSR_OFF */
bool ThreadDte::put_state(bool up)
{
	const char out[2] = { (char)ESC, (char)(up ? DSR_ON : DSR_OFF) };
	return send_all(pair_[1], out, 2);
}

/* see windows_dte.h */
bool ThreadDte::nap(u16 ms)
{
	return WaitForSingleObject((HANDLE)quit_ev_, ms) == WAIT_TIMEOUT &&
		!quit_;
}

/* the carrier to the DTE's control lines as it changes; the modem's
   room */
bool ThreadDte::want_read(const dcore::Modem &m)
{
	bool on = m.link_state() == dcore::LinkState::Online;
	if (on != carrier_) {
		carrier_ = on;
		carrier(on);
	}
	return m.dte_space() > 0;
}

/* the DTE's characters into the modem; its going hangs it up */
s16 ThreadDte::serve(dcore::Modem &m)
{
	unsigned char raw[4096];
	char buf[sizeof(raw)];
	s32 room = m.dte_space();
	int n;
	s16 k = 0;
	bool gone = false;

	if (room <= 0)
		return 0;
	if (room > (s32)sizeof(raw))
		room = sizeof(raw);
	n = fd_read(pair_[0], raw, room);
	if (n < 0)
		return errno == EAGAIN || errno == EINTR ? 0 : -1;
	if (n == 0) {
		ERR("%s: the reader has stopped\n", name_.c_str());
		return 1;
	}
	for (s16 i = 0; i < n; i++) {
		unsigned char c = raw[i];
		if (!esc_) {
			if (c == ESC)
				esc_ = true;
			else
				buf[k++] = (char)c;
			continue;
		}
		esc_ = false;
		if (c == ESC) {
			buf[k++] = (char)c;
		} else if (c == DSR_OFF) {
			DBG("%s: the DTE has gone\n", name_.c_str());
			gone = true;
		} else if (c == DSR_ON) {
			DBG("%s: the DTE is there\n", name_.c_str());
		}
	}
	if (k > 0)
		m.dte_input(buf, k);
	if (gone && m.link_state() != dcore::LinkState::Idle)
		m.hangup();
	return 0;
}

/*
 *    COM port
 */

/* the thread stopped, DTR and RTS dropped, the port
   closed */
ComDte::~ComDte()
{
	stop();
	if (port_) {
		EscapeCommFunction((HANDLE)port_, CLRDTR);
		EscapeCommFunction((HANDLE)port_, CLRRTS);
		CloseHandle((HANDLE)port_);
	}
}

/* see windows_dte.h */
bool ComDte::open(const char *port)
{
	std::string dev = port;
	unsigned long baud = CBR_115200;
	std::string::size_type comma = dev.find(',');

	/* --com COM3,9600: a real null-modem cable, as fast as the DTE
	   at the other end of it */
	if (comma != std::string::npos) {
		unsigned long b = strtoul(dev.c_str() + comma + 1, nullptr, 10);
		if (b >= 110 && b <= 4000000)
			baud = b;
		dev.resize(comma);
	}
	std::string path = dev;
	DCB dcb = {};
	COMMTIMEOUTS to = {};
	HANDLE h;

	if (path.compare(0, 4, "\\\\.\\") != 0)
		path = "\\\\.\\" + path;
	name_ = dev;
	h = CreateFileA(path.c_str(), GENERIC_READ | GENERIC_WRITE, 0,
			nullptr, OPEN_EXISTING, FILE_FLAG_OVERLAPPED, nullptr);
	if (h == INVALID_HANDLE_VALUE) {
		ERR("--com %s: can't open it (error %lu)\n", port,
		    (unsigned long)GetLastError());
		return false;
	}
	port_ = h;
	dcb.DCBlength = sizeof(dcb);
	if (!GetCommState(h, &dcb)) {
		ERR("--com %s: not a COM port (error %lu)\n", port,
		    (unsigned long)GetLastError());
		return false;
	}
	dcb.BaudRate = baud;
	dcb.ByteSize = 8;
	dcb.Parity = NOPARITY;
	dcb.StopBits = ONESTOPBIT;
	dcb.fBinary = TRUE;
	dcb.fParity = FALSE;
	dcb.fOutxCtsFlow = FALSE;
	dcb.fOutxDsrFlow = FALSE;
	dcb.fDtrControl = DTR_CONTROL_ENABLE;
	dcb.fDsrSensitivity = FALSE;
	dcb.fOutX = FALSE;
	dcb.fInX = FALSE;
	dcb.fNull = FALSE;
	/* RTS on all the time: the DTE at the other end of a real
	   null-modem cable reads it as its CTS, and Windows' modem driver
	   won't write a byte before CTS is high (error 692 without it);
	   DMODEM_RTS=carrier makes it follow the carrier again, for
	   com0com pairs that give it to the other end as DCD */
	if (const char *rts = getenv("DMODEM_RTS"))
		rts_always_ = strcmp(rts, "carrier") != 0;
	dcb.fRtsControl = rts_always_ ? RTS_CONTROL_ENABLE :
		RTS_CONTROL_DISABLE;
	dcb.fAbortOnError = FALSE;
	if (!SetCommState(h, &dcb)) {
		ERR("--com %s: can't set it up (error %lu)\n", port,
		    (unsigned long)GetLastError());
		return false;
	}
	/* a read returns at once with the characters there are */
	to.ReadIntervalTimeout = MAXDWORD;
	to.ReadTotalTimeoutMultiplier = 0;
	to.ReadTotalTimeoutConstant = 0;
	to.WriteTotalTimeoutConstant = WRITE_WAIT_MS;
	SetCommTimeouts(h, &to);
	PurgeComm(h, PURGE_RXCLEAR | PURGE_TXCLEAR);
	return start();
}

/* the reader thread: the port's characters and its DSR's changes, until
   the port closes */
void ComDte::reader()
{
	OVERLAPPED ov = {};
	unsigned char buf[512];
	s16 dsr = -1;

	ov.hEvent = CreateEventA(nullptr, TRUE, FALSE, nullptr);
	while (!quit_) {
		DWORD got = 0, st = 0;

		ResetEvent(ov.hEvent);
		if (!ReadFile((HANDLE)port_, buf, sizeof(buf), &got, &ov)) {
			if (GetLastError() != ERROR_IO_PENDING ||
			    !GetOverlappedResult((HANDLE)port_, &ov, &got,
						 TRUE)) {
				if (quit_)
					break;
				DWORD errs;
				ClearCommError((HANDLE)port_, &errs, nullptr);
				got = 0;
			}
		}
		if (got > 0 && !put(buf, (s32)got))
			break;
		if (GetCommModemStatus((HANDLE)port_, &st)) {
			s16 now = (st & MS_DSR_ON) ? 1 : 0;
			if (now != dsr) {
				if (!put_state(now))
					break;
				dsr = now;
			}
		}
		if (got == 0 && !nap(READ_POLL_MS))
			break;
	}
	CloseHandle(ov.hEvent);
}

/* our RTS on while a call is up (com0com gives it to the other end as
   DCD when set up to) */
void ComDte::carrier(bool on)
{
	/* with RTS on all the time it stays on after a call too: the DTE
	   at the other end checks CTS before its next command */
	if (rts_always_)
		on = true;
	EscapeCommFunction((HANDLE)port_, on ? SETRTS : CLRRTS);
}

/* to the port: what it took within WRITE_WAIT_MS */
s32 ComDte::write(const char *buf, s32 n)
{
	OVERLAPPED ov = {};
	DWORD done = 0;

	if (n <= 0 || !port_)
		return 0;
	ov.hEvent = CreateEventA(nullptr, TRUE, FALSE, nullptr);
	if (!WriteFile((HANDLE)port_, buf, (DWORD)n, &done, &ov)) {
		if (GetLastError() == ERROR_IO_PENDING)
			GetOverlappedResult((HANDLE)port_, &ov, &done, TRUE);
		else
			done = 0;
	}
	CloseHandle(ov.hEvent);
	return (s32)done;
}

/*
 *    named pipe
 */

/* the thread stopped, the pipe closed */
PipeDte::~PipeDte()
{
	stop();
	if (pipe_)
		CloseHandle((HANDLE)pipe_);
	if (pipe_dacl_)
		LocalFree(pipe_dacl_);
}

/* see windows_dte.h */
bool PipeDte::open(const char *name, bool connect)
{
	std::string path = name;

	if (path.compare(0, 2, "\\\\") != 0)
		path = "\\\\.\\pipe\\" + path;
	name_ = path;
	connect_ = connect;
	if (!connect) {
		/* one instance, ours alone (FIRST_PIPE_INSTANCE: no other
		   program has the name), for this machine's clients */
		/* the seriver is a hypervisor (VMware / VirtualBox / Hyper-V) which
		   connects to this pipe as SYSTEM, so the default owner-only DACL
		   gives it "access denied"; open it up to this machine's local
		   clients instead (remote clients are refused by the pipe mode) */
		SECURITY_ATTRIBUTES sa;
		SECURITY_DESCRIPTOR sd;
		EXPLICIT_ACCESS_A ea;
		ACL *sa_dacl = NULL;
		PSID sid = NULL;
		SID_IDENTIFIER_AUTHORITY nt = SECURITY_NT_AUTHORITY;
		ZeroMemory(&ea, sizeof(ea));
		if (!AllocateAndInitializeSid(&nt, 2, SECURITY_BUILTIN_DOMAIN_RID,
					      DOMAIN_ALIAS_RID_USERS, 0, 0, 0, 0, 0, 0, &sid)) {
			ERR("--pipe %s: can't make the pipe sid\n", path.c_str());
			return false;
		}
		ea.grfAccessPermissions = GENERIC_READ | GENERIC_WRITE;
		ea.grfAccessMode = SET_ACCESS;
		ea.grfInheritance = NO_INHERITANCE;
		ea.Trustee.TrusteeForm = TRUSTEE_IS_SID;
		ea.Trustee.TrusteeType = TRUSTEE_IS_WELL_KNOWN_GROUP;
		ea.Trustee.ptstrName = (LPSTR)sid;
		if (SetEntriesInAclA(1, &ea, NULL, &sa_dacl) != ERROR_SUCCESS) {
			ERR("--pipe %s: can't make the pipe ACL\n", path.c_str());
			FreeSid(sid);
			return false;
		}
		sa.nLength = sizeof(sa);
		sa.bInheritHandle = FALSE;
		sa.lpSecurityDescriptor = &sd;
		if (!InitializeSecurityDescriptor(&sd, SECURITY_DESCRIPTOR_REVISION) ||
		    !SetSecurityDescriptorDacl(&sd, TRUE, sa_dacl, FALSE)) {
			ERR("--pipe %s: can't make the security descriptor\n",
			    path.c_str());
			LocalFree(sa_dacl);
			FreeSid(sid);
			return false;
		}
		HANDLE h = CreateNamedPipeA(path.c_str(),
			PIPE_ACCESS_DUPLEX | FILE_FLAG_OVERLAPPED |
			FILE_FLAG_FIRST_PIPE_INSTANCE,
			PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT |
			PIPE_REJECT_REMOTE_CLIENTS,
			1, PIPE_BUFFER, PIPE_BUFFER, 0, &sa);
		/* the pipe keeps a reference to the ACL until it is closed */
		pipe_dacl_ = sa_dacl;
		FreeSid(sid);
		if (h == INVALID_HANDLE_VALUE) {
			ERR("--pipe %s: can't make it (error %lu)\n",
			    path.c_str(), (unsigned long)GetLastError());
			return false;
		}
		pipe_ = h;
	}
	return start();
}

/* (the waits end on quit_ev_; this ends a pending call at once) */
void PipeDte::wake()
{
	std::lock_guard<std::mutex> lk(mu_);
	if (pipe_)
		cancel_io_ex((HANDLE)pipe_, nullptr);
}

/* see windows_dte.h */
bool PipeDte::finish(void *h, void *ovp, unsigned long *got)
{
	OVERLAPPED *ov = (OVERLAPPED *)ovp;
	HANDLE w[2] = { ov->hEvent, (HANDLE)quit_ev_ };
	DWORD n = 0;
	BOOL ok;

	if (WaitForMultipleObjects(2, w, FALSE, INFINITE) != WAIT_OBJECT_0)
		cancel_io_ex((HANDLE)h, ov);
	ok = GetOverlappedResult((HANDLE)h, ov, &n, TRUE);
	if (got)
		*got = n;
	/* (a message-mode pipe's longer message: the rest comes next) */
	return (ok || GetLastError() == ERROR_MORE_DATA) && !quit_;
}

/* the reader thread: a client at a time (made: connected to our pipe;
   connecting: the pipe opened when it is there), its characters until
   it goes */
void PipeDte::reader()
{
	OVERLAPPED ov = {};
	bool waiting = false;

	ov.hEvent = CreateEventA(nullptr, TRUE, FALSE, nullptr);
	while (!quit_) {
		HANDLE h;

		if (connect_) {
			h = CreateFileA(name_.c_str(),
					GENERIC_READ | GENERIC_WRITE, 0,
					nullptr, OPEN_EXISTING,
					FILE_FLAG_OVERLAPPED, nullptr);
			if (h == INVALID_HANDLE_VALUE) {
				if (!waiting)
					DBG("%s: waiting for the pipe\n",
					    name_.c_str());
				waiting = true;
				if (!nap(CONNECT_RETRY_MS))
					break;
				continue;
			}
			waiting = false;
			std::lock_guard<std::mutex> lk(mu_);
			pipe_ = h;
		} else {
			h = (HANDLE)pipe_;
			ResetEvent(ov.hEvent);
			if (!ConnectNamedPipe(h, &ov)) {
				DWORD e = GetLastError();
				if (e == ERROR_IO_PENDING) {
					if (!finish(h, &ov, nullptr))
						break;
				} else if (e != ERROR_PIPE_CONNECTED) {
					ERR("%s: no client (error %lu)\n",
					    name_.c_str(), (unsigned long)e);
					if (!nap(CONNECT_RETRY_MS))
						break;
					continue;
				}
			}
		}
		{
			std::lock_guard<std::mutex> lk(mu_);
			up_ = true;
		}
		if (!put_state(true))
			break;
		serve_client(h);
		{
			std::lock_guard<std::mutex> lk(mu_);
			up_ = false;
			if (connect_) {
				CloseHandle(h);
				pipe_ = nullptr;
			} else {
				DisconnectNamedPipe(h);
			}
		}
		if (quit_ || !put_state(false))
			break;
	}
	CloseHandle(ov.hEvent);
}

/* see windows_dte.h */
void PipeDte::serve_client(void *h)
{
	OVERLAPPED ov = {};
	unsigned char buf[512];

	ov.hEvent = CreateEventA(nullptr, TRUE, FALSE, nullptr);
	while (!quit_) {
		DWORD got = 0;

		ResetEvent(ov.hEvent);
		if (!ReadFile((HANDLE)h, buf, sizeof(buf), &got, &ov)) {
			DWORD e = GetLastError();
			if (e == ERROR_IO_PENDING) {
				unsigned long n = 0;
				if (!finish(h, &ov, &n))
					break;
				got = n;
			} else if (e != ERROR_MORE_DATA) {
				break;          /* (broken: the client went) */
			}
		}
		/* (a zero-length read: a zero-length message, not an end) */
		if (got > 0 && !put(buf, (s32)got))
			break;
	}
	CloseHandle(ov.hEvent);
}

/* to the client: what it took within WRITE_WAIT_MS; without one the
   modem's characters go nowhere */
s32 PipeDte::write(const char *buf, s32 n)
{
	std::lock_guard<std::mutex> lk(mu_);
	OVERLAPPED ov = {};
	DWORD done = 0;

	if (n <= 0)
		return 0;
	if (!pipe_ || !up_)
		return n;
	ov.hEvent = CreateEventA(nullptr, TRUE, FALSE, nullptr);
	if (!WriteFile((HANDLE)pipe_, buf, (DWORD)n, &done, &ov)) {
		if (GetLastError() == ERROR_IO_PENDING) {
			if (WaitForSingleObject(ov.hEvent, WRITE_WAIT_MS) !=
			    WAIT_OBJECT_0)
				cancel_io_ex((HANDLE)pipe_, &ov);
			if (!GetOverlappedResult((HANDLE)pipe_, &ov, &done,
						 TRUE) &&
			    GetLastError() != ERROR_OPERATION_ABORTED)
				done = (DWORD)n;        /* (gone: dropped) */
		} else {
			done = (DWORD)n;                /* (gone: dropped) */
		}
	}
	CloseHandle(ov.hEvent);
	return (s32)done;
}

/*
 *    D-Modem's virtual modem driver
 */

/* the thread stopped, the pipe closed */
DriverDte::~DriverDte()
{
	stop();
	if (pipe_)
		CloseHandle((HANDLE)pipe_);
	if (kick_ev_)
		CloseHandle((HANDLE)kick_ev_);
}

/* see windows_dte.h */
bool DriverDte::open(const char *port)
{
	if (!port || !*port) {
		ERR("--driver: a COM port's name, or auto\n");
		return false;
	}
	port_ = _stricmp(port, "auto") ? port : "";
	name_ = port_.empty() ? std::string("auto") : port_;
	kick_ev_ = CreateEventA(nullptr, FALSE, FALSE, nullptr);
	return kick_ev_ && start();
}

/* see windows_dte.h: \\.\pipe\'s names listed (a driver's are
   dmodem-vm-<port>), else (Windows that lists none) COM1 to COM32's
   tried */
std::string DriverDte::find_pipe() const
{
	const std::string dir = "\\\\.\\pipe\\", prefix = "dmodem-vm-";
	if (!port_.empty())
		return dir + prefix + port_;
	WIN32_FIND_DATAA fd;
	HANDLE f = FindFirstFileA((dir + "*").c_str(), &fd);
	if (f != INVALID_HANDLE_VALUE) {
		std::string found;
		do {
			if (!_strnicmp(fd.cFileName, prefix.c_str(),
				       prefix.size())) {
				found = dir + fd.cFileName;
				break;
			}
		} while (FindNextFileA(f, &fd));
		FindClose(f);
		if (!found.empty())
			return found;
	}
	for (s16 i = 1; i <= 32; i++) {
		std::string name = dir + prefix + "COM" + std::to_string(i);
		/* (there, free or not: ERROR_SEM_TIMEOUT when taken) */
		if (WaitNamedPipeA(name.c_str(), 1) ||
		    GetLastError() == ERROR_SEM_TIMEOUT)
			return name;
	}
	return "";
}

/* (the waits end on quit_ev_; this ends a pending call at once) */
void DriverDte::wake()
{
	std::lock_guard<std::mutex> lk(mu_);
	if (pipe_)
		cancel_io_ex((HANDLE)pipe_, nullptr);
}

/* see windows_dte.h */
void DriverDte::queue_locked(const std::string &frames)
{
	out_ += frames;
	SetEvent((HANDLE)kick_ev_);
}

/* the reader thread: the driver's pipe opened when it is there, our
   HELLO and lines (DSR, CTS, DCD with the carrier) to it, its frames
   until it goes */
void DriverDte::reader()
{
	bool waiting = false;

	while (!quit_) {
		std::string name = find_pipe();
		HANDLE h = INVALID_HANDLE_VALUE;
		if (!name.empty())
			h = CreateFileA(name.c_str(),
					GENERIC_READ | GENERIC_WRITE, 0,
					nullptr, OPEN_EXISTING,
					FILE_FLAG_OVERLAPPED, nullptr);
		if (h == INVALID_HANDLE_VALUE) {
			if (!waiting)
				DBG("%s: waiting for the driver\n",
				    name_.c_str());
			waiting = true;
			if (!nap(CONNECT_RETRY_MS))
				break;
			continue;
		}
		waiting = false;
		{
			std::lock_guard<std::mutex> lk(mu_);
			std::string out;
			pipe_ = h;
			out_.clear();
			vmodem::wire_hello(out, "");
			vmodem::wire_lines(out, vmodem::LINE_DSR |
					   vmodem::LINE_CTS |
					   (dcd_ ? vmodem::LINE_DCD : 0));
			queue_locked(out);
		}
		DBG("%s: on the driver (%s)\n", name_.c_str(), name.c_str());
		serve_driver(h);
		{
			std::lock_guard<std::mutex> lk(mu_);
			CloseHandle(h);
			pipe_ = nullptr;
			out_.clear();
		}
		DBG("%s: the driver has gone\n", name_.c_str());
		if (dte_up_) {
			dte_up_ = false;
			if (!put_state(false))
				break;
		}
		/* (a driver that refused us: not again at once) */
		if (!nap(CONNECT_RETRY_MS))
			break;
	}
}

/* see windows_dte.h: DATA to the modem, STATE's DTR (with the port
   open) as the DTE come or gone; our frames written as the pipe takes
   them, a write at a time (never cut short: the frames would be lost
   with it) */
void DriverDte::serve_driver(void *h)
{
	OVERLAPPED rov = {}, wov = {};
	unsigned char buf[vmodem::WIRE_MAX_DATA + vmodem::WIRE_HEAD];
	vmodem::WireReader rd;
	std::string wbuf;
	bool reading = false, writing = false, ok = true;

	rov.hEvent = CreateEventA(nullptr, TRUE, FALSE, nullptr);
	wov.hEvent = CreateEventA(nullptr, TRUE, FALSE, nullptr);
	while (ok && !quit_) {
		DWORD got = 0;
		if (!reading) {
			ResetEvent(rov.hEvent);
			/* (done at once or not, the event says so) */
			if (!ReadFile((HANDLE)h, buf, sizeof(buf), &got,
				      &rov) && GetLastError() != ERROR_IO_PENDING)
				break;
			reading = true;
		}
		if (!writing) {
			{
				std::lock_guard<std::mutex> lk(mu_);
				wbuf.swap(out_);
				out_.clear();
			}
			if (!wbuf.empty()) {
				ResetEvent(wov.hEvent);
				if (!WriteFile((HANDLE)h, wbuf.data(),
					       (DWORD)wbuf.size(), nullptr,
					       &wov) &&
				    GetLastError() != ERROR_IO_PENDING)
					break;
				writing = true;
			}
		}
		HANDLE w[4] = { (HANDLE)quit_ev_, rov.hEvent, (HANDLE)kick_ev_,
				wov.hEvent };
		WaitForMultipleObjects(writing ? 4 : 3, w, FALSE, INFINITE);
		if (quit_)
			break;
		if (WaitForSingleObject(rov.hEvent, 0) == WAIT_OBJECT_0) {
			reading = false;
			if (!GetOverlappedResult((HANDLE)h, &rov, &got, FALSE))
				break;
			rd.feed(buf, got);
			vmodem::WireReader::Frame f;
			while (ok && rd.next(f)) {
				u16 ver;
				std::string port;
				u8 st;
				u32 baud;
				switch (f.type) {
				case vmodem::FRAME_HELLO:
					if (vmodem::WireReader::hello(f, &ver,
								      &port) &&
					    ver == vmodem::WIRE_VERSION) {
						DBG("%s: the driver's port is "
						    "%s\n", name_.c_str(),
						    port.c_str());
					} else {
						ERR("%s: the driver's version "
						    "is not ours\n",
						    name_.c_str());
						ok = false;
					}
					break;
				case vmodem::FRAME_DATA:
					ok = put(f.p, (s32)f.n);
					break;
				case vmodem::FRAME_STATE:
					if (vmodem::WireReader::state(f, &st,
								      &baud)) {
						bool up = (st &
							   vmodem::STATE_OPEN) &&
							(st & vmodem::STATE_DTR);
						if (up != dte_up_) {
							dte_up_ = up;
							ok = put_state(up);
						}
					}
					break;
				default:
					break;
				}
			}
			if (rd.bad())
				ok = false;
		}
		if (writing && WaitForSingleObject(wov.hEvent, 0) ==
		    WAIT_OBJECT_0) {
			DWORD done = 0;
			writing = false;
			if (!GetOverlappedResult((HANDLE)h, &wov, &done, FALSE))
				break;
			wbuf.erase(0, done);
			/* (what it didn't take goes again first) */
			if (!wbuf.empty()) {
				std::lock_guard<std::mutex> lk(mu_);
				out_.insert(0, wbuf);
				wbuf.clear();
				SetEvent((HANDLE)kick_ev_);
			}
		}
	}
	if (reading || writing) {
		DWORD n;
		cancel_io_ex((HANDLE)h, nullptr);
		if (reading)
			GetOverlappedResult((HANDLE)h, &rov, &n, TRUE);
		if (writing)
			GetOverlappedResult((HANDLE)h, &wov, &n, TRUE);
	}
	CloseHandle(rov.hEvent);
	CloseHandle(wov.hEvent);
}

/* to the driver's port, as DATA frames queued for the thread: what
   there is room for (OUT_MAX), the rest the modem's to give again;
   without the driver the modem's characters go nowhere */
s32 DriverDte::write(const char *buf, s32 n)
{
	std::lock_guard<std::mutex> lk(mu_);
	std::string out;

	if (n <= 0)
		return 0;
	if (!pipe_)
		return n;
	if (out_.size() >= OUT_MAX)
		return 0;
	size_t room = OUT_MAX - out_.size();
	if ((size_t)n > room)
		n = (s32)room;
	vmodem::wire_data(out, buf, (size_t)n);
	queue_locked(out);
	return n;
}

/* the carrier as the port's DCD */
void DriverDte::carrier(bool on)
{
	std::lock_guard<std::mutex> lk(mu_);
	dcd_ = on;
	if (pipe_) {
		std::string out;
		vmodem::wire_lines(out, vmodem::LINE_DSR | vmodem::LINE_CTS |
				   (on ? vmodem::LINE_DCD : 0));
		queue_locked(out);
	}
}

} // namespace dmd
