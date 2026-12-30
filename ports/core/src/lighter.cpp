#include "lighter.h"

#include <cmath>
#include <unordered_map>

Fineness finenessOf(const std::string& name) {
  if (name == "head") return [](float, float y, float z) { return z < -0.03f && y < 0.17f ? 0.0032f : 0.0095f; };  // (its middle's at the neck: the face is what's ahead, below the brow)
  if (name == "bodySkin") return [](float x, float, float) { return std::fabs(x) > 0.24f ? 0.0055f : 0.016f; };    // (the hands)
  if (name == "crown" || name == "lengths") return [](float, float, float) { return 0.01f; };
  if (name == "leftShoe" || name == "rightShoe") return [](float, float, float) { return 0.015f; };
  if (name.rfind("body", 0) == 0 && name.size() > 4) return [](float, float, float) { return 0.017f; };  // (bodyWoven and the rest: what they've on)
  return {};
}

void lighten(Geometry& g, std::vector<uint8_t>& bone, std::vector<float>& share, const Fineness& fine) {
  const size_t count = g.v.size(), corners = g.i.size();
  if (!count || !corners) return;
  /** How unlike each other two points in the one place are, but for where they are and their bones. */
  const auto unlike = [&](size_t a, size_t b) {
    const Vertex &p = g.v[a], &q = g.v[b];
    return std::fabs(p.nx - q.nx) + std::fabs(p.ny - q.ny) + std::fabs(p.nz - q.nz) + std::fabs(p.r - q.r) + std::fabs(p.g - q.g) + std::fabs(p.b - q.b) + std::fabs(p.glow - q.glow);
  };
  // the points in one place are one place: the first of them, and the rest in a ring from it
  std::vector<uint32_t> place(count), ring(count);
  std::vector<uint8_t> kind(count, 0);  // (1: a seam, 2: an edge)
  std::unordered_map<uint64_t, uint32_t> firsts;
  firsts.reserve(count);
  for (uint32_t i = 0; i < count; i++) {
    const auto at = [](float v) { return uint64_t(std::lround(double(v) * 5e4) + (1 << 20)) & 0x1fffff; };  // (to a fiftieth of a millimetre)
    const auto [it, first] = firsts.emplace(at(g.v[i].x) << 42 | at(g.v[i].y) << 21 | at(g.v[i].z), i);
    const uint32_t f = it->second;
    place[i] = f, ring[i] = i;
    if (first) continue;
    ring[i] = ring[f], ring[f] = i;
    if (unlike(i, f) > 0.05f) kind[f] = 1;
  }
  // who's next to whom, and the edges with a triangle on one side only
  std::vector<uint32_t> start(count + 1, 0), beside(2 * corners);
  for (uint32_t c : g.i) start[place[c] + 1] += 2;
  for (size_t k = 0; k < count; k++) start[k + 1] += start[k];
  {
    std::vector<uint32_t> fill(start.begin(), start.end() - 1);
    for (size_t t = 0; t < corners; t += 3)
      for (size_t k = 0; k < 3; k++) {
        const uint32_t a = place[g.i[t + k]];
        beside[fill[a]++] = place[g.i[t + (k + 1) % 3]];
        beside[fill[a]++] = place[g.i[t + (k + 2) % 3]];
      }
  }
  for (size_t a = 0; a < count; a++)
    for (uint32_t i = start[a]; i < start[a + 1]; i++) {
      int times = 0;
      for (uint32_t j = start[a]; j < start[a + 1]; j++) times += beside[j] == beside[i];
      if (times == 1) kind[a] = 2;
    }
  // which are kept, the edges' first; and each of the others goes to the nearest within reach along the surface
  std::vector<int> to(count, -1), seen(count, -1);
  std::vector<float> near(count, 1e30f);
  std::vector<uint32_t> queue;
  for (const int now : {2, 1, 0})
    for (uint32_t a = 0; a < count; a++) {
      if (place[a] != a || kind[a] != now || to[a] >= 0) continue;
      const Vertex& p = g.v[a];
      const float reach = fine(p.x, p.y, p.z) * (now ? 0.6f : 1.f), most = reach * reach, turned = now ? -0.2f : 0.6f;
      to[a] = int(a), near[a] = 0, seen[a] = int(a);
      queue.assign(1, a);
      for (size_t q = 0; q < queue.size(); q++)
        for (uint32_t i = start[queue[q]]; i < start[queue[q] + 1]; i++) {
          const uint32_t b = beside[i];
          if (seen[b] == int(a)) continue;
          seen[b] = int(a);
          if (kind[b] != now || to[b] == int(b)) continue;
          const Vertex& o = g.v[b];
          const float d = (o.x - p.x) * (o.x - p.x) + (o.y - p.y) * (o.y - p.y) + (o.z - p.z) * (o.z - p.z);
          if (d > most || p.nx * o.nx + p.ny * o.ny + p.nz * o.nz < turned) continue;
          if (d < near[b]) near[b] = d, to[b] = int(a);
          queue.push_back(b);
        }
    }
  // the triangles that are left, each corner the one most like it of those in its new place
  std::vector<int> number(count, -1);
  std::vector<uint32_t> kept, index;
  const auto corner = [&](uint32_t i) {
    const uint32_t a = uint32_t(to[place[i]]);
    uint32_t best = a;
    if (ring[a] != a) {
      float least = unlike(i, a);
      for (uint32_t j = ring[a]; j != a; j = ring[j])
        if (const float d = unlike(i, j); d < least) least = d, best = j;
    }
    if (number[best] < 0) number[best] = int(kept.size()), kept.push_back(best);
    return uint32_t(number[best]);
  };
  for (size_t t = 0; t < corners; t += 3) {
    const int a = to[place[g.i[t]]], b = to[place[g.i[t + 1]]], c = to[place[g.i[t + 2]]];
    if (a == b || b == c || a == c) continue;
    const uint32_t p = corner(g.i[t]), q = corner(g.i[t + 1]), r = corner(g.i[t + 2]);
    index.insert(index.end(), {p, q, r});
  }
  std::vector<Vertex> v;
  v.reserve(kept.size());
  for (uint32_t k : kept) v.push_back(g.v[k]);
  if (bone.size() == count * 4 && share.size() == count * 4) {
    std::vector<uint8_t> b;
    std::vector<float> s;
    for (uint32_t k : kept) b.insert(b.end(), &bone[k * 4], &bone[k * 4] + 4), s.insert(s.end(), &share[k * 4], &share[k * 4] + 4);
    bone.swap(b), share.swap(s);
  }
  g.v.swap(v), g.i.swap(index);
}
