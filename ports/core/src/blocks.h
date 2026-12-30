// A big piece of ground in blocks, so that only those in view are drawn: a backdrop's 23 km square and was sent whole, most of
// it behind you, and the tile you stand on likewise.
#pragma once

#include "render.h"

#include <utility>
#include <vector>

/** Its triangles put in order block by block, in each of its versions (`Geometry::blocks`), the shape no different. Only
 * ground, and only what's big enough to be worth it: a version that isn't has no blocks and is drawn whole. */
void cutBlocks(Geometry& g);

/** The boxes round them, from where the points are now. */
void boxBlocks(const Geometry& g, std::vector<std::vector<Block>>& blocks);

/** The ranges to draw, (first, count), of the blocks `seen` says can be; those that follow on from each other in one. */
template <class Seen>
void pickBlocks(const std::vector<Block>& all, Seen seen, std::vector<std::pair<int, int>>& out) {
  out.clear();
  for (const Block& b : all) {
    if (!seen(b)) continue;
    if (!out.empty() && out.back().first + out.back().second == b.first) out.back().second += b.count;
    else out.emplace_back(b.first, b.count);
  }
}
