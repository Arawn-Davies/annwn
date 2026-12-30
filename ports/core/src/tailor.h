// The clothes of the people you pass, made on a thread of their own.
//
// Making one person's clothes takes the script engine two or three seconds on a small computer: done with the rest of the
// game it stops it dead, and done a little a frame it slows it for a minute. So a second engine, with the same logic.js,
// makes them at low priority, and hands over what they come to as text and bytes (src/npc/tailor.ts).
#pragma once
#include <atomic>
#include <condition_variable>
#include <cstdint>
#include <map>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

class Tailor {
 public:
  struct Clothes {
    std::string plan;
    std::vector<std::vector<uint8_t>> arrays;
  };
  enum class Answer { NotYet, Ready, Never };

  explicit Tailor(std::string logic);
  ~Tailor();
  Tailor(const Tailor&) = delete;
  Tailor& operator=(const Tailor&) = delete;
  /** Person `id`'s clothes, handed over once. The first asked for is the first made, but for another player's (their
   * `look`, as JSON): next. */
  Answer take(int id, const std::string& look, Clothes& out);

 private:
  void run();
  std::string logic_;
  std::mutex lock_;
  std::condition_variable asked_;
  std::vector<int> wanted_;
  std::map<int, std::string> looks_;
  std::map<int, Clothes> done_;
  std::vector<int> refused_;
  bool failed_ = false;
  std::atomic<bool> stop_{false};
  std::thread thread_;
};
