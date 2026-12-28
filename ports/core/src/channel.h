// The sea round a map of several worlds, and the large map kept on the map: the web game's own sums
// (src/world/channel.ts, and keptOn in src/ui/minimap.ts), held to them by src/world/channelNative.test.ts.
#pragma once
#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <limits>
#include <map>
#include <memory>
#include <utility>
#include <vector>

constexpr float CHANNEL_SHELF = 3500;  // the depth (Land) it's open sea from, everywhere
constexpr float CHANNEL_EDGE = 256;
constexpr float CHANNEL_BED = -14;

/** Tiles as runs along their rows, [tz, first tx, last tx, tz, ...] (runsOf in channel.ts). */
inline std::vector<int> runsOf(const std::vector<std::pair<int, int>>& tiles) {
  std::map<int, std::vector<int>> rows;
  for (const auto& [tx, tz] : tiles) rows[tz].push_back(tx);
  std::vector<int> out;
  for (auto& [tz, row] : rows) {
    std::sort(row.begin(), row.end());
    int first = row[0], last = row[0];
    for (const int tx : row) {
      if (tx > last + 1) out.insert(out.end(), {tz, first, last}), first = tx;
      last = tx;
    }
    out.insert(out.end(), {tz, first, last});
  }
  return out;
}

/** Where the worlds' ground is, for the coast round it (landOf in channel.ts): how far from the nearest tile a place is,
 * metres, and CHANNEL_EDGE more (so that on it, and by its edge); infinity from CHANNEL_SHELF on. Asked from any thread.
 * With none given there's no sea made anywhere: a world by itself is as it was built. */
class Land {
 public:
  Land() = default;
  Land(const std::vector<int>& runs, float size) : size_(size), reach_(int(std::ceil(CHANNEL_SHELF / size)) + 1), given_(true), runs_(runs) {
    if (runs.size() < 3) return;
    int i1 = runs[2], j1 = runs[0];
    i0_ = runs[1], j0_ = runs[0];
    for (size_t k = 0; k + 2 < runs.size(); k += 3) j0_ = std::min(j0_, runs[k]), j1 = std::max(j1, runs[k]), i0_ = std::min(i0_, runs[k + 1]), i1 = std::max(i1, runs[k + 2]);
    i0_ -= reach_, j0_ -= reach_, i1 += reach_ + 1, j1 += reach_ + 1;
    wide_ = i1 - i0_ + 1, deep_ = j1 - j0_ + 1;
    along_.assign(size_t(wide_) * deep_, 9999);
    for (size_t k = 0; k + 2 < runs.size(); k += 3) {
      const auto row = along_.begin() + std::ptrdiff_t(runs[k] - j0_) * wide_ - i0_;
      std::fill(row + runs[k + 1], row + runs[k + 2] + 2, uint16_t(0));
    }
    for (int j = 0; j < deep_; j++) {
      uint16_t* const row = &along_[size_t(j) * wide_];
      for (int i = 1; i < wide_; i++) row[i] = std::min<uint16_t>(row[i], uint16_t(row[i - 1] + 1));
      for (int i = wide_ - 2; i >= 0; i--) row[i] = std::min<uint16_t>(row[i], uint16_t(row[i + 1] + 1));
    }
    known_ = std::make_unique<std::atomic<float>[]>(along_.size());
    for (size_t k = 0; k < along_.size(); k++) known_[k].store(-1, std::memory_order_relaxed);
  }
  bool given() const { return given_; }
  /** The place on the tiles nearest to (x, z), the tile it's on, and how far off it is (infinity: none within reach). */
  struct Near {
    double x = 0, z = 0;
    int tx = 0, tz = 0;
    double away = std::numeric_limits<double>::infinity();
  };
  Near nearest(double x, double z) const {
    Near out;
    for (size_t k = 0; k + 2 < runs_.size(); k += 3) {
      const int tz = runs_[k], first = runs_[k + 1], last = runs_[k + 2];
      if (std::fabs(tz * size_ - z) > (reach_ + 1) * size_) continue;
      const double nx = std::clamp(x, first * size_, (last + 1) * size_), nz = std::clamp(z, tz * size_, (tz + 1) * size_), away = std::hypot(x - nx, z - nz);
      if (away < out.away) out = {nx, nz, std::clamp(int(std::floor(nx / size_)), first, last), tz, away};
    }
    return out;
  }
  float size() const { return float(size_); }
  /** The box round its tiles and the shelf past them, metres: x0, z0, x1, z1. */
  std::array<double, 4> around() const { return {i0_ * size_, j0_ * size_, (i0_ + wide_ - 1) * size_, (j0_ + deep_ - 1) * size_}; }
  double depth(double x, double z) const {
    const double u = x / size_ - i0_, v = z / size_ - j0_, fi = std::floor(u), fj = std::floor(v);
    if (!(fi >= 0 && fj >= 0 && fi < wide_ - 1 && fj < deep_ - 1)) return std::numeric_limits<double>::infinity();
    const int i = int(fi), j = int(fj);
    const double s = u - fi, t = v - fj, a = corner(i, j), b = corner(i + 1, j), c = corner(i, j + 1), d = corner(i + 1, j + 1);
    const double far = CHANNEL_EDGE + a + (b - a) * s + (c - a) * t + (a - b - c + d) * s * t;
    return far >= CHANNEL_SHELF ? std::numeric_limits<double>::infinity() : far;
  }

