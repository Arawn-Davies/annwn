// Two halves of a frame at once: a job done on a thread of its own (the rules, for the next frame) while the picture's drawn
// from what the last one said. What the job's using is held in a Held: anybody else who reaches for it waits till it's done,
// so nothing has to know whether one's under way to be safe; it's only slower than leaving it alone.
#pragma once
#include <condition_variable>
#include <exception>
#include <functional>
#include <memory>
#include <mutex>
#include <utility>

#include "threads.h"

class Apart {
 public:
  Apart() = default;
  ~Apart();
  Apart(const Apart&) = delete;
  Apart& operator=(const Apart&) = delete;
  /** Start `job` (once any before it is done). The first starts the thread. */
  void begin(std::function<void()> job);
  /** Wait for the one under way, if there is one. What it threw is thrown here. */
  void finish();
  bool going() const { return going_; }
  /** Whether this is being asked by the job. */
  bool here() const { return doing_ == this; }
  /** Seconds spent waiting in finish() since forget(). */
  double waited() const { return waited_; }
  void forget() { waited_ = 0; }

 private:
  void run();
  Worker worker_;
  static thread_local const Apart* doing_;  // on a worker's thread: whose it is
  std::mutex lock_;
  std::condition_variable told_;
  std::function<void()> job_;
  std::exception_ptr wrong_;
  bool done_ = true, over_ = false;  // (lock_'s)
  bool going_ = false;               // begun, and not finished yet: only whoever begins and finishes them looks
  double waited_ = 0;
};

/** Something that jobs use, and everybody else only between them. `T::onThisThread()` is told before each use. */
template <class T>
class Held {
 public:
  explicit Held(Apart& apart) : apart_(apart) {}
  Held& operator=(std::unique_ptr<T> it) {
    apart_.finish();
    it_ = std::move(it);
    return *this;
  }
  explicit operator bool() const { return it_ != nullptr; }
  T* operator->() const {
    if (!apart_.here()) apart_.finish();
    it_->onThisThread();
    return it_.get();
  }

 private:
  Apart& apart_;
  std::unique_ptr<T> it_;
};
