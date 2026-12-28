// The distant ground by the sea between two worlds, as native draws it and as you stand on it (ports/core/src/distant.h).
#include "../src/distant.h"

#include <cmath>
#include <cstdio>
#include <map>
#include <random>

static int failed = 0;
static void check(bool ok, const char* what) {
  if (!ok) failed++, std::printf("FAILED: %s\n", what);
}

/** Land down to z = 36352, and the sea south of it. */
static std::vector<int> rows() {
  std::vector<int> out;
  for (int tz = 100; tz <= 141; tz++) out.insert(out.end(), {tz, 380, 1000});
  return out;
}
static const Land SEA(rows(), 256);
static const ShoreColours PAINT{{1, 1, 0}, {0.6f, 0.5f, 0.4f}, {0.2f, 0.2f, 0.2f}, {0, 0.5f, 0}};
static float hill(float x, float z) { return 120 + 25 * std::sin(x / 700) * std::cos(z / 900); }

/** A piece of distant ground as it's loaded: 100 m apart, `n` points a side, its corner at (x, z), let down in the sea;
 * and its coarser version, every second point. */
static Geometry piece(float x, float z, int n, std::vector<float>& before) {
  Geometry g;
  before.clear();
  for (int j = 0; j < n; j++)
    for (int i = 0; i < n; i++) {
      const float h = hill(x + i * 100, z + j * 100);
      before.push_back(h);
      g.v.push_back({i * 100.f, channelBed(h, x + i * 100, z + j * 100, SEA), j * 100.f, 0, 1, 0, 0, 1, 0, 0});
    }
  for (int step : {1, 2}) {
    const int from = int(g.i.size());
    for (int j = 0; j + step < n; j += step)
      for (int i = 0; i + step < n; i += step) {
        const uint32_t a = j * n + i, b = a + step, c = a + step * n, d = c + step;
        g.i.insert(g.i.end(), {a, d, b, a, c, d});
      }
    if (step == 2) g.lods.emplace_back(from, int(g.i.size()) - from);
  }
  g.gridStep = 100;
  return g;
}
/** The height of what's drawn at (x, z) metres from the piece's corner: each triangle looked at. */
static float drawn(const Geometry& g, float x, float z) {
  float top = NAN;
  for (int k = g.lods[0].first; k < g.lods[0].first + g.lods[0].second; k += 3) {
    const Vertex &a = g.v[g.i[k]], &b = g.v[g.i[k + 1]], &c = g.v[g.i[k + 2]];
    const float area = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
    const float u = ((x - a.x) * (c.z - a.z) - (z - a.z) * (c.x - a.x)) / area, v = ((b.x - a.x) * (z - a.z) - (b.z - a.z) * (x - a.x)) / area;
    if (u < -1e-4f || v < -1e-4f || u + v > 1.0001f) continue;
    const float y = a.y + u * (b.y - a.y) + v * (c.y - a.y);
    if (std::isnan(top) || y > top) top = y;
  }
  return top;
}

