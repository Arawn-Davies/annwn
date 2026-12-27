#include "underfoot.h"
#include "render.h"

#include <algorithm>
#include <cmath>
#include <limits>
#include <numeric>

namespace {
constexpr float CELL = 4;
constexpr float ON_GROUND = 0.6f;  // a road's no higher over the ground than this
constexpr float UP = 1.5f;         // and one this high over it is on a bridge
constexpr float STEEP = 0.9f;      // metres up a metre: steeper than a footbridge's steps (bridges.ts STAIR)
}

void layUnderBridges(Geometry& g, const glm::vec3& at, const std::function<float(float, float)>& ground, bool pavements) {
  const size_t n = g.v.size();
  std::vector<float> over(n);
  bool any = false;
  for (size_t k = 0; k < n; k++) {
    const float h = ground(g.v[k].x + at.x, g.v[k].z + at.z);
    over[k] = std::isnan(h) ? 0 : g.v[k].y + at.y - h;
    any |= over[k] > UP;
  }
  if (!any) return;
  const size_t corners = g.i.empty() ? n : g.i.size();
  auto corner = [&](size_t k) { return g.i.empty() ? uint32_t(k) : g.i[k]; };
  // each way by itself: the triangles that share a corner
  std::vector<uint32_t> way(n);
  std::iota(way.begin(), way.end(), 0u);
  auto of = [&](uint32_t k) {
    while (way[k] != k) k = way[k] = way[way[k]];
    return k;
  };
  for (size_t k = 0; k + 2 < corners; k += 3) way[of(corner(k + 1))] = of(corner(k)), way[of(corner(k + 2))] = of(corner(k));
  std::vector<uint8_t> pulled(n, pavements ? 1 : 0);
  if (!pavements)
    for (size_t k = 0; k + 2 < corners; k += 3)
      for (int e = 0; e < 3; e++) {
        const uint32_t a = corner(k + size_t(e)), b = corner(k + size_t((e + 1) % 3));
        if (std::min(over[a], over[b]) > ON_GROUND || std::max(over[a], over[b]) < UP) continue;
        const Vertex &p = g.v[a], &q = g.v[b];
        if (std::abs(p.y - q.y) > STEEP * std::hypot(p.x - q.x, p.z - q.z)) pulled[of(a)] = 1;
      }
  // (as far over the ground as the rest of it is)
  std::vector<float> lift(n, ON_GROUND);
  for (size_t k = 0; k < n; k++)
    if (over[k] > 0.02f) lift[of(uint32_t(k))] = std::min(lift[of(uint32_t(k))], over[k]);
  for (size_t k = 0; k < n; k++) {
    const uint32_t w = of(uint32_t(k));
    if (!pulled[w] || over[k] < ON_GROUND) continue;
    g.v[k].y -= over[k] - (lift[w] < ON_GROUND ? lift[w] : 0.15f);
    g.v[k].nx = 0, g.v[k].ny = 1, g.v[k].nz = 0;
  }
}

