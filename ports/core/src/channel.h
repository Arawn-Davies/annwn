// The sea between two worlds of one map, and the large map kept on the map: the web game's own sums
// (src/world/channel.ts, and keptOn in src/ui/minimap.ts), held to them by src/world/channelNative.test.ts.
#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>

/** A box of sea, metres on the whole map (a "sea" in joined.json). */
struct Channel {
  float x0 = 0, z0 = 0, x1 = 0, z1 = 0;
};

constexpr float CHANNEL_SHELF = 3500;  // metres in from the box's edge it's open sea from, everywhere
constexpr float CHANNEL_BED = -14;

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

/** The distant ground's height at (x, z), `h` without the channel: let down to the sea's bed inside it, never raised. */
inline float channelBed(float h0, float fx, float fz, const Channel& c) {
  using namespace channel;
  const double h = h0, x = fx, z = fz, d = std::min({x - c.x0, z - c.z0, c.x1 - x, c.z1 - z});
  if (d <= MARGIN || h <= CHANNEL_BED) return h0;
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

/** How far the grass on the land down to a channel's coast is the colour of fields, in patches (channel.ts). */
inline float channelFields(float x, float z, const Channel& c) {
  const double d = std::min({double(x) - c.x0, double(z) - c.z0, double(c.x1) - x, double(c.z1) - z});
  return float(channel::smooth(d / 250) * (0.7 + 0.3 * channel::noise(x, z, 420, 13)));
}

/** How much of the ground near a channel's shore shows as sand, and as bare rock (0 to 1 each; the rest its own grass). */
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
