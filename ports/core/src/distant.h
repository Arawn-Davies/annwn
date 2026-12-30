#pragma once
#include <functional>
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
  friend DistantPiece layDistant(Geometry&, const glm::vec3&, const std::vector<float>&, const Land&, const struct ShoreColours&);
  glm::vec3 point(int i, int j) const { return points_[size_t(j) * n_ + i]; }
  glm::vec3 between(float i, float j) const;
  int n_ = 0;
  float x0_ = 0, z0_ = 0, x1_ = 0, z1_ = 0;
  std::vector<glm::vec3> points_;
  std::unordered_map<int, std::vector<float>> fine_;  // the blocks the coast runs through: their finer heights
};

/** The distant ground's own heights, before any sea's cut into it (the maps' coasts are worked out from them). */
class DistantHeights {
 public:
  /** A square of `n` by `n` points `step` metres apart, row by row from its north-west corner. */
  void add(int n, float x0, float z0, float step, std::vector<float> heights);
  /** The height at (x, z), the higher where two lie over each other; NaN off them all. */
  float at(float x, float z) const;
  /** The height at the edge of the nearest of them to (x, z), and how far off that is; NaN if there are none. */
  std::pair<float, float> nearest(float x, float z) const;

 private:
  struct Piece {
    int n;
    float x0, z0, step;
    std::vector<float> h;
  };
  std::vector<Piece> pieces_;
  std::unordered_map<int64_t, std::vector<int>> in_;  // those touching each square of the map
};

/** A square of ground made past the tiles where no world has any distant ground: its corner, and its points' heights. */
struct MadeGround {
  static constexpr int N = 33;
  static constexpr float STEP = 128;
  float x0, z0;
  std::vector<float> heights;
};
/**
 * The ground for every place within the shelf (channel.h) that `own` has none for. Its height is that of the land's edge
 * (`edge`): the average at the place nearest and those nearest to four points half as far from it, so the edge's bumps
 * aren't drawn out as ridges; run into `own`'s over the last 2 km. The web game's: src/world/world.ts.
 */
std::vector<MadeGround> groundPast(const Land& land, const DistantHeights& own, const std::function<float(const Land::Near&)>& edge);

struct ShoreColours {
  glm::vec3 sand, shore, rock, field;
};

/**
 * A piece of the distant ground (`g`: a square grid of points, row by row, standing at `at`) as it's drawn: every second
 * point, but where the coast (channel.h) runs through, cut finer (25 m) and coloured as beach and cliff, with no
 * gap at the edges. `before`: its points' heights without the sea. What's drawn is g.lods[0], then.
 */
DistantPiece layDistant(Geometry& g, const glm::vec3& at, const std::vector<float>& before, const Land& land, const ShoreColours& paint);
