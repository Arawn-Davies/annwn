#pragma once
#include <unordered_map>
#include <vector>

#include "channel.h"
#include "render.h"

/** A piece of the distant ground as it's drawn, for you to stand on where there's no tile. */
class DistantPiece {
 public:
  /** Its height at (x, z) on the whole map, or NaN off it. */
  float at(float x, float z) const;
  bool empty() const { return n_ == 0; }
  float x0() const { return x0_; }
  float z0() const { return z0_; }
  float x1() const { return x1_; }
  float z1() const { return z1_; }

 private:
  friend DistantPiece layDistant(Geometry&, const glm::vec3&, const std::vector<float>&, const std::vector<Channel>&, const struct ShoreColours&);
  glm::vec3 point(int i, int j) const { return points_[size_t(j) * n_ + i]; }
  glm::vec3 between(float i, float j) const;
  int n_ = 0;
  float x0_ = 0, z0_ = 0, x1_ = 0, z1_ = 0;
  std::vector<glm::vec3> points_;
  std::unordered_map<int, std::vector<float>> fine_;  // the blocks the coast runs through: their finer heights
};

struct ShoreColours {
  glm::vec3 sand, shore, rock, field;
};

/**
 * A piece of the distant ground (`g`: a square grid of points, row by row, standing at `at`) as it's drawn: every second
 * point, but where a channel's coast (channel.h) runs through, cut finer (25 m) and coloured as beach and cliff, with no
 * gap at the edges. `before`: its points' heights without the channels. What's drawn is g.lods[0], then.
 */
DistantPiece layDistant(Geometry& g, const glm::vec3& at, const std::vector<float>& before, const std::vector<Channel>& channels, const ShoreColours& paint);
