// A thread for work behind the picture: fetching, reading, unpacking. On a desktop the system shares its cores out by
// itself. The Switch's doesn't: a thread stays on the core it's put on, and two of the same priority there take turns only
// when one waits, so the rules have the second core and the rest are below both, on the third or whichever's idle; and its
// stack's 128 KB unless it's asked for bigger.
#pragma once
#include <functional>
#include <memory>
#include <thread>

#if defined(__SWITCH__) || defined(ARDUDWY_CONSOLE)
#include <pthread.h>

#include <atomic>
#endif

/** What a thread's for, the most pressing first (the picture's on the first core, as pressing as Rules: apart.h. Sound's
 * hardly any work, and heard at once if it's late). */
enum class Work { Sound = -1, Rules, Talk, Fetch, Read, Sew };

#if defined(__SWITCH__) || defined(ARDUDWY_CONSOLE)
class Worker {
 public:
  Worker() = default;
  Worker(Work what, std::function<void()> does, size_t stack = 512 * 1024);
  Worker(Worker&& o) noexcept { *this = std::move(o); }
  Worker& operator=(Worker&& o) noexcept {
    std::swap(id_, o.id_), std::swap(over_, o.over_), std::swap(on_, o.on_);
    return *this;
  }
  bool joinable() const { return on_; }
  void join() {
    if (on_) pthread_join(id_, nullptr), on_ = false;
  }
  /** Left to finish by itself. (The Switch's pthread_detach does nothing: a thread that's finished keeps its stack and its
   * place among the few a game may have till it's joined. So it's put by, and joined, once it's over, as others start.) */
  void detach();
  /** Whether all that were left to finish by themselves have, within so many seconds: before the program's ended, on the
   * Switch, where the next one's put where this was, and whatever's still going in it brings the console down. */
  static bool allOver(double seconds);
  /** How many have been left and not joined yet. */
  static size_t putBy();

 private:
  pthread_t id_{};
  std::shared_ptr<std::atomic<bool>> over_;
  bool on_ = false;
};
#else
class Worker : public std::thread {
 public:
  Worker() = default;
  Worker(Work, std::function<void()> does, size_t = 0) : std::thread(std::move(does)) {}
};
#endif
