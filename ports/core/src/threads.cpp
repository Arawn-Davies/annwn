#include "threads.h"

#if defined(__SWITCH__) || defined(ARDUDWY_CONSOLE)
#include <chrono>
#include <mutex>
#include <stdexcept>
#include <vector>

#ifdef __SWITCH__
#include <switch.h>  // (here, not in a header: it has names of its own for much of what the game has)
#endif

namespace {
struct Job {
  Work what;
  std::function<void()> does;
  std::shared_ptr<std::atomic<bool>> over;
};

void* begin(void* at) {
  std::unique_ptr<Job> job(static_cast<Job*>(at));
#ifdef __SWITCH__
  // (what draws is on the first core, at 0x2C)
  // Its priority before its core: it starts with the lowest there is, and on the third core that's behind the tailor,
  // who doesn't stop till everyone's dressed. The other way about, each picture waited there to say it was more pressing.
  svcSetThreadPriority(CUR_THREAD_HANDLE, u32(0x2C + int(job->what)));
  // The rules have the second core. The rest are the third's, and any other's that has nothing to do: what draws waits a
  // good part of each frame for the rules or the screen, and anything as pressing as those two takes its core back at once.
  if (job->what == Work::Rules) svcSetThreadCoreMask(CUR_THREAD_HANDLE, 1, 1u << 1);
  else svcSetThreadCoreMask(CUR_THREAD_HANDLE, 2, 7);
#endif
  job->does();
  const auto over = job->over;
  job.reset();
  *over = true;
  return nullptr;
}

/** Those left to finish by themselves. (Never destroyed: some are still going as the game ends.) */
struct Left {
  std::mutex lock;
  std::vector<std::pair<pthread_t, std::shared_ptr<std::atomic<bool>>>> them;
  static Left& all() {
    static Left& one = *new Left;
    return one;
  }
  void joinFinished() {
    std::lock_guard<std::mutex> g(lock);
    for (size_t k = them.size(); k-- > 0;)
      if (*them[k].second) {
        pthread_join(them[k].first, nullptr);
        them.erase(them.begin() + long(k));
      }
  }
};
}  // namespace

Worker::Worker(Work what, std::function<void()> does, size_t stack) : over_(std::make_shared<std::atomic<bool>>(false)) {
  Left::all().joinFinished();
  auto job = std::make_unique<Job>(Job{what, std::move(does), over_});
  pthread_attr_t how;
  pthread_attr_init(&how);
  pthread_attr_setstacksize(&how, stack);
  on_ = pthread_create(&id_, &how, begin, job.get()) == 0;
  pthread_attr_destroy(&how);
  if (!on_) throw std::runtime_error("the system won't start another thread");  // (as std::thread does)
  (void)job.release();
}

void Worker::detach() {
  if (!on_) return;
  std::lock_guard<std::mutex> g(Left::all().lock);
  Left::all().them.emplace_back(id_, std::move(over_));
  on_ = false;
}

bool Worker::allOver(double seconds) {
  const auto till = std::chrono::steady_clock::now() + std::chrono::duration<double>(seconds);
  for (;;) {
    Left::all().joinFinished();
    if (!putBy()) return true;
    if (std::chrono::steady_clock::now() > till) return false;
    std::this_thread::sleep_for(std::chrono::milliseconds(5));
  }
}

size_t Worker::putBy() {
  std::lock_guard<std::mutex> g(Left::all().lock);
  return Left::all().them.size();
}
#endif