int main() {
  // where the land runs out and no world has distant ground: made from the land's own edge
  {
    const auto edge = [](const Land::Near& n) { return 60 + 20 * std::sin(float(n.x) / 400); };
    DistantHeights own;  // (a world's, west of x = 102000: a plain 90 m up)
    own.add(41, 98000, 34000, 100, std::vector<float>(41 * 41, 90.f));
    own.add(41, 98000, 38000, 100, std::vector<float>(41 * 41, 90.f));
    const std::vector<MadeGround> made = groundPast(SEA, own, edge);
    DistantHeights all = own;
    for (const MadeGround& m : made) all.add(MadeGround::N, m.x0, m.z0, MadeGround::STEP, m.heights);
    bool everywhere = true;
    for (float z = 36360; z < 36352 + 3200; z += 170)
      for (float x = 97300 - 3000; x < 256256 + 3000; x += 1700) everywhere &= !std::isnan(all.at(x, z));
    check(everywhere, "there's ground all along the land's edge");
    check(!made.empty() && std::isnan(all.at(120000, 36352 + 9000)), "and none out at sea");
    float off = 0, seam = 0;
    for (float x = 110080; x < 150000; x += 128) off = std::max(off, std::fabs(all.at(x, 36352) - (60 + 20 * std::sin(x / 400))));
    for (float z = 36480; z < 39500; z += 128) seam = std::max(seam, std::fabs(all.at(102016, z) - 90));
    check(off < 0.5f, "it meets the land's edge at the height it has there");
    check(seam < 1, "and the ground that is there, with no step");
  }
  // the distant ground's own heights, for the maps
  {
    DistantHeights own;
    check(std::isnan(own.at(0, 0)), "none anywhere without any");
    own.add(3, 100, 200, 50, {0, 10, 20, 0, 10, 20, 0, 10, 20});
    own.add(3, 200, 200, 50, {20, 20, 20, 20, 20, 20, 20, 20, 20});
    own.add(5, 100, 200, 25, std::vector<float>(25, 5));  // (another world's, over the first)
    check(std::fabs(own.at(175, 233) - 15) < 1e-3f, "between its points");
    check(std::fabs(own.at(110, 210) - 5) < 1e-3f, "where two lie over each other, the higher");
    check(std::fabs(own.at(260, 250) - 20) < 1e-3f, "the next piece");
    check(std::isnan(own.at(99, 250)) && std::isnan(own.at(301, 250)) && std::isnan(own.at(150, 199)) && std::isnan(own.at(150, 301)), "none off it");
  }
  const int N = 17;
  const float X = 130000, Z = 36000;
  std::vector<float> h1, h2, h3;
  Geometry a = piece(X, Z, N, h1), b = piece(X + 1600, Z, N, h2), c = piece(X, 10000, N, h3);
  const size_t plain = c.v.size();
  const DistantPiece pa = layDistant(a, {X, 0, Z}, h1, {SEA}, PAINT), pb = layDistant(b, {X + 1600, 0, Z}, h2, {SEA}, PAINT);
  const DistantPiece pc = layDistant(c, {X, 0, 10000}, h3, {SEA}, PAINT);
  check(a.v.size() > size_t(N * N), "the shore's cut finer");
  check(c.v.size() == plain && c.lods[0].second == 6 * 64, "ground away from it isn't");

  std::mt19937 dice(7);
  std::uniform_real_distribution<float> any(0.5f, 1599.5f);
  float feet = 0, shape = 0;
  int holes = 0;
  for (int k = 0; k < 3000; k++) {
    const float x = any(dice), z = any(dice), y = drawn(a, x, z), on = pa.at(X + x, Z + z);
    if (std::isnan(y) || std::isnan(on)) holes++;
    else feet = std::max(feet, std::fabs(on - y));
    if (!std::isnan(y)) shape += std::fabs(y - channelBed(hill(X + x, Z + z), X + x, Z + z, SEA)) / 3000;
  }
  check(holes == 0, "no holes in it, drawn or stood on");
  check(feet < 0.02f, "your feet are where it's drawn");
  check(shape < 1.2f, "it has the coast's own shape");
  check(std::fabs(pc.at(X + 333, 10444) - drawn(c, 333, 444)) < 0.02f, "and inland");
  check(std::isnan(pa.at(X - 5, Z + 50)) && std::isnan(pa.at(X + 50, Z + 1605)), "nothing past its edges");

  // the two pieces' shared edge, from either side: no gap
  float gap = 0;
  for (float z = 1; z < 1600; z += 3.7f) gap = std::max(gap, std::fabs(drawn(a, 1600, z) - drawn(b, 0, z)));
  check(gap < 0.02f, "no gap between two pieces");

  // every triangle faces up, and what's low and flat by the water is sand
  int down = 0, sand = 0, low = 0;
  for (int k = a.lods[0].first; k < a.lods[0].first + a.lods[0].second; k += 3) {
    const Vertex &p = a.v[a.i[k]], &q = a.v[a.i[k + 1]], &r = a.v[a.i[k + 2]];
    if ((q.z - p.z) * (r.x - p.x) - (q.x - p.x) * (r.z - p.z) <= 0) down++;
  }
  for (size_t k = N * N; k < a.v.size(); k++)
    if (a.v[k].y > 0 && a.v[k].y < 2 && a.v[k].ny > 0.98f) low++, sand += a.v[k].r > 0.9f && a.v[k].g > 0.9f;
  check(down == 0, "all of it faces up");
  check(low > 0 && sand == low, "beaches are sand");
  if (!failed) std::printf("distant ground: all as it should be (%zu points in a piece, of %d)\n", a.v.size(), N * N);
  return failed ? 1 : 0;
}
