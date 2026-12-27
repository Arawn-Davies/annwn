#include "dress.h"

#include <algorithm>
#include <cmath>

namespace {

// (src/world/skins.ts: SKIN_NAMES' numbers, and past the scans the materials worked out in the shader, MATTER)
enum Skin { STONE_SQUARED = 8, STONE_RUBBLE = 10, CONCRETE = 16, METAL = 17, FELT = 24, ASPHALT = 25, BALLAST = 60, SLEEPER = 61, WOOD_UP = 62, WOOD_ALONG = 63, HEDGE = 64, RAIL = 65, RUST = 66 };
constexpr float CARD = -1;  // (src/world/foliage.ts)

/** The number a vertex carries (skins.ts skinCode): its material, and how far up from the ground it is, metres. */
float code(int skin, float up) { return 2.0f + float(skin) * 128 + std::round(std::clamp((up + 3) / 0.15f, 0.0f, 127.0f)) + 0.5f; }

glm::vec3 at(const Vertex& v) { return {v.x, v.y, v.z}; }
glm::vec3 facing(const Vertex& v) { return {v.nx, v.ny, v.nz}; }
void put(Vertex& v, const glm::vec3& c, float k) { v.r = c.r, v.g = c.g, v.b = c.b, v.glow = k; }

void quad(Geometry& g, const glm::vec3& a, const glm::vec3& b, const glm::vec3& c, const glm::vec3& d, const glm::vec3& n, const glm::vec3& colour, float ka, float kb) {
  // (wound to face the way it's told; `ka` for a and b, `kb` for c and d)
  const uint32_t k = uint32_t(g.v.size());
  const glm::vec3 p[4] = {a, b, c, d};
  for (int i = 0; i < 4; i++) g.v.push_back({p[i].x, p[i].y, p[i].z, n.x, n.y, n.z, colour.r, colour.g, colour.b, i < 2 ? ka : kb});
  if (glm::dot(glm::cross(b - a, c - a), n) >= 0) g.i.insert(g.i.end(), {k, k + 1, k + 2, k, k + 2, k + 3});
  else g.i.insert(g.i.end(), {k, k + 2, k + 1, k, k + 3, k + 2});
}

bool same(const Vertex& a, const Vertex& b) { return std::abs(a.x - b.x) + std::abs(a.y - b.y) + std::abs(a.z - b.z) < 0.004f; }

/** The two triangles of a strip across the track, as trackMesh.ts lays them: left, right at one end; left, right at the other. */
bool strip(const Geometry& g, size_t i, glm::vec3 out[4]) {
  if (i + 6 > g.v.size() || !same(g.v[i + 3], g.v[i + 2]) || !same(g.v[i + 4], g.v[i + 1])) return false;
  out[0] = at(g.v[i]), out[1] = at(g.v[i + 2]), out[2] = at(g.v[i + 1]), out[3] = at(g.v[i + 5]);
  return true;
}

void ballast(Geometry& g) {
  const glm::vec3 stone = rgb(0x857d72);
  const size_t n = g.v.size();
  // up to just under the sleepers' tops, with a shoulder each side down into the ground: it lay under the grass
  for (size_t i = 0; i < n; i++) g.v[i].y += 0.105f, put(g.v[i], stone, code(BALLAST, 0));
  for (size_t i = 0; i + 6 <= n;) {
    glm::vec3 q[4];
    if (!strip(g, i, q)) {
      i += 3;
      continue;
    }
    for (int side = 0; side < 2; side++) {
      const glm::vec3 a = q[side], b = q[side + 2], across = side ? q[1] - q[0] : q[0] - q[1];
      const glm::vec3 out = glm::normalize(glm::vec3(across.x, 0, across.z)) * 0.72f - glm::vec3(0, 0.46f, 0);
      quad(g, a, b, b + out, a + out, glm::normalize(glm::vec3(-out.y * out.x, 0.52f, -out.y * out.z)), stone * 0.9f, code(BALLAST, 0), code(BALLAST, 0));
    }
    i += 6;
  }
}

void rails(Geometry& g) {
  const glm::vec3 worn = rgb(0xaeb2b5), rust = rgb(0x5b4434);
  const size_t n = g.v.size();
  for (size_t i = 0; i < n; i++) put(g.v[i], worn, code(RAIL, 0));
  for (size_t i = 0; i + 6 <= n;) {
    glm::vec3 q[4];
    if (!strip(g, i, q)) {
      i += 3;
      continue;
    }
    for (int side = 0; side < 2; side++) {
      const glm::vec3 a = q[side], b = q[side + 2], across = side ? q[1] - q[0] : q[0] - q[1], out = glm::normalize(glm::vec3(across.x, 0, across.z));
      const glm::vec3 foot = out * 0.035f - glm::vec3(0, 0.12f, 0);
      quad(g, a, b, b + foot, a + foot, glm::normalize(out + glm::vec3(0, 0.3f, 0)), rust, code(RUST, 0), code(RUST, 0));
    }
    i += 6;
  }
}

/** The top of a slab as three.js's box has it: its far end's corners, then its near end's (left, right each). */
struct Top {
  size_t first;
  glm::vec3 far[2], near[2];
  bool joinedFar = false, joinedNear = false;
};

void platforms(Geometry& g) {
  const glm::vec3 paving = rgb(0x85827c), wall = rgb(0x84796a), coping = rgb(0xb7b1a4), line = rgb(0xe9e4d2);
  const size_t n = g.v.size();
  std::vector<Top> tops;
  for (size_t i = 0; i + 6 <= n; i += 3) {
    if (g.v[i].ny < 0.6f || !same(g.v[i + 3], g.v[i + 1]) || !same(g.v[i + 5], g.v[i + 2]) || g.v[i + 3].ny < 0.6f) continue;
    tops.push_back({i, {at(g.v[i]), at(g.v[i + 2])}, {at(g.v[i + 1]), at(g.v[i + 4])}});
    i += 3;
  }
  // each slab was laid level at its own middle's height, a step from one to the next: bring their ends together
  const auto raise = [&](Top& t, bool farEnd, float by) {
    for (glm::vec3& corner : farEnd ? t.far : t.near) {
      for (size_t i = t.first >= 12 ? t.first - 12 : 0; i < std::min(n, t.first + 24); i++)
        if (std::abs(g.v[i].x - corner.x) + std::abs(g.v[i].z - corner.z) < 0.01f && std::abs(g.v[i].y - corner.y) < 0.01f) g.v[i].y += by;
      corner.y += by;
    }
  };
  const auto slide = [&](Top& t, bool farEnd, const glm::vec3& by) {
    for (glm::vec3& corner : farEnd ? t.far : t.near) {
      for (size_t i = t.first >= 12 ? t.first - 12 : 0; i < std::min(n, t.first + 24); i++)
        if (std::abs(g.v[i].x - corner.x) + std::abs(g.v[i].z - corner.z) < 0.01f) g.v[i].x += by.x, g.v[i].z += by.z;
      corner += by;
    }
  };
  const auto middle = [](const Top& t, bool farEnd) { return farEnd ? (t.far[0] + t.far[1]) * 0.5f : (t.near[0] + t.near[1]) * 0.5f; };
  for (size_t a = 0; a < tops.size(); a++)
    for (size_t b = 0; b < tops.size(); b++) {
      if (a == b) continue;
      const glm::vec3 p = middle(tops[a], true), q = middle(tops[b], false);
      const float step = q.y - p.y;
      if (std::hypot(p.x - q.x, p.z - q.z) > 1.7f || std::abs(step) > 0.5f) continue;
      tops[a].joinedFar = tops[b].joinedNear = true;
      raise(tops[a], true, step / 2);
      raise(tops[b], false, -step / 2);
      // (in line, they meet there; round a bend they lap, the one a little under the other)
      const glm::vec3 da = glm::normalize(p - middle(tops[a], false)), db = glm::normalize(middle(tops[b], true) - q);
      if (glm::dot(da, db) > 0.9995f && glm::dot(p - q, da) > 0) {
        const glm::vec3 lap = (p - q) * 0.5f;
        slide(tops[a], true, -glm::vec3(lap.x, 0, lap.z));
        slide(tops[b], false, glm::vec3(lap.x, 0, lap.z));
      } else raise(tops[b], false, -0.02f);
    }
  for (size_t i = 0; i < n; i++) {
    const bool top = g.v[i].ny > 0.55f;
    // (a wall's foot is a metre under its top)
    float up = 0;
    if (!top)
      for (size_t j = i / 3 * 3; j < i / 3 * 3 + 3; j++) up = std::max(up, g.v[i].y - g.v[j].y);
    put(g.v[i], top ? paving : wall, top ? code(ASPHALT, 0) : code(STONE_SQUARED, up));
  }
  const glm::vec3 up(0, 1, 0);
  for (const Top& t : tops) {
    const glm::vec3 across = glm::normalize(t.far[1] - t.far[0]);
    // the face at an end that meets the next: only its top edge can be seen, a hair's step, and as paving
    const glm::vec3 along = glm::normalize(middle(t, true) - middle(t, false));
    for (size_t i = t.first >= 12 ? t.first - 12 : 0; i < std::min(n, t.first + 24); i++) {
      const float k = glm::dot(facing(g.v[i]), along);
      if ((k > 0.9f && t.joinedFar) || (k < -0.9f && t.joinedNear)) g.v[i].nx = g.v[i].nz = 0, g.v[i].ny = 1, put(g.v[i], paving, code(ASPHALT, 0));
    }
    if (glm::length(t.far[1] - t.far[0]) < 1.6f || std::isnan(across.x)) continue;
    for (int side = 0; side < 2; side++) {
      const glm::vec3 in = side ? -across : across, a = t.far[side], b = t.near[side];
      const auto band = [&](float from, float to, float lift, const glm::vec3& c, float k) {
        const glm::vec3 l(0, lift, 0);
        quad(g, a + in * from + l, b + in * from + l, b + in * to + l, a + in * to + l, up, c, k, k);
      };
      band(-0.04f, 0.46f, 0.008f, coping, code(CONCRETE, 1));
      band(0.62f, 0.72f, 0.012f, line, code(CONCRETE, 1));
    }
  }
}

void bridges(Geometry& g) {
  const glm::vec3 deck = rgb(0x83817c), side = rgb(0xa39e92);
  for (Vertex& v : g.v) v.ny > 0.55f ? put(v, deck, code(ASPHALT, 0)) : put(v, side, code(CONCRETE, 3));
}

void walls(Geometry& g) {
  const glm::vec3 stone = rgb(0x918b7f);
  for (size_t i = 0; i + 2 < g.i.size(); i += 3) {
    float low = 1e9f;
    for (int j = 0; j < 3; j++) low = std::min(low, g.v[g.i[i + j]].y);
    for (int j = 0; j < 3; j++) {
      Vertex& v = g.v[g.i[i + j]];
      if (v.glow == 0) put(v, stone, code(STONE_RUBBLE, v.ny > 0.5f ? 1.2f : v.y - low));
    }
  }
}

void timber(Geometry& g, uint32_t hex) {
  const glm::vec3 wood = rgb(hex);
  for (size_t i = 0; i + 2 < g.i.size(); i += 3) {
    // its grain runs the way it's longest
    glm::vec3 longest(0);
    for (int j = 0; j < 3; j++) {
      const glm::vec3 e = at(g.v[g.i[i + j]]) - at(g.v[g.i[i + (j + 1) % 3]]);
      if (glm::dot(e, e) > glm::dot(longest, longest)) longest = e;
    }
    const float k = code(std::abs(longest.y) > std::hypot(longest.x, longest.z) ? WOOD_UP : WOOD_ALONG, 1);
    for (int j = 0; j < 3; j++) put(g.v[g.i[i + j]], wood, k);
  }
}

void hedges(Geometry& g) {
  const glm::vec3 green = rgb(0x42592f);
  for (Vertex& v : g.v) put(v, green * 0.75f, code(HEDGE, 1));
  // sprays of leaves over it, so it isn't a box
  const size_t n = g.i.size();
  uint32_t seed = 77;
  const auto random = [&] {
    seed = seed * 1664525u + 1013904223u;
    return float(seed >> 8) / 16777216.0f;
  };
  float owed = 0;
  for (size_t i = 0; i + 2 < n && g.v.size() < 60000; i += 3) {
    const glm::vec3 a = at(g.v[g.i[i]]), b = at(g.v[g.i[i + 1]]), c = at(g.v[g.i[i + 2]]), face = facing(g.v[g.i[i]]);
    if (face.y < -0.5f) continue;
    for (owed += glm::length(glm::cross(b - a, c - a)) / 2 * 3.2f; owed >= 1; owed -= 1) {
      float u = random(), w = random();
      if (u + w > 1) u = 1 - u, w = 1 - w;
      const glm::vec3 p = a + (b - a) * u + (c - a) * w;
      const glm::vec3 f = glm::normalize(face + glm::vec3(random() - 0.5f, random() * 0.6f, random() - 0.5f) * 1.1f);
      const glm::vec3 x = glm::normalize(glm::cross(std::abs(f.y) > 0.95f ? glm::vec3(1, 0, 0) : glm::vec3(0, 1, 0), f)), y = glm::cross(f, x);
      const float half = 0.3f + random() * 0.14f, lit = 0.62f + random() * 0.4f;
      const uint32_t k = uint32_t(g.v.size());
      const glm::vec3 shade = glm::normalize(face + glm::vec3(0, 0.45f, 0));
      const glm::vec3 centre = p + face * 0.05f + glm::vec3(0, half * 0.35f, 0);
      for (int j = 0; j < 4; j++) {
        const float s = j == 1 || j == 2 ? 1.f : -1.f, t = j > 1 ? 1.f : -1.f;
        const glm::vec3 q = centre + (x * s + y * t) * half;
        // (the shrub's spray, foliage.ts SPRAYS)
        g.v.push_back({q.x, q.y, q.z, shade.x, shade.y, shade.z, 0.5f + (s + 1) / 4, 0.5f + (1 - t) / 4, lit * (0.72f + 0.28f * t), CARD});
      }
      g.i.insert(g.i.end(), {k, k + 1, k + 2, k, k + 2, k + 3});
    }
  }
}

void box(Geometry& g, const glm::vec3& centre, const glm::vec3& size, const glm::vec3& colour, float k) {
  for (int axis = 0; axis < 3; axis++)
    for (const float s : {-1.f, 1.f}) {
      const int u = (axis + 1) % 3, v = (axis + 2) % 3;
      glm::vec3 n(0);
      n[axis] = s;
      const auto corner = [&](float p, float q) {
        glm::vec3 c = centre;
        c[axis] += s * size[axis] / 2, c[u] += p * size[u] / 2, c[v] += q * size[v] / 2;
        return c;
      };
      quad(g, corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1), n, colour, k, k);
    }
}

