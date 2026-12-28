// What ERYRI's clouds are made from (clouds.h): no drawing here, so the tests can have it alone.
#include "clouds.h"

#include <algorithm>
#include <cmath>

CloudLayer cloudLayer(float weather) {
  const float w = std::clamp(weather, 0.0f, 1.0f);
  const float grey = glm::smoothstep(0.0f, 0.68f, w), storm = glm::smoothstep(0.7f, 0.93f, w);
  // fair weather: a few heaps under a kilometre tall; rain: a deep grey lid; thunder: towers
  return {1250.0f - 80.0f * grey, 2050.0f + 350.0f * grey + 1700.0f * storm, 0.42f + 0.58f * grey};
}

bool cloudsInFront(float height, const CloudLayer& layer) { return height > layer.base - 40; }

namespace {
uint32_t mixed(uint32_t h) {
  h = (h ^ (h >> 16)) * 0x7feb352du;
  h = (h ^ (h >> 15)) * 0x846ca68bu;
  return h ^ (h >> 16);
}
uint32_t cell(int x, int y, int z, int period, uint32_t salt) {
  auto in = [&](int v) { return uint32_t(((v % period) + period) % period); };
  return mixed(in(x) * 0x9e3779b9u ^ in(y) * 0x85ebca6bu ^ in(z) * 0xc2b2ae35u ^ (uint32_t(period) * 31u + salt));
}
float unit(uint32_t h) { return float(h & 65535u) / 65535.f; }
/** 1 at a cell's own point, falling to 0 a cell away from any: round heaps, packed together. */
float heaps(const glm::vec3& p, int period) {
  const glm::ivec3 at(glm::floor(p));
  float near = 1;
  for (int z = -1; z <= 1; z++)
    for (int y = -1; y <= 1; y++)
      for (int x = -1; x <= 1; x++) {
        const uint32_t h = cell(at.x + x, at.y + y, at.z + z, period, 7u);
        const glm::vec3 q = glm::vec3(at) + glm::vec3(float(x) + unit(h), float(y) + unit(h >> 8), float(z) + unit(mixed(h + 11u))) - p;
        near = std::min(near, glm::dot(q, q));
      }
  return 1 - std::sqrt(near);
}
/** Smooth noise, 0 to 1. */
float smoothNoise(const glm::vec3& p, int period) {
  const glm::ivec3 at(glm::floor(p));
  const glm::vec3 f = p - glm::vec3(at), u = f * f * f * (f * (f * 6.f - 15.f) + 10.f);
  auto corner = [&](int x, int y, int z) {
    const uint32_t h = cell(at.x + x, at.y + y, at.z + z, period, 3u);
    const glm::vec3 g(unit(h) * 2 - 1, unit(h >> 8) * 2 - 1, unit(mixed(h + 5u)) * 2 - 1);
    return glm::dot(g, f - glm::vec3(x, y, z));
  };
  auto along = [&](int y, int z) { return glm::mix(corner(0, y, z), corner(1, y, z), u.x); };
  return glm::mix(glm::mix(along(0, 0), along(1, 0), u.y), glm::mix(along(0, 1), along(1, 1), u.y), u.z) + 0.5f;
}
}  // namespace

std::vector<uint8_t> cloudNoise(int n, int cells, bool billows) {
  std::vector<float> v(size_t(n) * n * n);
  size_t k = 0;
  for (int z = 0; z < n; z++)
    for (int y = 0; y < n; y++)
      for (int x = 0; x < n; x++) {
        const glm::vec3 p = glm::vec3(x, y, z) * (float(cells) / float(n));
        const float w = heaps(p, cells) * 0.625f + heaps(p * 2.f, cells * 2) * 0.25f + heaps(p * 4.f, cells * 4) * 0.125f;
        if (!billows) {
          v[k++] = w;
          continue;
        }
        // smooth noise swollen into heaps, so the clouds have both a run to them and round heads
        const float s = smoothNoise(p, cells) * 0.6f + smoothNoise(p * 2.f, cells * 2) * 0.27f + smoothNoise(p * 4.f, cells * 4) * 0.13f;
        v[k++] = s + 0.55f * w;
      }
  const auto [lo, hi] = std::minmax_element(v.begin(), v.end());
  const float from = *lo, by = 255.f / std::max(*hi - *lo, 1e-6f);
  std::vector<uint8_t> out(v.size());
  std::transform(v.begin(), v.end(), out.begin(), [&](float a) { return uint8_t(std::lround((a - from) * by)); });
  return out;
}
