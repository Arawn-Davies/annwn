#pragma once
// Memory for the small things (up to 32 KB), each thread with its own to take from and give back to, so almost none of it
// waits for a lock. For the Switch, whose own malloc has one lock for every thread and takes it several times over for each
// block (heap_switch.cpp puts this in its place): two fifths of the main thread's time there was spent in it.
#include <cstddef>

namespace fastheap {
constexpr size_t kMost = 32768;
/** Room for `n` bytes (32-byte aligned from 32 bytes up, as devkitPro's malloc); null if that's over kMost, or there's no more. */
void* take(size_t n);
/** The same at a multiple of `align` (a power of two); null if it's not for here. */
void* takeAligned(size_t align, size_t n);
/** Whether `p` came from here. */
bool ours(const void* p);
/** Give back one of ours. */
void give(void* p);
/** The bytes there are at one of ours. */
size_t roomIn(const void* p);
/** Bytes had from the system for all this. */
size_t held();
/** A piece of the system's memory, never given back: whoever uses this says how. */
void* fromSystem(size_t align, size_t size);
}  // namespace fastheap
