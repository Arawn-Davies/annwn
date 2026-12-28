// How ERYRI's held at 30 frames a second (pace.h), on screens of several speeds, and when it thins what it draws.
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <functional>
#include <vector>

#include "../src/pace.h"

static int failed = 0;
#define CHECK(what, ok) \
  do { \
    if (!(ok)) std::printf("FAILED: %s\n", what), failed++; \
  } while (0)

/** Frames shown on a made-up screen of `hz` (nought: one that never makes the game wait), each taking `work` seconds. */
static std::vector<double> gaps(double hz, const std::function<double(int)>& work, int frames = 3000) {
  Pace pace;
  std::vector<double> out;
  double t = 0, last = 0;
  for (int i = 0; i < frames; i++) {
    t = std::max(t + work(i), pace.until(hz > 0 ? 1 / hz : 0));
    if (hz > 0) t = (std::floor(t * hz + 1e-9) + 1) / hz;  // (shown as the screen next draws)
    pace.shown(t);
    if (i > 2) out.push_back(t - last);
    last = t;
  }
  return out;
}
static double mean(const std::vector<double>& v) {
  double s = 0;
  for (double x : v) s += x;
  return s / double(v.size());
}
static double most(const std::vector<double>& v) { return *std::max_element(v.begin(), v.end()); }
static double least(const std::vector<double>& v) { return *std::min_element(v.begin(), v.end()); }

int main() {
  const auto quick = [](int) { return 0.005; };
  const auto uneven = [](int i) { return 0.006 + 0.004 * (i % 6); };  // 6 to 26 ms, all inside a thirtieth
  for (const double hz : {59.94, 60.0, 120.0, 144.0, 165.0, 240.0}) {
    const auto a = gaps(hz, quick), b = gaps(hz, uneven);
    CHECK("no faster than 30", 1 / mean(a) < 30.1 && 1 / mean(b) < 30.1);
    CHECK("not far under it", 1 / mean(a) > 27 && 1 / mean(b) > 27);
    CHECK("every frame up as long as the last, light or heavy", most(b) - least(b) < 1e-6 && most(a) - least(a) < 1e-6);
  }
  const auto free = gaps(0, quick);
  CHECK("held at 30 where the screen doesn't make it wait", std::fabs(1 / mean(free) - 30) < 0.1);
  const auto slow = gaps(0, [](int) { return 0.05; });
  CHECK("too slow for 30: never held back further", std::fabs(mean(slow) - 0.05) < 1e-6);
  const auto stall = gaps(60, [](int i) { return i == 100 ? 0.5 : 0.005; });
  CHECK("after a stall, no rush to catch up", least(stall) > 0.033);

  // detail: thinned when frames are missed, put back only with time to spare
  const float at30 = 1.f / 30;
  CHECK("missed: thinner", thinned(0.2f, 0.05f, 0.04f, at30) > 0.2f);
  CHECK("held, with time to spare: put back", thinned(0.2f, at30, 0.012f, at30) < 0.2f);
  CHECK("held, with none to spare: left as it is", thinned(0.2f, at30, 0.029f, at30) == 0.2f);
  CHECK("at 30 a thirtieth's no reason to thin", thinned(0, at30, 0.012f, at30) == 0);
  CHECK("kept from nought to one", thinned(1, 0.09f, 0.09f, at30) == 1 && thinned(0, 0.01f, 0.01f, at30) == 0);
  if (!failed) std::printf("pace: all as they should be\n");
  return failed ? 1 : 0;
}
