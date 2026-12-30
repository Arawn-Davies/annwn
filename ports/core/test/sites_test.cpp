// What's baked where a landmark's drawn instead isn't drawn (sites.h): the building inside the outline, whatever its
// height, and nothing of its neighbours.
#include <cstdio>

#include "../src/sites.h"

static int failed = 0;
static void check(bool ok, const char* what) {
  if (!ok) std::printf("FAIL: %s\n", what), failed++;
}

/** A block's walls and flat roof, as the bake has them: added to `position` and `index`. */
static void block(std::vector<float>& position, std::vector<uint32_t>& index, float x0, float z0, float x1, float z1, float top) {
  const uint32_t at = uint32_t(position.size() / 3);
  const float c[4][2] = {{x0, z0}, {x1, z0}, {x1, z1}, {x0, z1}};
  for (const auto& p : c)
    for (float y : {0.0f, top}) position.insert(position.end(), {p[0], y, p[1]});
  for (uint32_t k = 0; k < 4; k++) {
    const uint32_t a = at + k * 2, b = at + ((k + 1) % 4) * 2;
    index.insert(index.end(), {a, b, a + 1, b, b + 1, a + 1});
  }
  index.insert(index.end(), {at + 1, at + 3, at + 5, at + 1, at + 5, at + 7});
}

int main() {
  const Sites sites{{100, 200, 120, 200, 120, 230, 100, 230}};
  check(nearSite(sites, 119, 229, 140, 240) && !nearSite(sites, 130, 200, 140, 230), "only what's near one is looked through");

  std::vector<float> position;
  std::vector<uint32_t> index;
  const glm::mat4 moved = glm::translate(glm::mat4(1), glm::vec3(64, 5, 192));  // (its corner, as a chunk's is)
  block(position, index, 36, 8, 56, 38, 25);   // the building itself, high as it is
  const size_t own = index.size();
  block(position, index, 56, 8, 70, 38, 6);    // the one joined on to it
  block(position, index, 30, 50, 40, 60, 6);   // one across the road
  const std::vector<uint32_t> neighbours(index.begin() + long(own), index.end());
  leaveOut(sites, moved, position, index);
  // (the wall the two share goes with it: it was only ever seen from inside)
  check(index.size() == neighbours.size() - 6, "the building's gone, and its neighbours are as they were");
  for (uint32_t i : index) check(i >= 8, "nothing of it is left");

  // its eaves stand out past its outline, and go too; a wall half a street long that only starts there doesn't
  std::vector<float> eaves{99.6f, 9, 199.6f, 120.4f, 9, 199.6f, 110, 14, 215, /**/ 110, 0, 210, 160, 0, 210, 110, 9, 210};
  std::vector<uint32_t> some{0, 1, 2, 3, 4, 5};
  leaveOut(sites, glm::mat4(1), eaves, some);
  check(some == std::vector<uint32_t>({3, 4, 5}), "eaves go, and what only reaches in stays");

  // a mesh with no index has one made for what's left; one with nothing left draws nothing (not all of it)
  std::vector<uint32_t> none;
  leaveOut(sites, glm::mat4(1), eaves, none);
  check(none == std::vector<uint32_t>({3, 4, 5}), "a mesh drawn without an index keeps the rest");
  std::vector<float> only(eaves.begin(), eaves.begin() + 9);
  std::vector<uint32_t> all{0, 1, 2};
  leaveOut(sites, glm::mat4(1), only, all);
  check(all == std::vector<uint32_t>({0, 0, 0}), "a mesh that's all gone draws nothing");
  std::vector<uint32_t> clear;
  std::vector<float> away{0, 0, 0, 1, 0, 0, 0, 0, 1};
  leaveOut(sites, glm::mat4(1), away, clear);
  check(clear.empty(), "a mesh with nothing to leave out is as it came");

  // an L: what stands in its crook isn't inside it
  const Sites bent{{0, 0, 30, 0, 30, 10, 10, 10, 10, 30, 0, 30}};
  check(inSite(bent, 5, 25) && inSite(bent, 25, 5) && !inSite(bent, 25, 25), "an outline with a crook in it");

  std::printf(failed ? "sites: %d failed\n" : "sites: all good\n", failed);
  return failed ? 1 : 0;
}
