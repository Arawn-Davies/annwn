#include "apart.h"

#include <chrono>

thread_local const Apart* Apart::doing_ = nullptr;

Apart::~Apart() {
  if (!worker_.joinable()) return;
  {
    std::unique_lock<std::mutex> g(lock_);
    told_.wait(g, [&] { return done_; });
    over_ = true;
  }
  told_.notify_all();
  worker_.join();
}

void Apart::begin(std::function<void()> job) {
  finish();
  {
    std::lock_guard<std::mutex> g(lock_);
    job_ = std::move(job);
    done_ = false;
  }
  going_ = true;
  // (the script's own stack is let grow to a megabyte: script.cpp)
  if (!worker_.joinable()) worker_ = Worker(Work::Rules, [this] { run(); }, 2 * 1024 * 1024);
  told_.notify_all();
}

void Apart::finish() {
  if (!going_) return;
  const auto t0 = std::chrono::steady_clock::now();
  std::exception_ptr wrong;
  {
    std::unique_lock<std::mutex> g(lock_);
    told_.wait(g, [&] { return done_; });
    std::swap(wrong, wrong_);
  }
  going_ = false;
  waited_ += std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
  if (wrong) std::rethrow_exception(wrong);
}

void Apart::run() {
  doing_ = this;
  std::unique_lock<std::mutex> g(lock_);
  for (;;) {
    told_.wait(g, [&] { return over_ || !done_; });
    if (over_) return;
    const std::function<void()> job = std::move(job_);
    g.unlock();
    std::exception_ptr wrong;
    try {
      job();
    } catch (...) {
      wrong = std::current_exception();
    }
    g.lock();
    wrong_ = wrong;
    done_ = true;
    told_.notify_all();
  }
}
