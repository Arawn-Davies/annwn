#include "threads.h"

#include <stdexcept>

#ifdef __SWITCH__
#include <switch.h>  // (here, not in a header: it has names of its own for much of what the game has)

namespace {
struct Job {
  Work what;
  std::function<void()> does;
};

void* begin(void* at) {
  const std::unique_ptr<Job> job(static_cast<Job*>(at));
  // (what draws is on the first core, at 0x2C; the pack's loader puts itself on the third: pack.cpp)
  svcSetThreadCoreMask(CUR_THREAD_HANDLE, 1, 1u << 1);
  svcSetThreadPriority(CUR_THREAD_HANDLE, u32(0x2C + int(job->what)));
  job->does();
  return nullptr;
}
}  // namespace

Worker::Worker(Work what, std::function<void()> does, size_t stack) {
  auto job = std::make_unique<Job>(Job{what, std::move(does)});
  pthread_attr_t how;
  pthread_attr_init(&how);
  pthread_attr_setstacksize(&how, stack);
  on_ = pthread_create(&id_, &how, begin, job.get()) == 0;
  pthread_attr_destroy(&how);
  if (!on_) throw std::runtime_error("there isn't the memory for another thread");  // (as std::thread does)
  (void)job.release();
}
#endif
