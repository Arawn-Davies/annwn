// Where a landmark's drawn in place of the map's own building (a region's `landmarks`, their `site`: src/region/api.ts):
// what the bake has of that building isn't drawn, near or far. Taken out as the world's read, on the loader's thread, so
// a map baked before the landmark was made needs no baking again.
#pragma once

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <vector>

#include <glm/glm.hpp>
#include <glm/gtc/matrix_transform.hpp>

/** The outlines, each x, z, x, z... in the map's metres, its first point not said again at the end. */
using Sites = std::vector<std::vector<float>>;

/** How far past its outline a building's own eaves and sills reach (m). */
constexpr float SITE_SPARE = 0.6f;

/** Whether (x, z) is inside one, or no more than its eaves away. */
inline bool inSite(const Sites& sites, float x, float z) {
  for (const auto& p : sites) {
    const size_t n = p.size() / 2;
    bool in = false;
    for (size_t i = 0, j = n - 1; i < n; j = i++) {
      const float ax = p[j * 2], az = p[j * 2 + 1], bx = p[i * 2], bz = p[i * 2 + 1];
      if ((az > z) != (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) in = !in;
      const float dx = bx - ax, dz = bz - az, len = dx * dx + dz * dz;
      const float t = len > 0 ? std::clamp(((x - ax) * dx + (z - az) * dz) / len, 0.0f, 1.0f) : 0.0f;
      const float ox = x - ax - dx * t, oz = z - az - dz * t;
      if (ox * ox + oz * oz <= SITE_SPARE * SITE_SPARE) return true;
    }
    if (in) return true;
  }
  return false;
}

/** Whether any reaches into the box from (x0, z0) to (x1, z1). */
inline bool nearSite(const Sites& sites, float x0, float z0, float x1, float z1) {
  for (const auto& p : sites) {
    float lx = 1e30f, lz = 1e30f, hx = -1e30f, hz = -1e30f;
    for (size_t i = 0; i + 1 < p.size(); i += 2) lx = std::min(lx, p[i]), hx = std::max(hx, p[i]), lz = std::min(lz, p[i + 1]), hz = std::max(hz, p[i + 1]);
    if (lx - SITE_SPARE <= x1 && hx + SITE_SPARE >= x0 && lz - SITE_SPARE <= z1 && hz + SITE_SPARE >= z0) return true;
  }
  return false;
}

/** Leave the triangles that stand wholly inside a site out of a mesh's `index` (made for it, if it had none). */
inline void leaveOut(const Sites& sites, const glm::mat4& matrix, const std::vector<float>& position, std::vector<uint32_t>& index) {
  const size_t n = position.size() / 3;
  if (!n) return;
  std::vector<char> in(n);
  float x0 = 1e30f, z0 = 1e30f, x1 = -1e30f, z1 = -1e30f;
  std::vector<glm::vec2> at(n);
  for (size_t i = 0; i < n; i++) {
    const glm::vec4 p = matrix * glm::vec4(position[i * 3], position[i * 3 + 1], position[i * 3 + 2], 1);
    at[i] = {p.x, p.z};
    x0 = std::min(x0, p.x), x1 = std::max(x1, p.x), z0 = std::min(z0, p.z), z1 = std::max(z1, p.z);
  }
  if (!nearSite(sites, x0, z0, x1, z1)) return;
  bool any = false;
  for (size_t i = 0; i < n; i++) any |= in[i] = inSite(sites, at[i].x, at[i].y);
  if (!any) return;
  const size_t corners = index.empty() ? n : index.size();
  std::vector<uint32_t> kept;
  kept.reserve(corners);
  for (size_t k = 0; k + 2 < corners; k += 3) {
    const uint32_t a = index.empty() ? uint32_t(k) : index[k], b = index.empty() ? uint32_t(k + 1) : index[k + 1], c = index.empty() ? uint32_t(k + 2) : index[k + 2];
    if (in[a] && in[b] && in[c]) continue;
    kept.insert(kept.end(), {a, b, c});
  }
  if (kept.size() == corners) return;
  if (kept.empty()) kept = {0, 0, 0};  // (no index at all would be the whole mesh)
  index = std::move(kept);
}