 private:
  /** A corner between tiles: how far from the nearest, worked out when it's first asked for. */
  double corner(int i, int j) const {
    const size_t at = size_t(j) * wide_ + i;
    const float had = known_[at].load(std::memory_order_relaxed);
    if (had >= 0) return had;
    int best = reach_ * reach_;
    for (int r = std::max(0, j - reach_); r < std::min(deep_, j + reach_); r++) {
      const int dx = along_[size_t(r) * wide_ + i], dz = r >= j ? r - j : j - r - 1;
      best = std::min(best, dx * dx + dz * dz);
    }
    const float is = float(std::sqrt(double(best)) * size_);
    known_[at].store(is, std::memory_order_relaxed);
    return is;
  }
  double size_ = 256;
  int reach_ = 0, i0_ = 0, j0_ = 0, wide_ = 0, deep_ = 0;
  bool given_ = false;
  std::vector<int> runs_;
  std::vector<uint16_t> along_;  // along each row of tiles, how many from each corner to the nearest of the row's
  std::unique_ptr<std::atomic<float>[]> known_;
};

namespace channel {
constexpr double MARGIN = 280, LEAST = 820, MOST = 2480;
inline double smooth(double t) { return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t); }
inline double lot(int32_t i, int32_t j, uint32_t seed) {
  uint32_t n = uint32_t(i) * 374761393u + uint32_t(j) * 668265263u + seed * 1274126177u;
  n = (n ^ (n >> 13)) * 1274126177u;
  return double(n ^ (n >> 16)) / 2147483647.5 - 1;
}
inline double noise(double x, double z, double size, uint32_t seed) {
  const double u = x / size, v = z / size, fi = std::floor(u), fj = std::floor(v), s = smooth(u - fi), t = smooth(v - fj);
  const int32_t i = int32_t(fi), j = int32_t(fj);
  const double a = lot(i, j, seed), b = lot(i + 1, j, seed), c = lot(i, j + 1, seed), d = lot(i + 1, j + 1, seed);
  return a + (b - a) * s + (c - a) * t + (a - b - c + d) * s * t;
}
}  // namespace channel

/** The distant ground's height at (x, z), `h` without the sea: let down to its bed past the land, never raised. */
inline float channelBed(float h0, float fx, float fz, const Land& land) {
  using namespace channel;
  if (!land.given() || h0 <= CHANNEL_BED) return h0;
  const double h = h0, x = fx, z = fz, d = land.depth(x, z);
  if (d <= MARGIN) return h0;
  if (d >= CHANNEL_SHELF) return CHANNEL_BED;
  const double wx = x + 420 * noise(x, z, 1500, 1) + 90 * noise(x, z, 420, 2), wz = z + 420 * noise(x, z, 1500, 3) + 90 * noise(x, z, 420, 4);
  const double lie = 1.4 * noise(wx, wz, 3600, 5) + noise(wx, wz, 1500, 6);
  const double ragged = 190 * noise(wx, wz, 800, 7) + 130 * noise(wx, wz, 330, 8) + 60 * noise(wx, wz, 130, 9);
  const double out = 0.5 + 0.5 * std::tanh(1.1 * lie);
  const double shore = LEAST + (MOST - LEAST) * out + ragged;
  const double cliff = smooth(1.7 * (out - 0.2) + 0.45 * noise(x, z, 1900, 10));
  const double s = shore - d;
  double to;
  if (s > 0) {
    const double top = std::min(4 + 38 * cliff * (1 + 0.35 * noise(x, z, 340, 11)), h * 0.6);
    const double fall = smooth((d - MARGIN) / (shore - MARGIN));
    to = (h + (top - h) * fall) * smooth(s / (110 - 75 * cliff));
  } else {
    to = CHANNEL_BED * smooth(-s / 520);
    const double off = smooth((-s - 40) / 80) * smooth((480 + s) / 160) * cliff;
    const double rock = smooth((noise(x, z, 230, 12) - 0.5) / 0.22);
    if (off * rock > 0) to += (22 - to) * off * rock;
  }
  return float(std::min(h, std::max(double(CHANNEL_BED), to)));
}

/** How far the grass on the land down to the coast is the colour of fields, in patches (channel.ts). */
inline float channelFields(float x, float z) { return float(0.7 + 0.3 * channel::noise(x, z, 420, 13)); }

/** How much of the ground near the shore shows as sand, and as bare rock (0 to 1 each; the rest its own grass). */
struct ChannelCover { float sand, rock; };
inline ChannelCover channelCover(float height, float slope) {
  const double rock = channel::smooth((slope - 0.45) / 0.35);
  return {float((1 - rock) * (1 - channel::smooth((height - 2.5) / 2.5))), float(rock)};
}

/** Metres of open sea the maps show all round, past the ground there is (MAP_MARGIN in minimap.ts). */
constexpr float MAP_MARGIN = 4096;

/** The large map's middle kept so that nothing past its edges (`a` to `b`) shows, `range` metres of it in view; or the
 * map's own middle, where it's all in view. */
inline float keptOn(float at, float a, float b, float range) {
  return b - a <= range ? (a + b) / 2 : std::min(b - range / 2, std::max(a + range / 2, at));
}
