// A big piece of ground cut into blocks, so only those in view are drawn (ports/core/src/blocks.h).
#include "../src/blocks.h"

#include <algorithm>
#include <array>
#include <cstdio>

static int failed = 0;
static void check(bool ok, const char* what) {
  if (!ok) failed++, std::printf("FAILED: %s\n", what);
}

/** Ground of `n` by `n` squares, 2 m each, and a version of it by every second point after it. */
static Geometry ground(int n) {
  Geometry g;
  for (int j = 0; j <= n; j++)
    for (int i = 0; i <= n; i++) {
      Vertex v{};
      v.x = float(i) * 2, v.y = float((i * 7 + j * 3) % 11), v.z = float(j) * 2;
      g.v.push_back(v);
    }
  auto squares = [&](int step) {
    for (int j = 0; j < n; j += step)
      for (int i = 0; i < n; i += step) {
        const uint32_t a = uint32_t(j * (n + 1) + i), b = a + uint32_t(step), c = a + uint32_t(step * (n + 1)), d = c + uint32_t(step);
        g.i.insert(g.i.end(), {a, d, b, a, c, d});
      }
  };
  squares(1);
  g.full = int(g.i.size());
  squares(2);
  g.lods.emplace_back(g.full, int(g.i.size()) - g.full);
  g.gridStep = 2;
  return g;
}

static std::vector<std::array<uint32_t, 3>> triangles(const Geometry& g, int first, int count) {
  std::vector<std::array<uint32_t, 3>> out;
  for (int k = first; k < first + count; k += 3) out.push_back({g.i[size_t(k)], g.i[size_t(k + 1)], g.i[size_t(k + 2)]});
  std::sort(out.begin(), out.end());
  return out;
}

int main() {
  const Geometry was = ground(128);
  Geometry g = was;
  cutBlocks(g);
  check(g.blocks.size() == 2, "each of its versions is cut");
  check(g.blocks[0].size() > 20, "the finest into a good many blocks");
  check(triangles(g, 0, g.full) == triangles(was, 0, was.full), "the same triangles, turned the same way");
  check(triangles(g, g.lods[0].first, g.lods[0].second) == triangles(was, was.lods[0].first, was.lods[0].second), "and of the coarser version");

  // one after another, none missed and none twice
  int at = 0;
  for (const Block& b : g.blocks[0]) {
    check(b.first == at && b.count > 0 && b.count % 3 == 0, "they follow on from each other");
    at = b.first + b.count;
  }
  check(at == g.full, "to the end of that version");
  at = g.lods[0].first;
  for (const Block& b : g.blocks[1]) at = b.first == at ? at + b.count : -1;
  check(at == g.lods[0].first + g.lods[0].second, "the coarser version's too");

  // the boxes round them, taken from the points as they are when it goes to the card
  for (Vertex& v : g.v) v.y += 100;
  boxBlocks(g, g.blocks);
  float widest = 0;
  for (const auto& level : g.blocks)
    for (const Block& b : level)
      for (int k = b.first; k < b.first + b.count; k++) {
        const Vertex& v = g.v[g.i[size_t(k)]];
        check(v.x >= b.lo.x && v.x <= b.hi.x && v.y >= b.lo.y && v.y <= b.hi.y && v.z >= b.lo.z && v.z <= b.hi.z, "every point's in its block's box");
      }
  for (const Block& b : g.blocks[0]) widest = std::max({widest, b.hi.x - b.lo.x, b.hi.z - b.lo.z});
  check(widest < 60, "a block's a small part of the 256 m");

  // those that can be seen, those side by side in one go
  std::vector<std::pair<int, int>> out;
  pickBlocks(g.blocks[0], [](const Block&) { return true; }, out);
  check(out.size() == 1 && out[0] == std::make_pair(0, g.full), "all in view: one range, the whole of it");
  pickBlocks(g.blocks[0], [](const Block&) { return false; }, out);
  check(out.empty(), "none in view: nothing");
  pickBlocks(g.blocks[0], [&](const Block& b) { return &b == &g.blocks[0][3] || &b == &g.blocks[0][4] || &b == &g.blocks[0][9]; }, out);
  check(out.size() == 2 && out[0].first == g.blocks[0][3].first && out[0].second == g.blocks[0][3].count + g.blocks[0][4].count && out[1].first == g.blocks[0][9].first, "two together and one apart: two ranges");

  // what isn't ground, and small pieces, are left as they are
  Geometry small = ground(16);
  const auto order = small.i;
  cutBlocks(small);
  check(small.i == order && small.blocks[0].empty() && small.blocks[1].empty(), "a small piece isn't cut");
  Geometry house = ground(128);
  house.gridStep = 0;
  cutBlocks(house);
  check(house.i == was.i && house.blocks.empty(), "nor is what isn't ground");

  if (!failed) std::printf("ok: ground in blocks\n");
  return failed ? 1 : 0;
}
