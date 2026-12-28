#include "underpass.h"
#include "render.h"

#include <algorithm>
#include <cmath>

namespace {
constexpr float DEEP = 12;    // how far in from a mouth the ground's still coming up to the junction (m)
constexpr float OVER = 0.6f;  // the lid stands this far over the headroom (underpass.ts)
constexpr float APPROACH = 20, EASE = 0.05f;  // how far out the way in's brought down to the floor, and how much it may rise a metre (underpass.ts)
constexpr float INTO_WALL = 0.25f;  // where the banks beside it end: inside its walls, half a metre thick
constexpr float UNDER_ROAD = 0.1f;  // how far the ground's kept under the road that's laid on it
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

/** Each triangle as `as` leaves it (its three corners its to move), or made nothing of where that says no:
 * what's drawn of the mesh from where (its ranges) stays as it was. */
template <class As>
void reshape(Geometry& g, const As& as) {
  const size_t corners = g.i.empty() ? g.v.size() : g.i.size();
  for (size_t k = 0; k + 2 < corners; k += 3) {
    glm::vec3 p[3];
    for (size_t e = 0; e < 3; e++) {
      const Vertex& v = g.v[g.i.empty() ? k + e : g.i[k + e]];
      p[e] = glm::vec3(v.x, v.y, v.z);
    }
    const glm::vec3 was[3] = {p[0], p[1], p[2]};
    if (!as(p)) {
      if (g.i.empty()) g.v[k + 1] = g.v[k + 2] = g.v[k];
      else g.i[k + 1] = g.i[k + 2] = g.i[k];
      continue;
    }
    for (size_t e = 0; e < 3; e++) {
      if (p[e] == was[e]) continue;
      if (g.i.empty()) {
        g.v[k + e].x = p[e].x, g.v[k + e].y = p[e].y, g.v[k + e].z = p[e].z;
        continue;
      }
      // (a corner of its own: the triangles beside it keep theirs)
      Vertex own = g.v[g.i[k + e]];
      own.x = p[e].x, own.y = p[e].y, own.z = p[e].z;
      g.i[k + e] = uint32_t(g.v.size());
      g.v.push_back(own);
    }
  }
}
template <class Is>
void drop(Geometry& g, const Is& is) {
  reshape(g, [&](const glm::vec3* p) { return !is(p); });
}

/** The way through, from where a mesh stands. */
struct Through {
  Line line;
  float from, to, half, headroom;
  Through(const Underpass& p, const glm::vec3& at)
      : line({p.from.x - at.x, p.from.z - at.z}, {p.to.x - at.x, p.to.z - at.z}), from(p.from.y - at.y), to(p.to.y - at.y), half(p.half), headroom(p.headroom) {}
  float floor(float along) const { return glm::mix(from, to, std::clamp(along / line.length, 0.f, 1.f)); }
  float lid(float along) const { return floor(along) + headroom + OVER; }
  /** How far out of the nearer mouth it is; less than nothing inside. */
  float out(const glm::vec2& q) const { return std::max(-q.x, q.x - line.length); }
  bool between(const glm::vec2& q) const { return std::abs(q.y) <= half; }
  bool wayIn(const glm::vec2& q) const { return between(q) && out(q) > 0 && out(q) < APPROACH; }
  /** The highest the way in may be there. */
  float most(const glm::vec2& q) const { return floor(q.x) + EASE * std::max(out(q), 0.f); }
};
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

void layOver(Geometry& g, const glm::vec3& at, const Underpass& p, bool street) {
  const Through way(p, at);
  const float lift = street ? 0.07f : 0.04f;  // (off the tunnel's own road, and the paint off the tarmac)
  reshape(g, [&](glm::vec3* c) {
    glm::vec2 q[3];
    bool in = false, low = false;  // whether it comes in from the cutting, and whether any of it's in the way
    for (int e = 0; e < 3; e++) {
      q[e] = way.line.of({c[e].x, c[e].z});
      if (!way.between(q[e]) || way.out(q[e]) >= APPROACH) continue;
      in |= way.out(q[e]) > 0;
      low |= c[e].y < (way.out(q[e]) > 0 ? way.floor(q[e].x) + way.headroom : way.lid(q[e].x) + lift);
    }
    if (!low) return true;
    // (down the bank beside it from there: it'd slant through the wall, so it ends in it as the bank does)
    bool bank = false;
    for (int e = 0; e < 3; e++) bank |= !in && !way.between(q[e]) && way.out(q[e]) <= 0 && c[e].y < way.lid(q[e].x) - 0.3f;
    for (int e = 0; e < 3; e++) {
      if (!way.between(q[e]) || way.out(q[e]) >= APPROACH) continue;
      if (bank) {
        const float side = q[0].y + q[1].y + q[2].y, by = std::copysign(way.half + INTO_WALL, side) - q[e].y;
        c[e].x += way.line.u.y * by, c[e].z -= way.line.u.x * by;
        continue;
      }
      c[e].y = in ? std::min(c[e].y, way.most(q[e]) + lift) : std::max(c[e].y, way.lid(q[e].x) + lift);
    }
    return true;
  });
}

void openMouths(Geometry& g, const glm::vec3& at, const Underpass& p) {
  const Through way(p, at);
  reshape(g, [&](glm::vec3* c) {
    const glm::vec3 lo = glm::min(glm::min(c[0], c[1]), c[2]), hi = glm::max(glm::max(c[0], c[1]), c[2]), mid = (c[0] + c[1] + c[2]) / 3.f;
    if (hi.x - lo.x > COARSE || hi.z - lo.z > COARSE) return true;
    const glm::vec2 m = way.line.of({mid.x, mid.z});
    // (further in than the lid, all there is under the ceiling's a tile's skirt)
    const bool low = lo.y < (way.out(m) >= -DEEP ? way.lid(m.x) : way.floor(m.x) + way.headroom);
    if (low && way.between(m) && way.out(m) <= 0) return false;
    for (int e = 0; e < 3; e++) {
      const glm::vec2 q = way.line.of({c[e].x, c[e].z});
      // (its last corners are just inside, under the tunnel's own floor)
      if (low && !way.between(m) && way.between(q) && way.out(q) <= 0) {
        const float by = std::copysign(way.half + INTO_WALL, m.y) - q.y;
        c[e].x += way.line.u.y * by, c[e].z -= way.line.u.x * by;
        continue;
      }
      if (way.wayIn(q) || (way.between(m) && way.between(q) && way.out(q) <= 0 && way.out(m) > 0)) c[e].y = std::min(c[e].y, way.most(q) - UNDER_ROAD);
    }
    return true;
  });
}
