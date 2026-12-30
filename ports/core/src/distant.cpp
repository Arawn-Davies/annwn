#include "distant.h"

#include <algorithm>
#include <cmath>
#include <limits>

namespace {
constexpr int FINE = 8;      // a block (two of the grid's cells each way, as it's drawn) by the coast is cut in this many: 25 m
constexpr float OFF = 1.5f;  // metres a block may be out by before it's cut
using Fine = float[FINE + 1];

/** The height at (x, z) on the triangle a, b, c, or NaN off it. */
float over(const glm::vec3& a, const glm::vec3& b, const glm::vec3& c, float x, float z) {
  const float area = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
  if (area == 0) return NAN;
  const float u = ((x - a.x) * (c.z - a.z) - (z - a.z) * (c.x - a.x)) / area, v = ((b.x - a.x) * (z - a.z) - (b.z - a.z) * (x - a.x)) / area;
  if (u < -1e-4f || v < -1e-4f || u + v > 1.0001f) return NAN;
  return a.y + u * (b.y - a.y) + v * (c.y - a.y);
}
/** A square's two triangles, as they're drawn: cut from its first corner to its last. */
float overSquare(const glm::vec3& a, const glm::vec3& b, const glm::vec3& c, const glm::vec3& d, float x, float z) {
  const float h = over(a, b, d, x, z);
  return std::isnan(h) ? over(a, c, d, x, z) : h;
}
/** Which way a square by the coast is cut in two: the way that's nearer level, or a cliff's a row of teeth. (True: from its second corner to its third.) */
bool other(float a, float b, float c, float d) { return std::fabs(b - c) < std::fabs(a - d); }
float step(float a, float b, float x) { return std::clamp((x - a) / (b - a), 0.f, 1.f); }
}  // namespace

glm::vec3 DistantPiece::between(float i, float j) const {
  const int a = std::min(int(i), n_ - 2), b = std::min(int(j), n_ - 2);
  const float u = i - float(a), v = j - float(b);
  return glm::mix(glm::mix(point(a, b), point(a + 1, b), u), glm::mix(point(a, b + 1), point(a + 1, b + 1), u), v);
}

float DistantPiece::at(float x, float z) const {
  if (!n_ || x < x0_ || z < z0_ || x > x1_ || z > z1_) return NAN;
  const int blocks = (n_ - 1) / 2;
  const float side = (x1_ - x0_) / float(blocks), deep = (z1_ - z0_) / float(blocks);
  const int bi = std::min(blocks - 1, int((x - x0_) / side)), bj = std::min(blocks - 1, int((z - z0_) / deep));
  // (its points may be a little off their rows, so a neighbour's looked at when it's not in the one it should be)
  for (const auto& [di, dj] : {std::pair{0, 0}, {-1, 0}, {1, 0}, {0, -1}, {0, 1}, {-1, -1}, {1, -1}, {-1, 1}, {1, 1}}) {
    const int i = bi + di, j = bj + dj;
    if (i < 0 || j < 0 || i >= blocks || j >= blocks) continue;
    const auto f = fine_.find(j * blocks + i);
    const glm::vec3 a = point(i * 2, j * 2), b = point(i * 2 + 2, j * 2), c = point(i * 2, j * 2 + 2), d = point(i * 2 + 2, j * 2 + 2);
    if (f == fine_.end()) {
      const float h = overSquare(a, b, c, d, x, z);
      if (!std::isnan(h)) return h;
      continue;
    }
    const auto corner = [&](int p, int q) {
      glm::vec3 v = between(float(i * 2) + float(p) * 2 / FINE, float(j * 2) + float(q) * 2 / FINE);
      v.y = f->second[size_t(q) * (FINE + 1) + p];
      return v;
    };
    const int p0 = int((x - a.x) / (b.x - a.x) * FINE), q0 = int((z - a.z) / (c.z - a.z) * FINE);
    for (int q = std::max(0, q0 - 1); q <= std::min(FINE - 1, q0 + 1); q++)
      for (int p = std::max(0, p0 - 1); p <= std::min(FINE - 1, p0 + 1); p++) {
        const glm::vec3 k = corner(p, q), l = corner(p + 1, q), m = corner(p, q + 1), o = corner(p + 1, q + 1);
        const float h = other(k.y, l.y, m.y, o.y) ? overSquare(l, o, k, m, x, z) : overSquare(k, l, m, o, x, z);
        if (!std::isnan(h)) return h;
      }
  }
  return NAN;
}

static constexpr float SQUARE = 2048;
static int squareOf(float v) { return int(std::floor(v / SQUARE)); }
static int64_t keyOf(int x, int z) { return (int64_t(x) << 32) ^ int64_t(uint32_t(z)); }

