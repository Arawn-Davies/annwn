// The sea between two worlds of one map, and the large map kept on the map: the web game's own sums
// (src/world/channel.ts, and keptOn in src/ui/minimap.ts), held to them by src/world/channelNative.test.ts.
#pragma once
#include <algorithm>
#include <cmath>

/** A box of sea, metres on the whole map (a "sea" in joined.json). */
struct Channel {
  float x0 = 0, z0 = 0, x1 = 0, z1 = 0;
};

constexpr float CHANNEL_SHELF = 1400;  // metres from the box's edge to its full depth; the shore's about half way
constexpr float CHANNEL_BED = -14;

/** The distant ground's height at (x, z), `h` without the channel: let down to the sea's bed inside it, never raised. */
inline float channelBed(float h, float x, float z, const Channel& c) {
  const float d = std::min({x - c.x0, z - c.z0, c.x1 - x, c.z1 - z});
  if (d <= 0 || h <= CHANNEL_BED) return h;
  const double wander = 1 + 0.22 * std::sin(double(x) / 910 + double(z) / 1370) + 0.13 * std::sin(double(x) / 390 - double(z) / 530 + 1.7);
  const double t = std::min(1.0, double(d) / (double(CHANNEL_SHELF) * wander));
  return float(double(h) + (double(CHANNEL_BED) - double(h)) * t * t * (3 - 2 * t));
}

/** The large map's middle kept so that nothing past its edges (`a` to `b`) shows, `range` metres of it in view; or the
 * map's own middle, where it's all in view. */
inline float keptOn(float at, float a, float b, float range) {
  return b - a <= range ? (a + b) / 2 : std::min(b - range / 2, std::max(a + range / 2, at));
}
