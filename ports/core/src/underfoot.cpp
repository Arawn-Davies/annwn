#include "underfoot.h"

#include <algorithm>
#include <cmath>
#include <limits>

namespace {
constexpr float CELL = 4;
}

void Underfoot::add(int unit, std::vector<glm::vec3> points, std::vector<uint32_t> index) {
  if (points.empty() || index.size() < 3) return;
  Sheet s;
  s.lo = s.hi = {points[0].x, points[0].z};
  for (const glm::vec3& p : points) s.lo = glm::min(s.lo, glm::vec2(p.x, p.z)), s.hi = glm::max(s.hi, glm::vec2(p.x, p.z));
  s.points = std::move(points);
  s.index = std::move(index);
  units_[unit].push_back(std::move(s));
}

void Underfoot::remove(int unit) { units_.erase(unit); }

void Underfoot::Sheet::file() {
  nx = int((hi.x - lo.x) / CELL) + 1;
  nz = int((hi.y - lo.y) / CELL) + 1;
  start.assign(size_t(nx) * nz + 1, 0);
  auto each = [&](auto put) {
    for (size_t k = 0; k + 2 < index.size(); k += 3) {
      const glm::vec3 &a = points[index[k]], &b = points[index[k + 1]], &c = points[index[k + 2]];
      if (std::abs((b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z)) < 1e-7f) continue;  // (upright: a kerb's face)
      const int i0 = int((std::min({a.x, b.x, c.x}) - lo.x) / CELL), i1 = int((std::max({a.x, b.x, c.x}) - lo.x) / CELL);
      const int j0 = int((std::min({a.z, b.z, c.z}) - lo.y) / CELL), j1 = int((std::max({a.z, b.z, c.z}) - lo.y) / CELL);
      for (int j = j0; j <= j1; j++)
        for (int i = i0; i <= i1; i++) put(size_t(j) * nx + i, uint32_t(k));
    }
  };
  each([&](size_t square, uint32_t) { start[square + 1]++; });
  for (size_t k = 0; k + 1 < start.size(); k++) start[k + 1] += start[k];
  list.resize(start.back());
  std::vector<uint32_t> next(start);
  each([&](size_t square, uint32_t first) { list[next[square]++] = first; });
}

float Underfoot::topAt(float x, float z, float low, float high) const {
  float top = std::numeric_limits<float>::quiet_NaN();
  for (auto& [unit, sheets] : units_)
    for (Sheet& s : sheets) {
      if (x < s.lo.x || x > s.hi.x || z < s.lo.y || z > s.hi.y) continue;
      if (s.start.empty()) s.file();
      const size_t square = size_t((z - s.lo.y) / CELL) * s.nx + size_t((x - s.lo.x) / CELL);
      for (uint32_t k = s.start[square]; k < s.start[square + 1]; k++) {
        const uint32_t* i = &s.index[s.list[k]];
        const glm::vec3 &a = s.points[i[0]], u = s.points[i[1]] - a, v = s.points[i[2]] - a;
        const float qx = x - a.x, qz = z - a.z, d = u.x * v.z - v.x * u.z, p = (qx * v.z - v.x * qz) / d, q = (u.x * qz - qx * u.z) / d;
        if (p < -1e-3f || q < -1e-3f || p + q > 1.001f) continue;
        const float y = a.y + p * u.y + q * v.y;
        if (y >= low && y <= high && !(y <= top)) top = y;
      }
    }
  return top;
}