/** (dress.ts shelterShape: it was a plain box) */
void shelter(Geometry& g) {
  const glm::vec3 green = rgb(0x2f4a3a), pane = rgb(0x9fb4b4), wood = rgb(0x8a7256);
  const float paint = code(RUST, 1);
  g.v.clear(), g.i.clear();
  for (const float x : {-1.4f, 1.4f})
    for (const float z : {-0.6f, 0.6f}) box(g, {x, -0.1f, z}, {0.09f, 2.2f, 0.09f}, green, paint);
  box(g, {0, 1.06f, 0}, {3.3f, 0.14f, 1.7f}, green, paint);
  box(g, {0, 1.16f, 0}, {3.4f, 0.06f, 1.8f}, rgb(0x6f7271), code(FELT, 3));
  for (const float y : {-0.55f, 0.88f}) box(g, {0, y, 0}, {2.8f, 0.07f, 0.07f}, green, paint);
  for (const float x : {-0.7f, 0.f, 0.7f}) box(g, {x, 0.16f, 0}, {0.05f, 1.4f, 0.05f}, green, paint);
  box(g, {0, 0.16f, 0}, {2.8f, 1.4f, 0.02f}, pane, code(CONCRETE, 3));
  for (const float z : {-0.3f, 0.3f}) {
    box(g, {0, -0.74f, z}, {2.5f, 0.05f, 0.36f}, wood, code(WOOD_ALONG, 1));
    for (const float x : {-1.1f, 0.f, 1.1f}) box(g, {x, -0.98f, z}, {0.06f, 0.44f, 0.3f}, green, paint);
  }
}

}  // namespace

