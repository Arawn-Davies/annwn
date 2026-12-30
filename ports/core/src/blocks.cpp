#include "blocks.h"

#include <algorithm>
#include <cmath>

namespace {
constexpr int EACH = 550;  // triangles to a block, about: fewer, and there are more draws than it's worth
constexpr int MOST = 12;   // blocks along a side

std::vector<Block> cut(Geometry& g, int first, int count) {
  const int n = count / 3, side = std::min(MOST, int(std::lround(std::sqrt(double(n) / EACH))));
  if (side < 2) return {};
  float x0 = 1e30f, x1 = -1e30f, z0 = 1e30f, z1 = -1e30f;
  for (int k = first; k < first + count; k++) {
    const Vertex& v = g.v[g.i[size_t(k)]];
    x0 = std::min(x0, v.x), x1 = std::max(x1, v.x), z0 = std::min(z0, v.z), z1 = std::max(z1, v.z);
  }
  const float wide = std::max(x1 - x0, 1e-3f) / float(side), deep = std::max(z1 - z0, 1e-3f) / float(side);
  // which block each is in, by its middle; then counted out into them, in the order they were
  std::vector<int> of(static_cast<size_t>(n)), at(size_t(side * side) + 1, 0);
  for (int t = 0; t < n; t++) {
    const uint32_t* c = &g.i[size_t(first + t * 3)];
    const float x = (g.v[c[0]].x + g.v[c[1]].x + g.v[c[2]].x) / 3, z = (g.v[c[0]].z + g.v[c[1]].z + g.v[c[2]].z) / 3;
    of[size_t(t)] = std::clamp(int((z - z0) / deep), 0, side - 1) * side + std::clamp(int((x - x0) / wide), 0, side - 1);
    at[size_t(of[size_t(t)]) + 1]++;
  }
  for (size_t k = 1; k < at.size(); k++) at[k] += at[k - 1];
  std::vector<Block> out;
  for (size_t k = 0; k + 1 < at.size(); k++)
    if (at[k + 1] > at[k]) {
      Block b;
      b.first = first + at[k] * 3, b.count = (at[k + 1] - at[k]) * 3;
      out.push_back(b);
    }
  std::vector<uint32_t> sorted(size_t(n) * 3);
  for (int t = 0; t < n; t++) std::copy_n(&g.i[size_t(first + t * 3)], 3, &sorted[size_t(at[size_t(of[size_t(t)])]++) * 3]);
  std::copy(sorted.begin(), sorted.end(), g.i.begin() + first);
  return out;
}
}  // namespace

void cutBlocks(Geometry& g) {
  g.blocks.clear();
  if (g.gridStep <= 0) return;
  g.blocks.push_back(cut(g, 0, g.full ? g.full : g.lods.empty() ? int(g.i.size()) : g.lods[0].first));
  for (const auto& [first, count] : g.lods) g.blocks.push_back(cut(g, first, count));
}

void boxBlocks(const Geometry& g, std::vector<std::vector<Block>>& blocks) {
  for (auto& level : blocks)
    for (Block& b : level) {
      b.lo = glm::vec3(1e30f), b.hi = glm::vec3(-1e30f);
      for (int k = b.first; k < b.first + b.count; k++) {
        const Vertex& v = g.v[g.i[size_t(k)]];
        const glm::vec3 p(v.x, v.y, v.z);
        b.lo = glm::min(b.lo, p), b.hi = glm::max(b.hi, p);
      }
    }
}
