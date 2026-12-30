#include "fastheap.h"

#include <atomic>
#include <cstdint>
#ifdef __SWITCH__
extern "C" {
#include <switch/kernel/mutex.h>
}
#else
#include <mutex>
#endif

// The system's asked for a megabyte at a time, each cut in sixteen, and each sixteenth is all blocks of one size. A block's
// size is found from where it is: its megabyte's first bytes say what each sixteenth holds.
namespace fastheap {
namespace {
constexpr int kSizes = 37;                       // 16, 32, 64, 96, 128, then four to each doubling
constexpr size_t kChunk = size_t(1) << 20, kSpan = 65536, kHead = 64;
#ifdef __SWITCH__
constexpr int kAddress = 39;  // bits
struct Lock {
  Mutex m;
  void lock() { mutexLock(&m); }
  void unlock() { mutexUnlock(&m); }
};
#else
constexpr int kAddress = 47;
using Lock = std::mutex;
#endif
struct Hold {
  Lock& l;
  explicit Hold(Lock& l) : l(l) { l.lock(); }
  ~Hold() { l.unlock(); }
};

int sizeFor(size_t n) {
  if (n <= 16) return 0;
  if (n <= 128) return int((n + 31) / 32);
  const int top = 63 - __builtin_clzll(n - 1);
  return 5 + (top - 7) * 4 + int(((n - 1) >> (top - 2)) & 3);
}
constexpr size_t bytesOf(int size) {
  if (size == 0) return 16;
  if (size <= 4) return size_t(size) * 32;
  const size_t base = size_t(128) << ((size - 5) / 4);
  return base + size_t((size - 5) % 4 + 1) * (base / 4);
}
static_assert(bytesOf(kSizes - 1) == kMost, "the last size is the most");

struct Block {
  Block* next;
};
struct Chunk {
  uint8_t size[16];
};
/** What's not any thread's own, of one size. */
struct Shared {
  Lock lock;
  Block* free;
  uint8_t *at, *end;  // (the sixteenth being handed out for the first time)
};
struct Mine {
  Block* free[kSizes];
  uint32_t count[kSizes];
};
Shared shared[kSizes];
Lock chunkLock;
uint8_t* chunk;
int chunkUsed = 16;
std::atomic<size_t> had{0};
uint8_t owned[size_t(1) << (kAddress - 20)];  // (by megabyte; hardly any of it ever touched)

constexpr int kThreads = 24;
constexpr uint32_t kSettled = 4000;  // blocks a thread's had before it's given its own: one that comes and goes never is
Mine mine[kThreads];
std::atomic<int> given{0};
thread_local Mine* own;
thread_local uint32_t asked;

/** How many go between a thread's own and everyone's at a time. */
uint32_t batch(int size) {
  const size_t n = 32768 / bytesOf(size);
  return n > 64 ? 64 : n < 1 ? 1 : uint32_t(n);
}

/** Another sixteenth for this size (its lock held); false if there's no more. */
bool another(int size) {
  Hold hold(chunkLock);
  if (chunkUsed == 16) {
    auto* got = static_cast<uint8_t*>(fromSystem(kChunk, kChunk));
    if (!got) return false;
    had += kChunk;
    owned[uintptr_t(got) >> 20] = 1;
    chunk = got;
    chunkUsed = 0;
  }
  const size_t n = bytesOf(size);
  uint8_t* span = chunk + size_t(chunkUsed) * kSpan;
  reinterpret_cast<Chunk*>(chunk)->size[chunkUsed] = uint8_t(size);
  // (past the megabyte's own first bytes; blocks stand at multiples of their size, so a power of two is aligned to itself)
  shared[size].at = span + (chunkUsed == 0 ? (kHead + n - 1) / n * n : 0);
  shared[size].end = span + kSpan / n * n;
  chunkUsed++;
  return true;
}

/** Up to `want` blocks off everyone's, joined up; how many in `got`. */
Block* fetch(int size, uint32_t want, uint32_t& got) {
  Shared& s = shared[size];
  const size_t n = bytesOf(size);
  Block* first = nullptr;
  Hold hold(s.lock);
  for (got = 0; got < want; got++) {
    Block* b = s.free;
    if (b) s.free = b->next;
    else {
      if (s.at == s.end && (got || !another(size))) break;  // (what there is will do, before asking for more)
      b = reinterpret_cast<Block*>(s.at);
      s.at += n;
    }
    b->next = first;
    first = b;
  }
  return first;
}

void giveBack(int size, Block* first, Block* last) {
  Hold hold(shared[size].lock);
  last->next = shared[size].free;
  shared[size].free = first;
}

void settle() {
  if (++asked != kSettled) return;
  const int k = given.fetch_add(1);
  if (k < kThreads) own = &mine[k];
}

void* takeSize(int size) {
  uint32_t got;
  if (Mine* m = own) {
    if (Block* b = m->free[size]) {
      m->free[size] = b->next;
      m->count[size]--;
      return b;
    }
    Block* b = fetch(size, batch(size), got);
    if (!b) return nullptr;
    m->free[size] = b->next;
    m->count[size] = got - 1;
    return b;
  }
  settle();
  return fetch(size, 1, got);
}

int sizeAt(const void* p) {
  const uintptr_t a = uintptr_t(p);
  return reinterpret_cast<const Chunk*>(a & ~uintptr_t(kChunk - 1))->size[(a >> 16) & 15];
}
}  // namespace

void* take(size_t n) { return n > kMost ? nullptr : takeSize(sizeFor(n)); }

void* takeAligned(size_t align, size_t n) {
  if (align <= 16 || (align <= 32 && n >= 32)) return take(n);
  size_t room = align;
  while (room < n) room *= 2;
  return take(room);
}

bool ours(const void* p) {
  const uintptr_t a = uintptr_t(p);
  return (a >> kAddress) == 0 && owned[a >> 20];
}

void give(void* p) {
  const int size = sizeAt(p);
  Block* b = static_cast<Block*>(p);
  Mine* m = own;
  if (!m) return giveBack(size, b, b);
  b->next = m->free[size];
  m->free[size] = b;
  const uint32_t some = batch(size);
  if (++m->count[size] <= 2 * some) return;
  Block* last = b;
  for (uint32_t i = 1; i < some; i++) last = last->next;
  m->free[size] = last->next;
  m->count[size] -= some;
  giveBack(size, b, last);
}

size_t roomIn(const void* p) { return bytesOf(sizeAt(p)); }

size_t held() { return had; }
}  // namespace fastheap
