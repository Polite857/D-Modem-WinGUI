/*
 * D-Modem-WinGUI v2.2.2 — D-Modem-Setup-NoNode-x64.exe
 *
 * A small native x64 launcher for users who already have Node.js.  It embeds
 * the JavaScript bundle (out/main.cjs) and every runtime asset (dmodemd.exe,
 * koffi.node, the com2com payload, tutorial bitmaps) as RCDATA resources,
 * unpacks them to %LOCALAPPDATA%\D-Modem\hosted\<build-id>\ and runs
 *
 *     <node.exe> <cache>\out\main.cjs <the original arguments>
 *
 * with DMODEM_APP_EXE pointing at this executable (installed copies are
 * D-Modem.exe).  main.cjs then uses its normal non-SEA file paths; process
 * self-spawns (worker, com2com helper, update check, port probe) go through
 * DMODEM_APP_EXE and re-enter this launcher.
 *
 * Node.js is NOT bundled: it is found from DMODEM_NODE_EXE, PATH, or the
 * usual install folders; its version must be >= 20.12 (node:sea is imported
 * by the bundle; the first release with it was 20.12 / 21.7).
 */
#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#include <windows.h>
#include <cstdio>
#include <string>
#include <vector>

#include "nonode-assets.h"

namespace {

std::wstring quoteArg(const std::wstring &s)
{
	std::wstring out = L"\"";
	size_t slashes = 0;
	for (wchar_t c : s) {
		if (c == L'"') {
			/* CommandLineToArgvW: double the preceding backslashes, then escape the quote. */
			out.append(slashes * 2, L'\\');
			slashes = 0;
			out += L'\\';
		} else if (c == L'\\') {
			slashes++;
			continue;
		} else {
			out.append(slashes, L'\\');
			slashes = 0;
		}
		out += c;
	}
	out.append(slashes * 2, L'\\');
	out += L'"';
	return out;
}

bool fileExists(const std::wstring &p)
{
	DWORD a = GetFileAttributesW(p.c_str());
	return a != INVALID_FILE_ATTRIBUTES && !(a & FILE_ATTRIBUTE_DIRECTORY);
}

bool ensureDir(const std::wstring &dir)
{
	if (dir.empty()) return false;
	DWORD a = GetFileAttributesW(dir.c_str());
	if (a != INVALID_FILE_ATTRIBUTES) return (a & FILE_ATTRIBUTE_DIRECTORY) != 0;
	size_t pos = dir.find_last_of(L"\\/");
	if (pos != std::wstring::npos && pos > 2) ensureDir(dir.substr(0, pos));
	return CreateDirectoryW(dir.c_str(), nullptr) != 0 ||
	       GetLastError() == ERROR_ALREADY_EXISTS;
}

std::wstring parentDir(const std::wstring &p)
{
	size_t pos = p.find_last_of(L"\\/");
	if (pos == std::wstring::npos) return L"";
	if (pos == 2 && p[1] == L':') return p.substr(0, 3);
	return p.substr(0, pos);
}

bool writeAll(HANDLE h, const void *data, DWORD size)
{
	const unsigned char *p = (const unsigned char *)data;
	while (size > 0) {
		DWORD wrote = 0;
		if (!WriteFile(h, p, size, &wrote, nullptr) || wrote == 0) return false;
		p += wrote;
		size -= wrote;
	}
	return true;
}

std::wstring localAppDataDir()
{
	wchar_t buf[32768];
	DWORD n = GetEnvironmentVariableW(L"LOCALAPPDATA", buf, 32768);
	if (n > 0 && n < 32768) return buf;
	n = GetEnvironmentVariableW(L"USERPROFILE", buf, 32768);
	if (n > 0 && n < 32768) return std::wstring(buf) + L"\\AppData\\Local";
	return L".";
}

bool cacheIsComplete(const std::wstring &cache)
{
	return fileExists(cache + L"\\.complete");
}

/* Verify the cached assets against the embedded resource sizes. */
bool cacheAssetsValid(const std::wstring &cache)
{
	for (int i = 0; i < kAssetCount; i++) {
		HRSRC hr = FindResourceW(nullptr, MAKEINTRESOURCEW(kAssets[i].id), RT_RCDATA);
		if (!hr) return false;
		DWORD size = SizeofResource(nullptr, hr);
		std::wstring dest = cache + L"\\" + kAssets[i].path;
		WIN32_FILE_ATTRIBUTE_DATA fad;
		if (!GetFileAttributesExW(dest.c_str(), GetFileExInfoStandard, &fad) ||
		    fad.nFileSizeHigh != 0 || fad.nFileSizeLow != size)
			return false;
	}
	return true;
}

/* Write every embedded resource to cache (skipping files that already have
   the right size); the marker file is written last. */
bool unpackAssets(const std::wstring &cache)
{
	if (cacheIsComplete(cache) && cacheAssetsValid(cache)) return true;
	for (int i = 0; i < kAssetCount; i++) {
		const wchar_t *rel = kAssets[i].path;
		HRSRC hr = FindResourceW(nullptr, MAKEINTRESOURCEW(kAssets[i].id), RT_RCDATA);
		if (!hr) return false;
		DWORD size = SizeofResource(nullptr, hr);
		HGLOBAL hg = LoadResource(nullptr, hr);
		if (!hg) return false;
		const void *data = LockResource(hg);
		if (!data) return false;

		std::wstring dest = cache + L"\\" + rel;
		WIN32_FILE_ATTRIBUTE_DATA fad;
		bool uptodate = GetFileAttributesExW(dest.c_str(), GetFileExInfoStandard, &fad) &&
			fad.nFileSizeHigh == 0 && fad.nFileSizeLow == size;
		if (!uptodate) {
			std::wstring par = parentDir(dest);
			if (!ensureDir(par)) return false;
			std::wstring tmp = dest + L".tmp" + std::to_wstring(GetCurrentProcessId());
			HANDLE h = CreateFileW(tmp.c_str(), GENERIC_WRITE, 0, nullptr,
				CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
			if (h == INVALID_HANDLE_VALUE) return false;
			bool ok = writeAll(h, data, size);
			CloseHandle(h);
			if (!ok) { DeleteFileW(tmp.c_str()); return false; }
			if (!MoveFileExW(tmp.c_str(), dest.c_str(), MOVEFILE_REPLACE_EXISTING)) {
				DeleteFileW(tmp.c_str());
				if (!fileExists(dest)) return false;
			}
		}
	}
	HANDLE mh = CreateFileW((cache + L"\\.complete").c_str(), GENERIC_WRITE, 0,
		nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
	if (mh == INVALID_HANDLE_VALUE) return false;
	CloseHandle(mh);
	return true;
}

std::wstring trim(const std::wstring &s)
{
	size_t a = 0, b = s.size();
	while (a < b && (s[a] == L' ' || s[a] == L'\t' || s[a] == L'"')) a++;
	while (b > a && (s[b - 1] == L' ' || s[b - 1] == L'\t' || s[b - 1] == L'"')) b--;
	return s.substr(a, b - a);
}

/* Return every node.exe found on PATH (not just the first one): a stale entry
   earlier on PATH must not hide a supported Node.js installed later on PATH. */
std::vector<std::wstring> findNodeInPath()
{
	std::vector<std::wstring> found;
	wchar_t buf[32768];
	DWORD n = GetEnvironmentVariableW(L"PATH", buf, 32768);
	if (n == 0 || n >= 32768) return found;
	std::wstring path = buf;
	size_t start = 0;
	while (start <= path.size()) {
		size_t semi = path.find(L';', start);
		std::wstring dir = trim(path.substr(start, semi == std::wstring::npos ? std::wstring::npos : semi - start));
		if (!dir.empty()) {
			std::wstring candidate = dir + L"\\node.exe";
			if (fileExists(candidate)) found.push_back(candidate);
		}
		if (semi == std::wstring::npos) break;
		start = semi + 1;
	}
	return found;
}

struct NodeChoice
{
	std::wstring path;
	std::string version;
	bool supported;
};

std::string nodeVersion(const std::wstring &nodePath);
bool nodeVersionSupported(const std::string &v);

NodeChoice findNode()
{
	std::vector<std::wstring> candidates;
	wchar_t buf[32768];
	DWORD n = GetEnvironmentVariableW(L"DMODEM_NODE_EXE", buf, 32768);
	if (n > 0 && n < 32768) {
		std::wstring p = trim(buf);
		if (!p.empty()) candidates.push_back(p);
	}
	for (const std::wstring &p : findNodeInPath()) candidates.push_back(p);
	const wchar_t *envNames[] = { L"ProgramFiles", L"ProgramFiles(x86)" };
	for (const wchar_t *name : envNames) {
		n = GetEnvironmentVariableW(name, buf, 32768);
		if (n > 0 && n < 32768) {
			std::wstring c = std::wstring(buf) + L"\\nodejs\\node.exe";
			candidates.push_back(c);
		}
	}
	n = GetEnvironmentVariableW(L"LOCALAPPDATA", buf, 32768);
	if (n > 0 && n < 32768) {
		std::wstring c = std::wstring(buf) + L"\\Programs\\nodejs\\node.exe";
		candidates.push_back(c);
	}
	/* Try every candidate until one has a supported version; if none works,
	   remember the first existing node.exe for the error dialog. */
	std::wstring firstPath;
	std::string firstVer;
	for (const std::wstring &c : candidates) {
		if (!fileExists(c)) continue;
		std::string v = nodeVersion(c);
		if (firstPath.empty()) { firstPath = c; firstVer = v; }
		if (nodeVersionSupported(v)) return { c, v, true };
	}
	return { firstPath, firstVer, false };
}

/* Run "<node> --version" and return its first line (e.g. v24.14.0). */
std::string nodeVersion(const std::wstring &nodePath)
{
	wchar_t tmpDir[MAX_PATH + 1];
	DWORD n = GetTempPathW(MAX_PATH, tmpDir);
	if (n == 0) return "";
	std::wstring outFile = std::wstring(tmpDir) + L"dmodem-node-ver-"
		+ std::to_wstring(GetCurrentProcessId()) + L".txt";
	SECURITY_ATTRIBUTES sa;
	sa.nLength = sizeof(sa);
	sa.lpSecurityDescriptor = nullptr;
	sa.bInheritHandle = TRUE;
	HANDLE h = CreateFileW(outFile.c_str(), GENERIC_WRITE | GENERIC_READ,
		FILE_SHARE_READ | FILE_SHARE_WRITE, &sa, CREATE_ALWAYS,
		FILE_ATTRIBUTE_NORMAL, nullptr);
	if (h == INVALID_HANDLE_VALUE) return "";
	STARTUPINFOW si;
	ZeroMemory(&si, sizeof(si));
	si.cb = sizeof(si);
	si.dwFlags = STARTF_USESTDHANDLES | STARTF_USESHOWWINDOW;
	si.wShowWindow = SW_HIDE;
	si.hStdOutput = h;
	si.hStdError = h;
	/* Do not inherit a console/pipe stdin handle here: "node --version" needs
	   none, and an invalid or non-inheritable handle makes CreateProcess fail
	   when the GUI launcher is started via Start-Process / shell automation. */
	si.hStdInput = nullptr;
	std::wstring cmd = quoteArg(nodePath) + L" --version";
	std::vector<wchar_t> cmdLine(cmd.begin(), cmd.end());
	cmdLine.push_back(L'\0');
	PROCESS_INFORMATION pi;
	ZeroMemory(&pi, sizeof(pi));
	BOOL ok = CreateProcessW(nullptr, cmdLine.data(), nullptr, nullptr, TRUE,
		CREATE_NO_WINDOW, nullptr, nullptr, &si, &pi);
	std::string out;
	if (ok) {
		if (WaitForSingleObject(pi.hProcess, 5000) == WAIT_TIMEOUT) {
			/* Do not leave a hung node.exe holding the temp output file. */
			TerminateProcess(pi.hProcess, 1);
			WaitForSingleObject(pi.hProcess, 2000);
		}
		CloseHandle(pi.hThread);
		CloseHandle(pi.hProcess);
	}
	SetFilePointer(h, 0, nullptr, FILE_BEGIN);
	char buf[256];
	DWORD got = 0;
	if (ReadFile(h, buf, sizeof(buf) - 1, &got, nullptr)) {
		buf[got] = 0;
		out = buf;
	}
	CloseHandle(h);
	DeleteFileW(outFile.c_str());
	/* first line only */
	size_t nl = out.find_first_of("\r\n");
	if (nl != std::string::npos) out = out.substr(0, nl);
	while (!out.empty() && (out.back() == ' ' || out.back() == '\t')) out.pop_back();
	return out;
}

bool nodeVersionSupported(const std::string &v)
{
	int a = 0, b = 0, c = 0;
	if (sscanf_s(v.c_str(), "v%d.%d.%d", &a, &b, &c) < 2 &&
	    sscanf_s(v.c_str(), "%d.%d.%d", &a, &b, &c) < 2) return false;
	if (a >= 22) return true;
	if (a == 21) return b >= 7;
	if (a == 20) return b >= 12;
	return false;
}

std::wstring argTail()
{
	const wchar_t *cl = GetCommandLineW();
	const wchar_t *p = cl;
	if (*p == L'"') {
		p++;
		while (*p && *p != L'"') p++;
		if (*p == L'"') p++;
	} else {
		while (*p && *p != L' ' && *p != L'\t') p++;
	}
	while (*p == L' ' || *p == L'\t') p++;
	return p;
}

void hideOwnedConsole()
{
	HWND w = GetConsoleWindow();
	if (!w) return;
	DWORD list[8];
	DWORD count = GetConsoleProcessList(list, 8);
	/* double-clicked: this console belongs to us alone → hide the black box.
	   started from a terminal: count > 1 → leave the user's console alone. */
	if (count == 1) ShowWindow(w, SW_HIDE);
}

} // namespace

int wmain()
{
	hideOwnedConsole();

	wchar_t selfBuf[32768];
	DWORD selfLen = GetModuleFileNameW(nullptr, selfBuf, 32768);
	if (selfLen == 0 || selfLen >= 32768) {
		MessageBoxW(nullptr, L"D-Modem: cannot locate the launcher executable.", L"D-Modem-WinGUI", MB_OK | MB_ICONERROR);
		return 1;
	}
	std::wstring self(selfBuf, selfLen);

	std::wstring cache = localAppDataDir() + L"\\D-Modem\\hosted\\" + DMODEM_BUILD_ID;
	if (!unpackAssets(cache)) {
		std::wstring msg = L"D-Modem: cannot unpack the embedded runtime assets.\n\nCould not write to:\n" + cache;
		MessageBoxW(nullptr, msg.c_str(), L"D-Modem-WinGUI", MB_OK | MB_ICONERROR);
		return 1;
	}

	NodeChoice node = findNode();
	if (!node.supported && node.path.empty()) {
		MessageBoxW(nullptr,
			L"D-Modem-Setup-NoNode-x64 does not bundle Node.js.\n\n"
			L"Install Node.js 20.12 or newer (recommended: the current LTS), make sure "
			L"node.exe is on PATH, or set DMODEM_NODE_EXE to the full path of node.exe.",
			L"D-Modem-WinGUI", MB_OK | MB_ICONERROR);
		return 1;
	}
	if (!node.supported) {
		std::wstring msg = L"D-Modem needs Node.js 20.12 or newer (node:sea support).\n\nFound: " + node.path;
		if (!node.version.empty()) msg += L"\nVersion: " + std::wstring(node.version.begin(), node.version.end());
		msg += L"\n\nInstall a newer Node.js, or use D-Modem-Setup-x64.exe (bundled Node Legacy).";
		MessageBoxW(nullptr, msg.c_str(), L"D-Modem-WinGUI", MB_OK | MB_ICONERROR);
		return 1;
	}

	std::wstring mainScript = cache + L"\\out\\main.cjs";
	std::wstring cmd = quoteArg(node.path) + L" " + quoteArg(mainScript);
	std::wstring tail = argTail();
	if (!tail.empty()) cmd += L" " + tail;
	std::vector<wchar_t> cmdLine(cmd.begin(), cmd.end());
	cmdLine.push_back(L'\0');

	SetEnvironmentVariableW(L"DMODEM_APP_EXE", self.c_str());
	SetEnvironmentVariableW(L"DMODEM_HOSTED_DIR", cache.c_str());

	/* Keep the caller's working directory: relative CLI arguments (e.g. --install-cli out\plan.json)
	   must resolve against where the user ran us, not the extraction cache. */
	wchar_t cwdBuf[32768];
	DWORD cwdLen = GetCurrentDirectoryW(32768, cwdBuf);
	std::wstring workDir = cwdLen > 0 && cwdLen < 32768 ? std::wstring(cwdBuf) : std::wstring();

	STARTUPINFOW si;
	ZeroMemory(&si, sizeof(si));
	si.cb = sizeof(si);
	si.dwFlags = STARTF_USESTDHANDLES;
	si.hStdInput = GetStdHandle(STD_INPUT_HANDLE);
	si.hStdOutput = GetStdHandle(STD_OUTPUT_HANDLE);
	si.hStdError = GetStdHandle(STD_ERROR_HANDLE);
	if (si.hStdInput != nullptr) SetHandleInformation(si.hStdInput, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT);
	if (si.hStdOutput != nullptr) SetHandleInformation(si.hStdOutput, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT);
	if (si.hStdError != nullptr) SetHandleInformation(si.hStdError, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT);

	PROCESS_INFORMATION pi;
	ZeroMemory(&pi, sizeof(pi));
	BOOL ok = CreateProcessW(nullptr, cmdLine.data(), nullptr, nullptr, TRUE,
		0, nullptr, workDir.empty() ? nullptr : workDir.c_str(), &si, &pi);
	if (!ok) {
		/* retry without explicit standard handles */
		ZeroMemory(&si, sizeof(si));
		si.cb = sizeof(si);
		ok = CreateProcessW(nullptr, cmdLine.data(), nullptr, nullptr, FALSE,
			0, nullptr, workDir.empty() ? nullptr : workDir.c_str(), &si, &pi);
	}
	if (!ok) {
		DWORD e = GetLastError();
		wchar_t msg[512];
		swprintf(msg, 512,
			L"D-Modem: could not start Node.js (error %lu).\n\n%s",
			(unsigned long)e, node.path.c_str());
		MessageBoxW(nullptr, msg, L"D-Modem-WinGUI", MB_OK | MB_ICONERROR);
		return 1;
	}
	WaitForSingleObject(pi.hProcess, INFINITE);
	DWORD code = 1;
	GetExitCodeProcess(pi.hProcess, &code);
	CloseHandle(pi.hThread);
	CloseHandle(pi.hProcess);
	return (int)code;
}