void DistantHeights::add(int n, float x0, float z0, float step, std::vector<float> heights) {
  if (n < 2 || step <= 0 || heights.size() != size_t(n) * n) return;
  const float wide = float(n - 1) * step;
  for (int z = squareOf(z0); z <= squareOf(z0 + wide); z++)
    for (int x = squareOf(x0); x <= squareOf(x0 + wide); x++) in_[keyOf(x, z)].push_back(int(pieces_.size()));
  pieces_.push_back({n, x0, z0, step, std::move(heights)});
}

float DistantHeights::at(float x, float z) const {
  float top = NAN;
  const auto here = in_.find(keyOf(squareOf(x), squareOf(z)));
  if (here == in_.end()) return top;
  for (const int k : here->second) {
    const Piece& p = pieces_[size_t(k)];
    const float i = (x - p.x0) / p.step, j = (z - p.z0) / p.step;
    if (i < 0 || j < 0 || i > float(p.n - 1) || j > float(p.n - 1)) continue;
    const int a = std::min(int(i), p.n - 2), b = std::min(int(j), p.n - 2);
    const auto h = [&](int q, int r) { return p.h[size_t(r) * p.n + q]; };
    const float y = glm::mix(glm::mix(h(a, b), h(a + 1, b), i - float(a)), glm::mix(h(a, b + 1), h(a + 1, b + 1), i - float(a)), j - float(b));
    if (!(y <= top)) top = y;
  }
  return top;
}

std::pair<float, float> DistantHeights::nearest(float x, float z) const {
  float best = std::numeric_limits<float>::infinity(), bx = 0, bz = 0;
  for (const Piece& p : pieces_) {
    const float wide = float(p.n - 1) * p.step, nx = std::clamp(x, p.x0, p.x0 + wide), nz = std::clamp(z, p.z0, p.z0 + wide), away = std::hypot(x - nx, z - nz);
    if (away < best) best = away, bx = nx, bz = nz;
  }
  return {std::isinf(best) ? NAN : at(bx, bz), best};
}

std::vector<MadeGround> groundPast(const Land& land, const DistantHeights& own, const std::function<float(const Land::Near&)>& edge) {
  constexpr float SEAM = 2048, UNDER = 3;  // metres: it's run into the ground there is over this far, and goes on this far under it
  constexpr float SIDE = float(MadeGround::N - 1) * MadeGround::STEP;
  std::vector<MadeGround> out;
  if (!land.given()) return out;
  const auto [x0, z0, x1, z1] = land.around();
  const auto height = [&](float x, float z) {
    const float there = own.at(x, z);
    if (!std::isnan(there)) return there - UNDER;
    const Land::Near near = land.nearest(x, z);
    if (std::isinf(near.away)) return float(CHANNEL_BED);
    float sum = edge(near);
    const double by = near.away / 2;
    for (const auto& [dx, dz] : {std::pair{-by, 0.0}, {by, 0.0}, {0.0, -by}, {0.0, by}}) sum += edge(land.nearest(x + dx, z + dz));
    const auto [seam, away] = own.nearest(x, z);
    const float w = std::isnan(seam) ? 0 : std::clamp(1 - away / SEAM, 0.f, 1.f);
    return glm::mix(sum / 5, seam, w * w * (3 - 2 * w));
  };
  for (float z = std::floor(float(z0) / SIDE) * SIDE; z < z1; z += SIDE)
    for (float x = std::floor(float(x0) / SIDE) * SIDE; x < x1; x += SIDE) {
      bool wanted = false;
      for (int j = 0; j < MadeGround::N && !wanted; j++)
        for (int i = 0; i < MadeGround::N && !wanted; i++) {
          const float px = x + float(i) * MadeGround::STEP, pz = z + float(j) * MadeGround::STEP;
          const double far = land.depth(px, pz);
          wanted = far > CHANNEL_EDGE && !std::isinf(far) && std::isnan(own.at(px, pz));
        }
      if (!wanted) continue;
      MadeGround m{x, z, {}};
      m.heights.reserve(size_t(MadeGround::N) * MadeGround::N);
      for (int j = 0; j < MadeGround::N; j++)
        for (int i = 0; i < MadeGround::N; i++) m.heights.push_back(height(x + float(i) * MadeGround::STEP, z + float(j) * MadeGround::STEP));
      out.push_back(std::move(m));
    }
  return out;
}

