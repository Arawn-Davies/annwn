// (its own file: windows.h names things the game's own code does)
#include "fullspeed.h"

#ifdef _WIN32
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>

void fullSpeed() {
  PROCESS_POWER_THROTTLING_STATE s = {};
  s.Version = PROCESS_POWER_THROTTLING_CURRENT_VERSION;
  s.ControlMask = PROCESS_POWER_THROTTLING_EXECUTION_SPEED;  // (ours to say, and off)
  // (looked up as it runs: an older Windows without it plays on as it did)
  using Set = BOOL(WINAPI*)(HANDLE, int, LPVOID, DWORD);
  const HMODULE kernel = GetModuleHandleW(L"kernel32.dll");
  if (const auto set = reinterpret_cast<Set>(reinterpret_cast<void*>(GetProcAddress(kernel, "SetProcessInformation"))))
    set(GetCurrentProcess(), ProcessPowerThrottling, &s, sizeof s);
}
#else
void fullSpeed() {}
#endif