void thinSlabs(std::vector<Vertex>& v, const glm::vec3& at, const std::function<float(float, float)>& ground) {
  constexpr float SLAB = 0.9f, HEADROOM = 1.75f, SUNK = 0.05f;  // (as bridges.ts)
  auto thick = [&](const glm::vec3& top) {
    const float h = ground(top.x + at.x, top.z + at.z), room = top.y + at.y + SUNK - h;
    return std::isnan(h) || room < HEADROOM ? SLAB : std::clamp(room - HEADROOM, 0.12f, SLAB);
  };
  const size_t boxes = v.size() / 36;
  std::vector<Vertex> out;
  out.reserve(v.size());
  for (size_t b = 0; b < boxes; b++) {
    Vertex* box = &v[b * 36];
    auto point = [](const Vertex& p) { return glm::vec3(p.x, p.y, p.z); };
    glm::vec3 lo = point(box[0]), hi = lo;
    for (int k = 1; k < 36; k++) lo = glm::min(lo, point(box[k])), hi = glm::max(hi, point(box[k]));
    if (hi.x - lo.x < 1.6f && hi.z - lo.z < 1.6f && hi.y - lo.y > 1.4f) {
      // a pier, up to the slab
      const float mid = (lo.y + hi.y) / 2, up = SLAB - thick({(lo.x + hi.x) / 2, hi.y + SLAB, (lo.z + hi.z) / 2});
      for (int k = 0; k < 36; k++)
        if (box[k].y > mid) box[k].y += up;
      out.insert(out.end(), box, box + 36);
      continue;
    }
    // its two ends (a box's first two sides), each a left and a right edge, top and bottom
    glm::vec3 top[2][2];
    bool whole = true;
    for (int e = 0; e < 2; e++) {
      glm::vec3 l = point(box[e * 6]), r = l;
      bool other = false;
      for (int k = 1; k < 6; k++) {
        const glm::vec3 p = point(box[e * 6 + k]);
        if (std::hypot(p.x - l.x, p.z - l.z) < 0.02f) l.y = std::max(l.y, p.y);
        else if (!other) r = p, other = true;
        else r.y = std::max(r.y, p.y);
      }
      whole &= other;
      top[e][0] = l, top[e][1] = r;
    }
    // (the same side of both: the shorter way along)
    if (glm::distance(top[0][0], top[1][0]) + glm::distance(top[0][1], top[1][1]) > glm::distance(top[0][0], top[1][1]) + glm::distance(top[0][1], top[1][0])) std::swap(top[1][0], top[1][1]);
    const glm::vec3 a = (top[0][0] + top[0][1]) * 0.5f, z = (top[1][0] + top[1][1]) * 0.5f;
    const int n = std::clamp(int(std::ceil(glm::distance(a, z) / 3)), 1, 400);
    std::vector<float> deep(size_t(n) + 1);
    bool thin = false;
    for (int k = 0; k <= n; k++) deep[size_t(k)] = thick(glm::mix(a, z, float(k) / float(n))), thin |= deep[size_t(k)] < SLAB - 0.02f;
    if (!whole || !thin) {
      out.insert(out.end(), box, box + 36);
      continue;
    }
    const Vertex like = box[0];
    auto quad = [&](glm::vec3 p, glm::vec3 q, glm::vec3 r, glm::vec3 s, const glm::vec3& away) {
      glm::vec3 normal = glm::cross(q - p, r - p);
      if (glm::dot(normal, away) < 0) std::swap(q, s), normal = -normal;
      normal = glm::length(normal) > 1e-6f ? glm::normalize(normal) : away;
      for (const glm::vec3& c : {p, q, r, p, r, s}) {
        Vertex w = like;
        w.x = c.x, w.y = c.y, w.z = c.z, w.nx = normal.x, w.ny = normal.y, w.nz = normal.z;
        out.push_back(w);
      }
    };
    const glm::vec3 across = top[0][1] - top[0][0], along = z - a, up(0, 1, 0);
    for (int k = 0; k < n; k++) {
      const float f = float(k) / float(n), g = float(k + 1) / float(n);
      const glm::vec3 l0 = glm::mix(top[0][0], top[1][0], f), l1 = glm::mix(top[0][0], top[1][0], g), r0 = glm::mix(top[0][1], top[1][1], f), r1 = glm::mix(top[0][1], top[1][1], g);
      const glm::vec3 d0(0, deep[size_t(k)], 0), d1(0, deep[size_t(k) + 1], 0);
      quad(l0, r0, r1, l1, up);
      quad(l0 - d0, r0 - d0, r1 - d1, l1 - d1, -up);
      quad(l0, l1, l1 - d1, l0 - d0, -across);
      quad(r0, r1, r1 - d1, r0 - d0, across);
      if (k == 0) quad(l0, r0, r0 - d0, l0 - d0, -along);
      if (k == n - 1) quad(l1, r1, r1 - d1, l1 - d1, along);
    }
  }
  v = std::move(out);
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
