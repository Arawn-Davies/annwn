// The console's memory (core/src/fastheap.h): every block its own, as aligned as it's asked to be, whichever thread takes
// or gives it, and none of it lost.
#include "../src/fastheap.h"

#include <atomic>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <mutex>
#include <random>
#include <thread>
#include <vector>

static int failed = 0;
#define CHECK(x) \
  do { \
    if (!(x)) std::printf("FAILED %s:%d: %s\n", __FILE__, __LINE__, #x), failed++; \
  } while (0)

static std::atomic<int> chunks{0};
static std::atomic<bool> none{false};
void* fastheap::fromSystem(size_t align, size_t size) {
  if (none) return nullptr;
  void* p = nullptr;
  if (posix_memalign(&p, align, size)) return nullptr;
  chunks++;
  return p;
}

struct Held {
  uint8_t* p;
  size_t n;
  uint8_t mark;
};
static Held take(size_t n, uint8_t mark) {
  Held h{static_cast<uint8_t*>(fastheap::take(n)), n, mark};
  if (h.p) std::memset(h.p, mark, n);
  return h;
}
static bool whole(const Held& h) {
  for (size_t i = 0; i < h.n; i++)
    if (h.p[i] != h.mark) return false;
  return true;
}

int main() {
  // each size: room for it all, no more than a third wasted once past the smallest, aligned as the console's own malloc
  for (size_t n = 0; n <= fastheap::kMost; n += n < 600 ? 1 : 37) {
    void* p = fastheap::take(n);
    CHECK(p && fastheap::ours(p));
    CHECK(uintptr_t(p) % (n >= 32 ? 32 : 16) == 0);
    CHECK(fastheap::roomIn(p) >= n);
    if (n > 128) CHECK(fastheap::roomIn(p) <= n + n / 4 + 32);
    fastheap::give(p);
  }
  CHECK(fastheap::take(fastheap::kMost + 1) == nullptr);  // (the system's to give)
  int here = 0;
  CHECK(!fastheap::ours(&here) && !fastheap::ours(nullptr));

  // aligned to more: a page and less
  for (size_t align = 16; align <= 4096; align *= 2)
    for (size_t n : {size_t(1), size_t(24), size_t(100), size_t(1500), size_t(4000)}) {
      std::vector<void*> all;
      for (int i = 0; i < 70; i++) {
        void* p = fastheap::takeAligned(align, n);
        CHECK(p && uintptr_t(p) % align == 0 && fastheap::roomIn(p) >= n);
        std::memset(p, i, n);
        all.push_back(p);
      }
      for (int i = 0; i < 70; i++) CHECK(static_cast<uint8_t*>(all[i])[n - 1] == uint8_t(i));
      for (void* p : all) fastheap::give(p);
    }
  CHECK(fastheap::takeAligned(size_t(1) << 20, 10) == nullptr);

  // eight threads at once, giving each other's back: nothing handed out twice
  std::mutex lock;
  std::vector<Held> passed;
  std::atomic<int> spoilt{0};
  auto work = [&](int seed) {
    std::mt19937 random(seed);
    std::vector<Held> mine;
    for (int i = 0; i < 120000; i++) {
      const unsigned r = random();
      if (mine.size() < 400 || r % 2) {
        const size_t n = r % 100 < 90 ? (r >> 8) % 300 : (r >> 8) % fastheap::kMost;
        mine.push_back(take(n, uint8_t(r >> 24)));
        if (!mine.back().p) spoilt++, mine.pop_back();
      }
      if (mine.size() > 300) {
        std::swap(mine[r % mine.size()], mine.back());
        Held h = mine.back();
        mine.pop_back();
        if (!whole(h)) spoilt++;
        if (r % 7 == 0) {
          std::lock_guard<std::mutex> hold(lock);
          passed.push_back(h);
          std::swap(passed[(r >> 4) % passed.size()], passed.back());
          h = passed.back();  // (likely another thread's)
          passed.pop_back();
          if (!whole(h)) spoilt++;
        }
        fastheap::give(h.p);
      }
    }
    for (Held& h : mine) {
      if (!whole(h)) spoilt++;
      fastheap::give(h.p);
    }
  };
  int before = 0;
  for (int round = 0; round < 4; round++) {
    std::vector<std::thread> all;
    for (int k = 0; k < 8; k++) all.emplace_back(work, round * 8 + k + 1);
    for (auto& t : all) t.join();
    for (Held& h : passed) {
      CHECK(whole(h));
      fastheap::give(h.p);
    }
    passed.clear();
    if (round == 1) before = chunks;
  }
  CHECK(spoilt == 0);
  // (used over and over: what's given back is what's taken next. Threads that have ended may have kept a little)
  std::printf("fastheap: %d pieces from the system, %d after two more rounds; %.1f MB held\n", before, int(chunks), double(fastheap::held()) / 1048576);
  CHECK(chunks <= before + before / 2 + 2);

  // hundreds of short-lived threads: they leave nothing behind
  const int then = chunks;
  for (int k = 0; k < 600; k++) std::thread([] { std::vector<void*> a; for (int i = 0; i < 50; i++) a.push_back(fastheap::take(2000)); for (void* p : a) fastheap::give(p); }).join();
  CHECK(chunks <= then + 1);

  // the system with none left: nothing, not a crash
  none = true;
  std::vector<void*> last;
  void* p;
  while ((p = fastheap::take(30000)) && last.size() < 1000000) last.push_back(p);
  CHECK(p == nullptr);
  for (void* q : last) fastheap::give(q);
  CHECK((p = fastheap::take(30000)) != nullptr);
  fastheap::give(p);
  std::printf("fastheap: %d failed\n", failed);
  return failed != 0;
}
