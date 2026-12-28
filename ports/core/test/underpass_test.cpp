// A road under a junction, on a map baked with it laid over the top (ports/core/src/underpass.h).
#include "../src/underpass.h"
#include "../src/render.h"

#include <cmath>
#include <cstdio>
#include <functional>
#include <vector>

static int failed = 0;
static void check(bool ok, const char* what) {
  if (!ok) failed++, std::printf("FAILED: %s\n", what);
}
/** The triangles there's anything of. */
static int left(const Geometry& g) {
  int n = 0;
  const size_t c = g.i.empty() ? g.v.size() : g.i.size();
  for (size_t k = 0; k + 2 < c; k += 3) {
    auto at = [&](size_t q) { const Vertex& v = g.v[g.i.empty() ? q : g.i[q]]; return glm::vec3(v.x, v.y, v.z); };
    if (glm::length(glm::cross(at(k + 1) - at(k), at(k + 2) - at(k))) > 1e-6f) n++;
  }
  return n;
}

int main() {
  // 100 m of it, going north-east, far from the world's middle; two ways, 9 m between their middles; the junction 5 m over it
  const glm::vec3 at(129280, 0, 13696);
  const glm::vec2 from(150, 160), u = glm::normalize(glm::vec2(0.43f, -0.9f)), v(u.y, -u.x);
  const float TOP = 64;
  auto world = [&](float along, float across) { return from + u * along + v * across; };
  Underpass p;
  p.from = {at.x + from.x, 56, at.z + from.y};
  const glm::vec2 end = world(100, 0);
  p.to = {at.x + end.x, 58, at.z + end.y};
  p.half = 8.2f, p.headroom = 4.6f;
  for (float c : {-4.5f, 4.5f}) {
    const glm::vec2 a = world(0, c), b = world(100, c);
    p.ways.push_back({glm::vec2(at.x + a.x, at.z + a.y), glm::vec2(at.x + b.x, at.z + b.y), 6.5f});
  }
  auto put = [&](Geometry& g, glm::vec2 q, float y) { Vertex w{}; w.x = q.x, w.y = y, w.z = q.y, w.ny = 1; g.v.push_back(w); };
  auto strip = [&](Geometry& g, const std::function<glm::vec2(float, float)>& where, float length, float a, float b) {
    const uint32_t base = uint32_t(g.v.size());
    const int n = int(length / 2);
    for (int k = 0; k <= n; k++) put(g, where(2.f * k, a), TOP), put(g, where(2.f * k, b), TOP);
    for (int k = 0; k < n; k++) for (uint32_t c : {0, 1, 2, 2, 1, 3}) g.i.push_back(base + 2 * uint32_t(k) + c);
  };

  // the ways themselves are taken off the junction
  Geometry own;
  for (float c : {-4.5f, 4.5f}) strip(own, [&](float s, float o) { return world(s, c + o); }, 100, -3.25f, 3.25f);
  check(left(own) == 200, "two ways laid over the top");
  dropWays(own, at, p, false);
  check(left(own) == 0, "none of either's left there");

  // what crosses over it stays, whichever way it goes, and so does the road up to each mouth and beside it
  Geometry others;
  for (float turn : {0.3f, 0.9f, 1.57f, 2.4f})
    strip(others, [&](float s, float o) { const glm::vec2 d = u * std::cos(turn) + v * std::sin(turn), m = world(50, 0); return m + d * (s - 30) + glm::vec2(d.y, -d.x) * o; }, 60, -3, 3);
  strip(others, [&](float s, float o) { return world(s - 60, 4.5f + o); }, 60, -3.25f, 3.25f);
  strip(others, [&](float s, float o) { return world(s, 12 + o); }, 100, -3.25f, 3.25f);
  const int before = left(others);
  dropWays(others, at, p, false);
  check(left(others) == before, "the roads over it and up to it are as they were");

  // its kerbs, pavements and painted lines go with it (loose triangles), and the crossing roads' own stay
  auto quads = [&](const std::function<glm::vec2(float, float)>& where, float length, const std::vector<std::pair<float, float>>& bands) {
    Geometry g;
    for (auto [a, b] : bands)
      for (float s = 0; s + 2 <= length; s += 2) {
        const glm::vec2 q[4] = {where(s, a), where(s + 2, a), where(s + 2, b), where(s, b)};
        for (int c : {0, 1, 2, 0, 2, 3}) put(g, q[c], TOP);
      }
    return g;
  };
  const std::vector<std::pair<float, float>> street = {{-0.05f, 0.05f}, {2.97f, 3.09f}, {3.25f, 3.38f}, {3.38f, 5.05f}, {-3.38f, -3.25f}, {-4.9f, -3.38f}};
  Geometry kerbs = quads([&](float s, float o) { return world(s, 4.5f + o); }, 100, street);
  const int all = left(kerbs);
  dropWays(kerbs, at, p, true);
  check(all == 600 && left(kerbs) == 0, "its kerbs, pavements and lines are gone too");
  int kept = 0, had = 0;
  for (float turn : {0.3f, 0.9f, 1.2f, 2.4f}) {
    Geometry g = quads([&](float s, float o) { const glm::vec2 d = u * std::cos(turn) + v * std::sin(turn), m = world(50, 0); return m + d * (s - 30) + glm::vec2(d.y, -d.x) * o; }, 60, street);
    had += left(g);
    dropWays(g, at, p, true);
    kept += left(g);
  }
  check(kept == had, "and nobody else's");

  // the ground: open at each mouth between the walls, whole on top, and up at the sides
  Geometry ground;
  auto height = [&](float along, float across) {
    if (std::abs(across) > 9) return TOP;
    const float in = std::min(along, 100 - along), floor = 56 + 2 * std::clamp(along / 100, 0.f, 1.f);
    return glm::mix(floor, TOP, std::clamp(in / 10, 0.f, 1.f));
  };
  const int N = 129;
  for (int j = 0; j < N; j++) for (int i = 0; i < N; i++) {
    const glm::vec2 q(100 + i * 2.f, 20 + j * 2.f), d = q - from;
    put(ground, q, height(glm::dot(d, u), glm::dot(d, v)));
  }
  for (int j = 0; j + 1 < N; j++) for (int i = 0; i + 1 < N; i++) {
    const uint32_t a = uint32_t(j * N + i);
    for (uint32_t c : {a, a + N, a + 1, a + 1, a + N, a + N + 1}) ground.i.push_back(c);
  }
  const Geometry was = ground;
  openMouths(ground, at, p);
  check(ground.v.size() == was.v.size() && ground.i.size() == was.i.size(), "what's drawn of it from where is as it was");
  int shut = 0, holes = 0, opened = 0;
  for (size_t k = 0; k < was.i.size(); k += 3) {
    glm::vec3 m(0);
    float low = 1e9f;
    for (int e = 0; e < 3; e++) { const Vertex& w = was.v[was.i[k + size_t(e)]]; m += glm::vec3(w.x, w.y, w.z) / 3.f, low = std::min(low, w.y); }
    const bool gone = ground.i[k] == ground.i[k + 1] && ground.i[k] == ground.i[k + 2];
    const glm::vec2 d = glm::vec2(m.x, m.z) - from;
    const float along = glm::dot(d, u), across = glm::dot(d, v), floor = 56 + 2 * along / 100;
    opened += gone;
    if (along > 0.1f && along < 99.9f && std::abs(across) < 8.1f && low < floor + 4.6f && !gone) shut++;
    if (gone && (along < 0 || along > 100 || std::abs(across) > 8.2f || (along > 12 && along < 88) || low > floor + 5.21f)) holes++;
  }
  check(opened > 40, "each mouth's open");
  check(shut == 0, "with nothing left standing in it");
  check(holes == 0, "and nowhere else is");

  // a tile it's nowhere near is left alone, quickly; and with no underpasses there's nothing to do
  Geometry far = was;
  openMouths(far, at + glm::vec3(5000, 0, 0), p);
  dropWays(far, at + glm::vec3(5000, 0, 0), p, false);
  check(far.i == was.i, "elsewhere's as it was");
  std::printf(failed ? "underpass: %d failed\n" : "underpass: all good\n", failed);
  return failed ? 1 : 0;
}
