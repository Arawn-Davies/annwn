// Which of the world's meshes a bomb's edge goes through (ports/core/src/waste.h).
#include "../src/waste.h"

#include <cstdio>

static int failed = 0;
static void check(bool ok, const char* what) {
  if (!ok) failed++, std::printf("FAILED: %s\n", what);
}

int main() {
  auto box = [](float x, float z, float size) { return std::pair<glm::vec3, glm::vec3>{{x, 50, z}, {x + size, 90, z + size}}; };
  auto cut = [&](const std::vector<float>& waste, float x, float z, float size) { const auto [lo, hi] = box(x, z, size); return halfDown(waste, lo, hi); };
  const float X = 129528, Z = 14340;
  const std::vector<float> done = {X, Z, 160.9f, 160.9f};
  check(!cut({}, X, Z, 256), "no bomb, nothing half down");
  check(cut(done, X + 100, Z - 20, 100), "one the edge goes through is");
  check(!cut(done, X + 20, Z + 20, 60), "one that's all down isn't");
  check(!cut(done, X + 170, Z, 100), "nor one that's all standing");
  check(!cut(done, X + 120, Z + 120, 50), "nor one off its corner, that a square round it would touch");
  check(cut(done, X - 128, Z - 128, 256), "a tile bigger than the blast, with it in the middle, is");
  // while the front's still going out, what's behind it is on its way down for 120 m
  const std::vector<float> going = {X, Z, 2000, 40000};
  check(cut(going, X + 1900, Z, 50), "falling, behind the front");
  check(!cut(going, X + 1000, Z, 200), "down, well behind it");
  check(!cut(going, X + 2100, Z, 200), "not reached yet");
  // two of them: down by either's down, but the one's edge inside the other's hasn't anything standing
  check(cut({X, Z, 160.9f, 160.9f, X + 1000, Z, 160.9f, 160.9f}, X + 1100, Z, 100), "the second's edge counts too");
  // being put back, everything's coming up together: nothing to see in under
  check(!cut({X, Z, 160.9f, -0.5f}, X + 100, Z - 20, 100), "nor one that's coming back up");
  std::printf(failed ? "waste: %d failed\n" : "waste: all good\n", failed);
  return failed ? 1 : 0;
}
