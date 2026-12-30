// The rules worked out on a thread of their own while the picture's drawn (apart.h): the job's done by the time it's asked
// for, whoever else wants what it's using waits for it, and what goes wrong in it is said where it's waited for.
#include "../src/apart.h"

#include <chrono>
#include <cstdio>
#include <stdexcept>
#include <string>
#include <thread>

static int failed = 0;
#define CHECK(x) ((x) ? 0 : (std::printf("FAILED %s:%d: %s\n", __FILE__, __LINE__, #x), failed++))

namespace {
void nap(int ms) { std::this_thread::sleep_for(std::chrono::milliseconds(ms)); }

struct Rules {
  int turns = 0;
  std::thread::id last;
  int moves = 0;
  void onThisThread() {
    if (last != std::this_thread::get_id()) last = std::this_thread::get_id(), moves++;
  }
  int turn() {
    const int was = turns;
    nap(20);
    return turns = was + 1;
  }
};
}  // namespace

int main() {
  {  // done by the time it's finished, on another thread, and not waited for till then
    Apart apart;
    std::thread::id where;
    bool done = false;
    const auto t0 = std::chrono::steady_clock::now();
    apart.begin([&] { nap(40), where = std::this_thread::get_id(), done = true; });
    CHECK(std::chrono::steady_clock::now() - t0 < std::chrono::milliseconds(30));
    CHECK(apart.going());
    apart.finish();
    CHECK(done && !apart.going());
    CHECK(where != std::this_thread::get_id());
    apart.finish();  // (nothing to wait for)
  }
  {  // one after another on the same thread, a great many times
    Apart apart;
    int n = 0;
    std::thread::id first, other;
    bool same = true;
    for (int k = 0; k < 5000; k++) {
      apart.begin([&, k] {
        if (!k) first = std::this_thread::get_id();
        same &= first == std::this_thread::get_id();
        n++;
      });
      if (k % 3) apart.finish();  // (else the next waits for it)
    }
    apart.finish();
    CHECK(n == 5000 && same);
  }
  {  // what it throws comes out where it's waited for, once, and the next goes on
    Apart apart;
    apart.begin([] { throw std::runtime_error("oh"); });
    std::string said;
    try {
      apart.finish();
    } catch (const std::exception& e) {
      said = e.what();
    }
    CHECK(said == "oh");
    apart.finish();
    bool done = false;
    apart.begin([&] { done = true; });
    apart.finish();
    CHECK(done);
  }
  {  // gone while one's under way: it's let finish
    bool done = false;
    {
      Apart apart;
      apart.begin([&] { nap(30), done = true; });
    }
    CHECK(done);
  }
  {  // what it's using, asked for from here: waited for; from the job itself: not
    Apart apart;
    Held<Rules> rules(apart);
    CHECK(!rules);
    rules = std::make_unique<Rules>();
    CHECK(bool(rules));
    CHECK(rules->turn() == 1);
    int said = 0;
    apart.begin([&] { said = rules->turn() + rules->turn(); });
    CHECK(rules->turn() == 4);
    CHECK(said == 5 && !apart.going());
    CHECK(rules->moves == 3);  // (here, there, and here again: its stack's told each time)
    // and how long that was waited for is known
    CHECK(apart.waited() > 0.02);
    apart.forget();
    CHECK(apart.waited() == 0);
  }
  std::printf("apart: %d failed\n", failed);
  return failed != 0;
}
