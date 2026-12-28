// What ERYRI's clouds are made from (ports/core/src/clouds.h): the weather's layer, and the noise they're cut out of.
#include "../src/clouds.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <numeric>

static int failed = 0;
static void check(bool ok, const char* what) {
  if (!ok) failed++, std::printf("FAILED: %s\n", what);
}

int main() {
  // the weather's: sky.ts's covers for clear, cloudy, rain and a thunderstorm
  const CloudLayer clear = cloudLayer(0), cloudy = cloudLayer(0.35f), rain = cloudLayer(0.7f), storm = cloudLayer(0.93f);
  check(clear.cover > 0.1f && clear.cover < 0.5f, "a clear day has a few clouds, and more sky than cloud");
  check(clear.cover < cloudy.cover && cloudy.cover < rain.cover && rain.cover <= storm.cover, "worse weather, more of the sky covered");
  check(rain.cover > 0.95f, "no blue sky in the rain");
  check(storm.top - storm.base > 2 * (clear.top - clear.base), "a storm's clouds tower");
  for (float c = 0; c <= 1; c += 0.05f) {
    const CloudLayer l = cloudLayer(c);
    // (Yr Wyddfa's 1,085 m: nothing on the ground is ever in one, so what's on the ground is always in front of them)
    check(l.base > 1100 && l.top > l.base + 500, "the clouds clear the highest mountain, and have some height to them");
  }
  // the noise: it repeats without a seam, and uses its range
  for (bool billows : {true, false}) {
    const int n = 32;
    const auto v = cloudNoise(n, 4, billows);
    check(v.size() == size_t(n) * n * n, "one value for each place in the box");
    if (v.size() != size_t(n) * n * n) break;
    auto at = [&](int x, int y, int z) { return int(v[size_t(z % n) * n * n + size_t(y % n) * n + size_t(x % n)]); };
    // across the box's edges it changes no faster than anywhere inside it
    int inside = 0, edge = 0;
    for (int a = 0; a < n; a++)
      for (int b = 0; b < n; b++) {
        for (int k = 0; k + 1 < n; k++) {
          inside = std::max({inside, std::abs(at(k, a, b) - at(k + 1, a, b)), std::abs(at(a, k, b) - at(a, k + 1, b)), std::abs(at(a, b, k) - at(a, b, k + 1))});
        }
        edge = std::max({edge, std::abs(at(n - 1, a, b) - at(n, a, b)), std::abs(at(a, n - 1, b) - at(a, n, b)), std::abs(at(a, b, n - 1) - at(a, b, n))});
      }
    check(edge <= inside, "no seam where the box repeats");
    const auto [lo, hi] = std::minmax_element(v.begin(), v.end());
    check(*lo < 40 && *hi > 215, "from nearly nothing to nearly full");
    const double mean = std::accumulate(v.begin(), v.end(), 0.0) / double(v.size());
    check(mean > 70 && mean < 185, "neither mostly empty nor mostly full");
    check(v == cloudNoise(n, 4, billows), "the same every time");
  }
  // (when the picture has to go through a texture so the clouds can be put in front of things)
  check(!cloudsInFront(300, clear), "from the ground they're behind everything");
  check(cloudsInFront(clear.base, clear) && cloudsInFront(4000, clear), "in them and over them they're in front of the land");
  std::printf(failed ? "clouds: %d failed\n" : "clouds: all good\n", failed);
  return failed ? 1 : 0;
}
