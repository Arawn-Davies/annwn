// The trees and bushes: their shapes and their leaves' picture from the shared rules (src/world/foliage.ts), and each
// tile's plants told apart by how far off they stand, so the ones beside you are drawn in leaves and the ones across
// the valley as shapes.
#pragma once

#include <memory>
#include <string>
#include <vector>

#include "render.h"

struct Plants {
  static constexpr int KINDS = 4, STRENGTHS = 4;  // broad, spreading, conifer, bush; near to far
  Mesh shapes[KINDS][STRENGTHS];
  unsigned leaves = 0;  // the sprays of leaves, a texture
  float reach[STRENGTHS - 1] = {0, 0, 0};
  uint32_t greens[KINDS] = {0, 0, 0, 0};
  bool ready() const { return leaves != 0; }
  /** The leaves' picture: `size` pixels a side, sRGB and an outline. */
  void paint(const std::vector<uint8_t>& pixels, int size);
  void free();
};

/** A tile's plants' own colours, made again (foliage.ts plantTint): a quarter of the ones baked are black. `x`, `z`:
 * where the tile stands. */
void tintPlants(const Plants& plants, const std::vector<float>& matrices, std::vector<float>& colours, bool bushes, float x, float z);
/** Which shape a tree has where it stands (foliage.ts plantAt). */
int plantAt(float x, float z, float height);

/** One tile's trees or its bushes. */
class Grove {
 public:
  Grove(std::vector<float> matrices, std::vector<float> colours, bool bushes, float x, float z);
  /** Sort them again for a viewer at (x, z) in the tile's own coordinates, when they've moved enough to matter.
   * `scale`: how much further than usual (or less far) the leaves are drawn. Whether it did. */
  bool sort(const Plants& plants, float x, float z, float scale);
  const Instanced& batch(int kind, int strength) const { return batches_[kind][strength]; }
  void free();

 private:
  std::vector<float> matrices_, colours_;
  std::vector<uint8_t> kinds_;
  Instanced batches_[Plants::KINDS][Plants::STRENGTHS];
  float x_ = 1e9f, z_ = 1e9f, scale_ = 0;
  float lo_[2], hi_[2];
  bool far_ = false;  // every one of them too far for any but the last strength, the last time they were sorted
};