DistantPiece layDistant(Geometry& g, const glm::vec3& at, const std::vector<float>& before, const Land& land, const ShoreColours& paint) {
  DistantPiece out;
  const int n = int(std::lround(std::sqrt(double(g.v.size()))));
  if (n < 3 || n % 2 == 0 || size_t(n) * n != g.v.size() || before.size() != g.v.size()) return out;
  if (g.v[1].x <= g.v[0].x || g.v[size_t(n)].z <= g.v[0].z) return out;
  out.n_ = n;
  for (const Vertex& v : g.v) out.points_.push_back(glm::vec3(v.x, v.y, v.z) + at);
  out.x0_ = out.points_.front().x, out.z0_ = out.points_.front().z, out.x1_ = out.points_.back().x, out.z1_ = out.points_.back().z;
  if (!land.given()) return out;

  const auto cut = [&](float h, float x, float z) { return channelBed(h, x, z, land); };
  // which of its points the sea changed, and which have been kept down under another world's tiles since (those stay so)
  std::vector<bool> changed(g.v.size()), sunk(g.v.size());
  for (size_t k = 0; k < g.v.size(); k++) {
    const glm::vec3& p = out.points_[k];
    const float h = cut(before[k] + at.y, p.x, p.z);
    changed[k] = std::fabs(h - before[k] - at.y) > 0.01f;
    sunk[k] = p.y < h - 0.05f;
  }
  const auto was = [&](float i, float j) {  // the ground there without the sea
    const int a = std::min(int(i), n - 2), b = std::min(int(j), n - 2);
    const float u = i - float(a), v = j - float(b);
    const auto h = [&](int p, int q) { return before[size_t(q) * n + p] + at.y; };
    return glm::mix(glm::mix(h(a, b), h(a + 1, b), u), glm::mix(h(a, b + 1), h(a + 1, b + 1), u), v);
  };
  const auto coast = [&](float i, float j) {
    const glm::vec3 p = out.between(i, j);
    return cut(was(i, j), p.x, p.z);
  };
  // One side of a block, from (i, j) on by `di`, `dj`: whether it's cut finer, and its heights. It goes by that side's own
  // points and nothing else, so the block over it, in this piece or the next, has it the same.
  const auto side = [&](int i, int j, int di, int dj, Fine& h) {
    const size_t a = size_t(j) * n + i, m = size_t(j + dj) * n + i + di, b = size_t(j + 2 * dj) * n + i + 2 * di;
    const float y0 = out.points_[a].y, y1 = out.points_[b].y;
    float off = 0;
    bool any = changed[a] || changed[m] || changed[b];
    if (!sunk[a] && !sunk[m] && !sunk[b])
      for (int q = 0; q <= FINE; q++) {
        const float t = float(q) / FINE, x = float(i) + 2 * t * float(di), z = float(j) + 2 * t * float(dj);
        h[q] = coast(x, z);
        any |= std::fabs(h[q] - was(x, z)) > 0.01f;
        off = std::max(off, std::fabs(h[q] - glm::mix(y0, y1, t)));
      }
    if (any && off > OFF) return true;
    for (int q = 0; q <= FINE; q++) h[q] = glm::mix(y0, y1, float(q) / FINE);
    return false;
  };

  // (none of it the shore's: as it was)
  if (std::none_of(changed.begin(), changed.end(), [](bool c) { return c; })) return out;
  // (its grass in the colours of the fields it runs on from, past the tiles: channelFields)
  for (size_t k = 0; k < g.v.size(); k++) {
    Vertex& v = g.v[k];
    const glm::vec3& p = out.points_[k];
    const double far = land.depth(p.x, p.z);
    if (far <= CHANNEL_EDGE || std::isinf(far)) continue;
    const float t = channelFields(p.x, p.z) * step(2.5f, 8, p.y) * (p.y < 250 ? 1.f : 0.f);
    if (t > 0) v.r += (paint.field.r - v.r) * t, v.g += (paint.field.g - v.g) * t, v.b += (paint.field.b - v.b) * t;
  }

  const auto turn = [&](uint32_t a, uint32_t b, uint32_t c) {
    const Vertex &p = g.v[a], &q = g.v[b], &r = g.v[c];
    return (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
  };
  const bool sense = g.i.size() >= 3 && turn(g.i[0], g.i[1], g.i[2]) > 0;
  std::vector<uint32_t> index;
  const auto square = [&](uint32_t a, uint32_t b, uint32_t c, uint32_t d) {
    const auto tri = [&](uint32_t p, uint32_t q, uint32_t r) {
      if ((turn(p, q, r) > 0) != sense) std::swap(q, r);
      index.insert(index.end(), {p, q, r});
    };
    tri(a, b, d);
    tri(a, d, c);
  };
  const int blocks = (n - 1) / 2;
  for (int bj = 0; bj < blocks; bj++)
    for (int bi = 0; bi < blocks; bi++) {
      const int i = bi * 2, j = bj * 2;
      const size_t a = size_t(j) * n + i, b = a + 2, c = a + 2 * size_t(n), d = c + 2;
      Fine up, down, left, right;
      bool cutFiner = side(i, j, 1, 0, up);
      cutFiner |= side(i, j + 2, 1, 0, down);
      cutFiner |= side(i, j, 0, 1, left);
      cutFiner |= side(i + 2, j, 0, 1, right);
      bool low = false, any = false;
      for (int q = j; q <= j + 2; q++)
        for (int p = i; p <= i + 2; p++) low |= sunk[size_t(q) * n + p], any |= changed[size_t(q) * n + p];
      std::vector<float> h(size_t(FINE + 1) * (FINE + 1));
      for (int q = 0; q <= FINE; q++)
        for (int p = 0; p <= FINE; p++) {
          const float x = float(i) + 2.f * float(p) / FINE, z = float(j) + 2.f * float(q) / FINE;
          float y = q == 0 ? up[p] : q == FINE ? down[p] : p == 0 ? left[q] : p == FINE ? right[q] : low ? out.between(x, z).y : coast(x, z);
          h[size_t(q) * (FINE + 1) + p] = y;
          if (!low && any && !cutFiner) {
            const glm::vec3 at = out.between(x, z);
            cutFiner = std::fabs(y - overSquare(out.points_[a], out.points_[b], out.points_[c], out.points_[d], at.x, at.z)) > OFF;
          }
        }
      if (!cutFiner) {
        square(uint32_t(a), uint32_t(b), uint32_t(c), uint32_t(d));
        continue;
      }
      const uint32_t first = uint32_t(g.v.size());
      for (int q = 0; q <= FINE; q++)
        for (int p = 0; p <= FINE; p++) {
          const float x = float(i) + 2.f * float(p) / FINE, z = float(j) + 2.f * float(q) / FINE, y = h[size_t(q) * (FINE + 1) + p];
          const int pi = std::min(int(x), n - 2), pj = std::min(int(z), n - 2);
          const float u = x - float(pi), v = z - float(pj);
          const auto mix = [&](auto of) {
            const size_t k = size_t(pj) * n + pi;
            return glm::mix(glm::mix(of(g.v[k]), of(g.v[k + 1]), u), glm::mix(of(g.v[k + n]), of(g.v[k + n + 1]), u), v);
          };
          const glm::vec3 where = out.between(x, z), lay = mix([](const Vertex& o) { return glm::vec3(o.nx, o.ny, o.nz); }), inland = mix([](const Vertex& o) { return glm::vec3(o.r, o.g, o.b); });
          // the way it slopes: the coast's own, over ground that slopes as it did
          const float gx = lay.y > 0.05f ? -lay.x / lay.y : 0, gz = lay.y > 0.05f ? -lay.z / lay.y : 0, base = was(x, z), e = 12.5f;
          const float sx = (cut(base + gx * e, where.x + e, where.z) - cut(base - gx * e, where.x - e, where.z)) / (2 * e);
          const float sz = (cut(base + gz * e, where.x, where.z + e) - cut(base - gz * e, where.x, where.z - e)) / (2 * e);
          const glm::vec3 up3 = glm::normalize(glm::vec3(-sx, 1, -sz));
          // sand and shingle by the water (world.ts backdropColour), rock where it's steep
          glm::vec3 c = y < 2.5f ? glm::mix(paint.sand, paint.shore, step(1.5f, 2.5f, y)) : glm::mix(paint.shore, inland, step(2.5f, 8, y));
          const ChannelCover cover = channelCover(y, std::hypot(sx, sz));
          c = glm::mix(glm::mix(c, paint.sand, cover.sand), paint.rock, cover.rock);
          Vertex w = g.v[a];
          w.x = where.x - at.x, w.y = y - at.y, w.z = where.z - at.z;
          w.nx = up3.x, w.ny = up3.y, w.nz = up3.z;
          w.r = c.r, w.g = c.g, w.b = c.b;
          g.v.push_back(w);
        }
      for (uint32_t q = 0; q < FINE; q++)
        for (uint32_t p = 0; p < FINE; p++) {
          const size_t s = size_t(q) * (FINE + 1) + p;
          const uint32_t k = first + uint32_t(s), l = k + 1, m = k + FINE + 1, o = m + 1;
          if (other(h[s], h[s + 1], h[s + FINE + 1], h[s + FINE + 2])) square(l, o, k, m);
          else square(k, l, m, o);
        }
      out.fine_.emplace(bj * blocks + bi, std::move(h));
    }
  if (out.fine_.empty()) return out;
  const std::pair<int, int> range{int(g.i.size()), int(index.size())};
  g.i.insert(g.i.end(), index.begin(), index.end());
  if (g.lods.empty()) g.lods.push_back(range);
  else g.lods[0] = range;
  return out;
}
