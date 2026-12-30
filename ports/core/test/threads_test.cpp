// A console's workers (core/src/threads.h): one left to finish by itself doesn't go on counting against how many a game
// may have. (The Switch's pthread_detach does nothing: its loading screen started a thread a picture, and was refused.)
#include <atomic>
#include <chrono>
#include <cstdio>
#include <thread>

#include "../src/threads.h"

int main() {
  int bad = 0;
  const auto check = [&](bool good, const char* what) { std::printf("%s: %s\n", good ? "good" : "BAD", what), bad += !good; };
  std::atomic<int> did{0};
  size_t most = 0;
  for (int k = 0; k < 300; k++) {
    Worker(Work::Read, [&did] { did++; }).detach();
    while (did <= k) std::this_thread::sleep_for(std::chrono::microseconds(50));
    most = std::max(most, Worker::putBy());
  }
  check(did == 300, "each did its work");
  check(most < 8, "and the finished ones are done with as others start");
  if (most >= 8) std::printf("  %zu were never given back\n", most);

  // one that's still going isn't waited for by the next
  std::atomic<bool> go{false}, ended{false};
  Worker(Work::Fetch, [&] { while (!go) std::this_thread::sleep_for(std::chrono::milliseconds(1)); ended = true; }).detach();
  Worker quick(Work::Read, [&did] { did++; });
  quick.join();
  check(!ended && did == 301, "one that's still going holds nobody up");
  check(!Worker::allOver(0.05), "and it's known not to be over");
  go = true;
  check(Worker::allOver(5) && ended && !Worker::putBy(), "till it is");
  while (!ended) std::this_thread::sleep_for(std::chrono::milliseconds(1));
  std::printf("%d failed\n", bad);
  return bad ? 1 : 0;
}
