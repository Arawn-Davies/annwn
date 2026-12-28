#include "underpass.h"
#include "render.h"

#include <algorithm>
#include <cmath>

namespace {
constexpr float DEEP = 12;    // how far in from a mouth the ground's still coming up to the junction (m)
constexpr float OVER = 0.6f;  // the lid stands this far over the headroom (underpass.ts)
constexpr float COARSE = 4.1f;  // the ground's triangles are opened up to this size: those drawn from far off are too big
constexpr float KERB = 0.13f, PAVEMENT = 1.8f;  // as streets.ts lays them

/** How far along from `a` to `b` a point is, and how far to the side. */
struct Line {
  glm::vec2 a, u;
  float length;
  Line(const glm::vec2& from, const glm::vec2& to) : a(from), u(glm::normalize(to - from)), length(glm::distance(from, to)) {}
  glm::vec2 of(const glm::vec2& p) const { return {glm::dot(p - a, u), (p.x - a.x) * u.y - (p.y - a.y) * u.x}; }
};

/** Whether one of this road's own triangles: its two edges, and nothing between them. */
bool roadsOwn(const glm::vec2* q, float half) {
  return std::all_of(q, q + 3, [&](const glm::vec2& p) { return std::abs(std::abs(p.y) - half) < 0.1f; });
}
/** Whether one of its kerbs', pavements' or painted lines': laid square to it, from one of the lines streets.ts lays them by. */
bool streetsOwn(const glm::vec2* q, float half) {
  bool from = false, square = false;
  for (int e = 0; e < 3; e++) {
    const float o = std::abs(q[e].y);
    if (o > half + PAVEMENT + 0.1f || (o > 0.12f && o < half - 0.5f)) return false;
    from |= o < 0.12f || o < half + KERB + 0.03f;
    const glm::vec2 d = q[(e + 1) % 3] - q[e];
    const float l = glm::length(d);
    square |= l > 0.3f && std::min(std::abs(d.x), std::abs(d.y)) < 0.01f + 0.02f * l;  // (a pack's points are good to 5 mm)
  }
  return from && square;
}

/** Each triangle that `is` made nothing of: what's drawn of the mesh from where (its ranges) stays as it was. */
template <class Is>
void drop(Geometry& g, const Is& is) {
  const size_t corners = g.i.empty() ? g.v.size() : g.i.size();
  for (size_t k = 0; k + 2 < corners; k += 3) {
    glm::vec3 p[3];
    for (size_t e = 0; e < 3; e++) {
      const Vertex& v = g.v[g.i.empty() ? k + e : g.i[k + e]];
      p[e] = glm::vec3(v.x, v.y, v.z);
    }
    if (!is(p)) continue;
    if (g.i.empty()) g.v[k + 1] = g.v[k + 2] = g.v[k];
    else g.i[k + 1] = g.i[k + 2] = g.i[k];
  }
}
}  // namespace

void dropWays(Geometry& g, const glm::vec3& at, const Underpass& p, bool street) {
  for (const Underpass::Way& way : p.ways) {
    // (from where the mesh stands: this far from the world's middle a float's only good to 8 mm)
    const glm::vec2 here(at.x, at.z);
    const Line line(way.from - here, way.to - here);
    drop(g, [&](const glm::vec3* c) {
      glm::vec2 q[3];
      for (int e = 0; e < 3; e++) {
        q[e] = line.of({c[e].x, c[e].z});
        if (q[e].x < -0.3f || q[e].x > line.length + 0.3f) return false;
      }
      return street ? streetsOwn(q, way.width / 2) : roadsOwn(q, way.width / 2);
    });
  }
}

void openMouths(Geometry& g, const glm::vec3& at, const Underpass& p) {
  const glm::vec3 from = p.from - at, to = p.to - at;
  const Line line({from.x, from.z}, {to.x, to.z});
  drop(g, [&](const glm::vec3* c) {
    const glm::vec3 lo = glm::min(glm::min(c[0], c[1]), c[2]), hi = glm::max(glm::max(c[0], c[1]), c[2]), mid = (c[0] + c[1] + c[2]) / 3.f;
    if (hi.x - lo.x > COARSE || hi.z - lo.z > COARSE) return false;
    const glm::vec2 q = line.of({mid.x, mid.z});
    if (q.x < 0 || q.x > line.length || std::abs(q.y) >= p.half || std::min(q.x, line.length - q.x) > DEEP) return false;
    return lo.y < glm::mix(from.y, to.y, q.x / line.length) + p.headroom + OVER;
  });
}
