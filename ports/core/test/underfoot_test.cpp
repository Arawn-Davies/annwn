// What you stand on, as it's drawn (ports/core/src/underfoot.h).
#include "../src/underfoot.h"

#include <cmath>
#include <cstdio>

static int failed = 0;
static void check(bool ok, const char* what) {
  if (!ok) failed++, std::printf("FAILED: %s\n", what);
}
static bool is(float a, float b) { return std::abs(a - b) < 1e-3f; }

int main() {
  // a road 6 m wide and 300 m long, far from the world's middle, climbing 1 in 10; a kerb's face along it, and a
  // pavement beside it 9 cm higher; a bridge 5 m over it
  const float X = 129692, Z = 14596;
  auto h = [&](float z) { return 50 + (z - Z) * 0.1f; };
  auto strip = [&](float x0, float x1, float up) { return std::vector<glm::vec3>{{x0, h(Z) + up, Z}, {x1, h(Z) + up, Z}, {x0, h(Z + 300) + up, Z + 300}, {x1, h(Z + 300) + up, Z + 300}}; };
  const std::vector<uint32_t> two = {0, 1, 2, 2, 1, 3};
  Underfoot u;
  check(std::isnan(u.topAt(X + 1, Z + 100, 0, 99)), "nothing drawn, nothing to stand on");
  u.add(7, strip(X, X + 6, 0.15f), two);
  u.add(7, {{X + 6, h(Z) + 0.15f, Z}, {X + 6, h(Z) + 0.24f, Z}, {X + 6, h(Z + 300) + 0.15f, Z + 300}}, {0, 1, 2});
  u.add(8, strip(X + 6, X + 8, 0.24f), two);
  u.add(9, strip(X, X + 6, 5), two);
  int wrong = 0;
  for (float z = Z + 0.5f; z < Z + 300; z += 1.7f)
    for (float x = X + 0.25f; x < X + 8; x += 0.5f) {
      const float road = h(z), up = x < X + 6 ? 0.15f : 0.24f;
      if (std::abs(u.topAt(x, z, road, road + 1) - road - up) > 0.02f) wrong++;
    }
  check(wrong == 0, "on the road and on the pavement, all along the hill");
  check(is(u.topAt(X + 3, Z + 50, h(Z + 50) + 5, h(Z + 50) + 6), h(Z + 50) + 5), "on the bridge you're on the bridge");
  check(std::isnan(u.topAt(X - 1, Z + 50, 0, 99)), "beside the road there's only the ground");
  u.remove(7);
  check(std::isnan(u.topAt(X + 1, Z + 50, h(Z + 50), h(Z + 50) + 1)), "a road no longer drawn isn't stood on");
  check(!std::isnan(u.topAt(X + 7, Z + 50, h(Z + 50), h(Z + 50) + 1)), "the pavement's still there");
  if (!failed) std::printf("underfoot: all good\n");
  return failed;
}