void dressCanopies(Geometry& walls, Geometry* roofs) {
  // as buildings.ts lays one: its edge, a panel 0.6 m deep a side, then four posts of four faces, each two triangles
  const glm::vec3 edge = rgb(0xb9bdb6), post = rgb(0x4a5a52), top = rgb(0x6f7271), under = rgb(0xc9c7bd);
  constexpr size_t QUAD = 6, POSTS = 16 * QUAD;
  const auto unpainted = [](const Vertex& v) { return v.glow < 2.0f + 128; };
  struct Panel {
    float low, high, wide;
  };
  const auto panel = [&](size_t q, Panel& p) {
    if (q + QUAD > walls.v.size()) return false;
    p = {1e9f, -1e9f, 0};
    for (size_t i = q; i < q + QUAD; i++) {
      const Vertex& v = walls.v[i];
      if (!unpainted(v) || std::abs(v.ny) > 0.1f || std::abs(v.nx - walls.v[q].nx) + std::abs(v.nz - walls.v[q].nz) > 0.02f) return false;
      p.low = std::min(p.low, v.y), p.high = std::max(p.high, v.y);
      p.wide = std::max(p.wide, std::hypot(v.x - walls.v[q].x, v.z - walls.v[q].z));
    }
    return true;
  };
  Panel p;
  for (size_t q = 0; q + QUAD <= walls.v.size();) {
    if (!panel(q, p) || std::abs(p.high - p.low - 0.6f) > 0.03f) {
      q += 3;
      continue;
    }
    const size_t first = q;
    const float bottom = p.low;
    glm::vec2 lo(1e9f), hi(-1e9f);
    float foot = 1e9f;
    for (; panel(q, p) && std::abs(p.low - bottom) < 0.03f && std::abs(p.high - p.low - 0.6f) < 0.03f; q += QUAD)
      for (size_t i = q; i < q + QUAD; i++) lo = glm::min(lo, glm::vec2(walls.v[i].x, walls.v[i].z)), hi = glm::max(hi, glm::vec2(walls.v[i].x, walls.v[i].z));
    const size_t posts = q;
    for (; q < posts + POSTS && panel(q, p) && std::abs(p.wide - 0.3f) < 0.04f && std::abs(p.high - bottom) < 0.03f; q += QUAD) foot = std::min(foot, p.low);
    if (q != posts + POSTS) {
      q = first + 3;
      continue;
    }
    // (its size by the box round its corners as they stand: near enough for how high it may be)
    float area = 0, round = 0;
    for (size_t i = first; i < posts; i += QUAD) {
      glm::vec2 a(walls.v[i].x, walls.v[i].z), b = a;
      for (size_t j = i; j < i + QUAD; j++)
        if (const glm::vec2 c(walls.v[j].x, walls.v[j].z); glm::length(c - a) > glm::length(b - a)) b = c;
      // (which way round it's laid: its normal is on the left or the right of the way it goes)
      const glm::vec2 out(walls.v[i].nx, walls.v[i].nz), mid = (a + b) * 0.5f - (lo + hi) * 0.5f;
      area += glm::dot(mid, out) * glm::length(b - a) / 2, round += glm::length(b - a);
    }
    const float stands = bottom - foot - 2.5f, drop = stands - std::clamp(stands, 3.5f, 3.5f + std::min(2.5f, 0.7f * std::abs(area) / std::max(1.0f, round)));  // (its posts go 2.5 m into the ground)
    if (roofs)
      for (Vertex& r : roofs->v) {
        if (!unpainted(r) || std::abs(r.ny) < 0.9f || r.x < lo.x - 0.03f || r.x > hi.x + 0.03f || r.z < lo.y - 0.03f || r.z > hi.y + 0.03f) continue;
        if (std::abs(r.y - bottom) > 0.03f && std::abs(r.y - bottom - 0.6f) > 0.03f) continue;
        r.y -= drop;
        r.ny > 0 ? put(r, top, code(FELT, 3)) : put(r, under, code(METAL, 3));
      }
    for (size_t i = first; i < q; i++) {
      Vertex& v = walls.v[i];
      if (v.y > bottom - 0.04f) v.y -= drop;
      i < posts ? put(v, edge, 2.5f) : put(v, post, code(RUST, 1));
    }
  }
}

bool dress(Geometry& g, const std::string& name, uint32_t hex) {
  if (g.v.empty()) return false;
  for (const Vertex& v : g.v)
    if (v.glow != 0) return false;  // (its materials baked with it)
  const auto is = [&](const char* start) { return name.rfind(start, 0) == 0; };
  if (name == "railway" && hex == 0x6f6a62) ballast(g);
  else if (name == "railway" && hex == 0x8c8f93) rails(g);
  else if (name == "platforms") platforms(g);
  else if (name == "bridges") bridges(g);
  else if (is("barriers:wall:")) walls(g);
  else if (is("barriers:hedge:")) hedges(g);
  else if (is("barriers:fence:") || is("barriers:barbed:")) timber(g, 0x7d6a54);
  else if (name.empty() && hex == 0x4a3a2c) {
    for (Vertex& v : g.v) put(v, rgb(0x665748), code(SLEEPER, 1));  // (the sleepers)
  } else if (name.empty() && hex == 0x2f4a3a && g.v.size() == 24) {
    shelter(g);
  } else return false;
  return true;
}
