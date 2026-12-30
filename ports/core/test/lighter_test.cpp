// Someone's body with fewer triangles, for a console (ports/core/src/lighter.h).
#include "../src/lighter.h"

#include <cmath>
#include <cstdio>
#include <map>
#include <set>

static int failed = 0;
static void check(bool ok, const char* what) {
  if (!ok) failed++, std::printf("FAILED: %s\n", what);
}

/** A ball 0.2 m across, closed but for a seam down one side where two points share each place; `open`: cut off at the bottom. */
static Geometry ball(int n, bool open) {
  Geometry g;
  const int rows = open ? n * 3 / 4 : n;
  for (int j = 0; j <= rows; j++)
    for (int i = 0; i <= n; i++) {
      const float a = float(i % n) / float(n) * 6.2831853f, b = float(j) / float(n) * 3.1415927f;
      Vertex v{};
      v.nx = std::sin(b) * std::cos(a), v.ny = std::cos(b), v.nz = std::sin(b) * std::sin(a);
      v.x = v.nx * 0.1f, v.y = v.ny * 0.1f, v.z = v.nz * 0.1f;
      v.r = i == n ? 1.f : 0.f;  // (the seam: not the colour of the point it's on)
      g.v.push_back(v);
    }
  for (int j = 0; j < rows; j++)
    for (int i = 0; i < n; i++) {
      const uint32_t a = uint32_t(j * (n + 1) + i), b = a + 1, c = a + uint32_t(n) + 1, d = c + 1;
      if (j) g.i.insert(g.i.end(), {a, b, d});
      if (j < n - 1) g.i.insert(g.i.end(), {a, d, c});
    }
  return g;
}

/** The edges with a triangle on one side only, points in the one place taken as one. */
static int loose(const Geometry& g) {
  std::map<std::tuple<int, int, int>, int> places;
  std::vector<int> of;
  for (const Vertex& v : g.v) of.push_back(places.emplace(std::make_tuple(int(std::lround(v.x * 5e4f)), int(std::lround(v.y * 5e4f)), int(std::lround(v.z * 5e4f))), int(places.size())).first->second);
  std::map<std::pair<int, int>, int> sides;
  for (size_t k = 0; k < g.i.size(); k += 3)
    for (size_t e = 0; e < 3; e++) {
      const int a = of[g.i[k + e]], b = of[g.i[k + (e + 1) % 3]];
      sides[{std::min(a, b), std::max(a, b)}]++;
    }
  int out = 0;
  for (const auto& [edge, n] : sides) out += n == 1;
  return out;
}

int main() {
  const Geometry was = ball(96, false);
  Geometry g = was;
  std::vector<uint8_t> bone;
  std::vector<float> share;
  for (size_t k = 0; k < g.v.size(); k++) {
    bone.insert(bone.end(), {uint8_t(k % 50), 1, 2, 3});
    share.insert(share.end(), {float(k), 0.5f, 0, 0});
  }
  const auto boneWas = bone;
  lighten(g, bone, share, [](float, float, float) { return 0.02f; });
  check(g.i.size() < was.i.size() / 4 && g.i.size() > 300, "a good deal fewer triangles, and still a ball");
  check(bone.size() == g.v.size() * 4 && share.size() == g.v.size() * 4, "as many bones as points");
  bool own = true, round = true;
  for (size_t k = 0; k < g.v.size(); k++) {
    const size_t from = size_t(share[k * 4]);  // (which it was)
    own &= from < was.v.size() && was.v[from].x == g.v[k].x && was.v[from].y == g.v[k].y && was.v[from].z == g.v[k].z && was.v[from].r == g.v[k].r && boneWas[from * 4] == bone[k * 4];
  }
  check(own, "every point's one there was, where it was, its bones its own");
  for (size_t k = 0; k < g.i.size(); k += 3) {
    const auto at = [&](size_t e) { const Vertex& v = g.v[g.i[k + e]]; return glm::vec3(v.x, v.y, v.z); };
    const glm::vec3 a = at(0), n = glm::cross(at(1) - a, at(2) - a);
    round &= glm::dot(n, a + at(1) + at(2)) != 0;
  }
  check(round, "no triangle's shut up to nothing");
  check(loose(was) == 0 && loose(g) == 0, "nothing's come open, down the seam or anywhere else");
  bool inner = false;
  for (const Vertex& v : g.v) inner |= v.r == 1.f;
  check(inner, "the seam's own colour is still there");

  // one with a hem: it stays where it was
  Geometry cut = ball(96, true);
  bone.clear(), share.clear();
  lighten(cut, bone, share, [](float, float, float) { return 0.02f; });
  float low = 1;
  for (const Vertex& v : cut.v) low = std::min(low, v.y);
  check(std::fabs(low - 0.1f * std::cos(3.1415927f * 0.75f)) < 1e-4f, "a hem's as low as it was");
  check(bone.empty() && share.empty(), "and what has no bones is given none");

  // how fine each part of someone is, by its name; what isn't someone's is left alone
  check(bool(finenessOf("head")) && bool(finenessOf("bodySkin")) && bool(finenessOf("bodyWoven")) && bool(finenessOf("crown")), "a person's parts");
  check(!finenessOf("body") && !finenessOf("seats") && !finenessOf(""), "not a car's");
  check(finenessOf("head")(0, 0.1f, -0.08f) < finenessOf("head")(0, 0.1f, 0.08f), "the face finer than the back of the head");

  if (!failed) std::printf("ok: a lighter body\n");
  return failed ? 1 : 0;
}
