/*
 * Runs a program with limits and writes down what it used. macOS has `time -l` for this, Windows and most Linux systems
 * have nothing. measure.js compiles this file once, with the user's own compiler, which may also be one for C++ only.
 *
 *   measure <report file> <processor seconds, 0 for no limit> <stack bytes, 0 for the usual> <program> [arguments]
 *
 * The report is "<processor time in ms> <peak memory in bytes>". The end of the program becomes the end of this one:
 * the same exit code, or the same signal. Without arguments it does nothing, which shows that it can be started.
 */
#ifdef _WIN32

#ifndef UNICODE
#define UNICODE
#endif
/* Windows 7: GetProcessMemoryInfo is then part of kernel32, and no other library is needed. */
#undef _WIN32_WINNT
#define _WIN32_WINNT 0x0601
#define PSAPI_VERSION 2
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <psapi.h>
#include <stdio.h>
#include <stdlib.h>

/* How often the processor time is looked at. The end of the program is noticed at once. */
#define LOOK_EVERY_MS 50

/* The start of the next argument. The ones skipped here are paths and numbers, so a quote is never part of them. */
static wchar_t *next_argument(wchar_t *p) {
  int quoted = 0;
  while (*p && (quoted || (*p != L' ' && *p != L'\t'))) {
    if (*p == L'"') quoted = !quoted;
    p++;
  }
  while (*p == L' ' || *p == L'\t') p++;
  return p;
}

/* A copy of the argument that starts at `p`, without its quotes. */
static wchar_t *copy_argument(const wchar_t *p) {
  wchar_t *copy = (wchar_t *)malloc((wcslen(p) + 1) * sizeof(wchar_t));
  size_t length = 0;
  int quoted = 0;
  if (!copy) return NULL;
  for (; *p && (quoted || (*p != L' ' && *p != L'\t')); p++) {
    if (*p == L'"') quoted = !quoted;
    else copy[length++] = *p;
  }
  copy[length] = 0;
  return copy;
}

/* Processor time of the program and of everything it started, in units of 100 ns. */
static unsigned long long time_used(HANDLE job) {
  JOBOBJECT_BASIC_ACCOUNTING_INFORMATION info;
  if (!QueryInformationJobObject(job, JobObjectBasicAccountingInformation, &info, sizeof info, NULL)) return 0;
  return (unsigned long long)info.TotalUserTime.QuadPart + (unsigned long long)info.TotalKernelTime.QuadPart;
}

static HANDLE shared_handle(DWORD which) {
  HANDLE handle = GetStdHandle(which);
  if (handle && handle != INVALID_HANDLE_VALUE) SetHandleInformation(handle, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT);
  return handle;
}

int main(int argc, char **argv) {
  wchar_t *line = GetCommandLineW();
  wchar_t *report, *seconds, *program;
  unsigned long long limit, used;
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION rules;
  STARTUPINFOW start;
  PROCESS_INFORMATION process;
  PROCESS_MEMORY_COUNTERS memory;
  HANDLE job, file;
  DWORD code = 1, error, written;
  char text[64];
  int length, tries = 0;

  (void)argv;
  if (argc < 5) return argc == 1 ? 0 : 127;
  line = next_argument(line);
  report = copy_argument(line);
  line = next_argument(line);
  seconds = copy_argument(line);
  line = next_argument(next_argument(line)); /* the linker decides about the stack */
  program = copy_argument(line);
  if (!report || !seconds || !program) return 127;
  limit = wcstoul(seconds, NULL, 10) * 10000000ull;

  /* No window that waits for a click when the program crashes or a DLL is missing. The program inherits this. */
  SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX | SEM_NOOPENFILEERRORBOX);

  /* However this process ends, the job closes with it and takes the program and all it started along. */
  job = CreateJobObjectW(NULL, NULL);
  ZeroMemory(&rules, sizeof rules);
  rules.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
  if (!job || !SetInformationJobObject(job, JobObjectExtendedLimitInformation, &rules, sizeof rules)) {
    fprintf(stderr, "Could not limit the program (error %lu).\n", GetLastError());
    return 127;
  }

  ZeroMemory(&start, sizeof start);
  start.cb = sizeof start;
  start.dwFlags = STARTF_USESTDHANDLES;
  start.hStdInput = shared_handle(STD_INPUT_HANDLE);
  start.hStdOutput = shared_handle(STD_OUTPUT_HANDLE);
  start.hStdError = shared_handle(STD_ERROR_HANDLE);
  /* The rest of the command line goes on as it is, so nothing has to be quoted again. */
  while (!CreateProcessW(program, line, NULL, NULL, TRUE, CREATE_SUSPENDED, NULL, NULL, &start, &process)) {
    error = GetLastError();
    /* Virus scanners hold on to a new program for a moment. */
    if ((error == ERROR_ACCESS_DENIED || error == ERROR_SHARING_VIOLATION) && tries++ < 10) {
      Sleep(50);
      continue;
    }
    fprintf(stderr, "Could not start the program (error %lu).\n", error);
    return 127;
  }
  if (!AssignProcessToJobObject(job, process.hProcess)) {
    fprintf(stderr, "Could not limit the program (error %lu).\n", GetLastError());
    TerminateProcess(process.hProcess, 127);
    return 127;
  }
  ResumeThread(process.hThread);
  CloseHandle(process.hThread);

  while (WaitForSingleObject(process.hProcess, limit ? LOOK_EVERY_MS : INFINITE) == WAIT_TIMEOUT) {
    if (time_used(job) > limit) TerminateJobObject(job, ERROR_NOT_ENOUGH_QUOTA);
  }

  GetExitCodeProcess(process.hProcess, &code);
  used = time_used(job);
  ZeroMemory(&memory, sizeof memory);
  memory.cb = sizeof memory;
  GetProcessMemoryInfo(process.hProcess, &memory, sizeof memory);
  length = sprintf(text, "%lu %llu\n", (unsigned long)(used / 10000), (unsigned long long)memory.PeakWorkingSetSize);
  file = CreateFileW(report, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
  if (file != INVALID_HANDLE_VALUE) {
    WriteFile(file, text, (DWORD)length, &written, NULL);
    CloseHandle(file);
  }
  ExitProcess(code);
}

