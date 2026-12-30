// fastheap (core/src/fastheap.h) in the place of the console's own malloc, for the whole program and its libraries: the
// linker sends every call of newlib's malloc family here (--wrap, ports/CMakeLists.txt). What's over fastheap::kMost, or
// was handed out by newlib, is still newlib's.
#include <reent.h>

#include <cerrno>
#include <cstddef>
#include <cstring>

#include "../core/src/fastheap.h"

extern "C" {
void* __real__malloc_r(_reent*, size_t);
void* __real__memalign_r(_reent*, size_t, size_t);
void* __real__realloc_r(_reent*, void*, size_t);
void __real__free_r(_reent*, void*);
size_t __real__malloc_usable_size_r(_reent*, void*);
}

namespace {
// newlib's own memalign and realloc call its malloc and look at the block's header: while they're at it, they get newlib's
thread_local bool newlibs;
struct Newlibs {
  const bool was = newlibs;
  Newlibs() { newlibs = true; }
  ~Newlibs() { newlibs = was; }
};
}  // namespace

void* fastheap::fromSystem(size_t align, size_t size) {
  Newlibs its;
  return __real__memalign_r(__getreent(), align, size);
}

extern "C" {
void* __wrap__malloc_r(_reent* r, size_t n) {
  if (!newlibs)
    if (void* p = fastheap::take(n)) return p;
  return __real__malloc_r(r, n);
}
void* __wrap__memalign_r(_reent* r, size_t align, size_t n) {
  if (!newlibs)
    if (void* p = fastheap::takeAligned(align, n)) return p;
  Newlibs its;
  return __real__memalign_r(r, align, n);
}
void __wrap__free_r(_reent* r, void* p) {
  if (!p) return;
  if (fastheap::ours(p)) return fastheap::give(p);
  __real__free_r(r, p);
}
void* __wrap__calloc_r(_reent* r, size_t n, size_t each) {
  size_t all;
  if (__builtin_mul_overflow(n, each, &all)) {
    r->_errno = ENOMEM;
    return nullptr;
  }
  void* p = __wrap__memalign_r(r, 32, all);
  if (p) std::memset(p, 0, all);
  return p;
}
void* __wrap__realloc_r(_reent* r, void* p, size_t n) {
  if (!p) return __wrap__memalign_r(r, 32, n);
  if (!fastheap::ours(p)) {
    Newlibs its;
    return __real__realloc_r(r, p, n);
  }
  const size_t room = fastheap::roomIn(p);
  if (n <= room && n * 2 >= room) return p;
  void* q = __wrap__memalign_r(r, 32, n);
  if (!q) return nullptr;
  std::memcpy(q, p, n < room ? n : room);
  fastheap::give(p);
  return q;
}
size_t __wrap__malloc_usable_size_r(_reent* r, void* p) { return p && fastheap::ours(p) ? fastheap::roomIn(p) : __real__malloc_usable_size_r(r, p); }
}