#else

#ifndef _GNU_SOURCE
#define _GNU_SOURCE /* wait4 */
#endif
#include <errno.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>
#include <sys/time.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <unistd.h>

/* As close to `soft` and `hard` as the system allows. */
static void set_limit(int what, rlim_t soft, rlim_t hard) {
  struct rlimit limit;
  if (getrlimit((__typeof__(RLIMIT_CPU))what, &limit)) return;
  if (limit.rlim_max == RLIM_INFINITY || hard < limit.rlim_max) limit.rlim_max = hard;
  limit.rlim_cur = limit.rlim_max == RLIM_INFINITY || soft < limit.rlim_max ? soft : limit.rlim_max;
  setrlimit((__typeof__(RLIMIT_CPU))what, &limit);
}

int main(int argc, char **argv) {
  unsigned long long seconds, stack, ms, bytes;
  struct rusage usage;
  int status = 0;
  pid_t child;
  FILE *file;

  if (argc < 5) return argc == 1 ? 0 : 127;
  seconds = strtoull(argv[2], NULL, 10);
  stack = strtoull(argv[3], NULL, 10);

  child = fork();
  if (child < 0) {
    fprintf(stderr, "Could not start the program: %s\n", strerror(errno));
    return 127;
  }
  if (child == 0) {
    /* First SIGXCPU, which says why. SIGKILL a second later, for programs that ignore it. */
    if (seconds) set_limit(RLIMIT_CPU, (rlim_t)seconds, (rlim_t)seconds + 1);
    if (stack) set_limit(RLIMIT_STACK, (rlim_t)stack, RLIM_INFINITY);
    /* 1 and not 0: with 0, systems that hand crashes to a program of their own still do, and that takes a while. */
    set_limit(RLIMIT_CORE, 1, 1);
    execv(argv[4], argv + 4);
    fprintf(stderr, "Could not start the program: %s\n", strerror(errno));
    _exit(127);
  }

  while (wait4(child, &status, 0, &usage) < 0) {
    if (errno != EINTR) return 127;
  }
  ms = (unsigned long long)(usage.ru_utime.tv_sec + usage.ru_stime.tv_sec) * 1000 + (unsigned long long)(usage.ru_utime.tv_usec + usage.ru_stime.tv_usec) / 1000;
  bytes = (unsigned long long)usage.ru_maxrss;
#ifndef __APPLE__
  bytes *= 1024;
#endif
  file = fopen(argv[1], "w");
  if (file) {
    fprintf(file, "%llu %llu\n", ms, bytes);
    fclose(file);
  }

  if (WIFSIGNALED(status)) {
    set_limit(RLIMIT_CORE, 1, 1);
    signal(WTERMSIG(status), SIG_DFL);
    kill(getpid(), WTERMSIG(status));
    /* Only reached for a signal that is blocked here. */
    return 128 + WTERMSIG(status);
  }
  return WEXITSTATUS(status);
}

#endif
