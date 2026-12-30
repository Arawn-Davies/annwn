// Someone made with fewer triangles, on a console. You're 150,000 of them, for a head 90 points high on its screen: more than
// the houses, the trees and the ground in view put together.
#pragma once

#include "render.h"

#include <cstdint>
#include <functional>
#include <string>
#include <vector>

/** How far apart the points of a surface are to be (m), at a place on it. */
using Fineness = std::function<float(float x, float y, float z)>;

/** For a part of someone by its name (src/npc/avatar.ts), as fine as the people about are; empty for what isn't one. */
Fineness finenessOf(const std::string& name);

/** The sums src/npc/lighter.ts does for those people: points along the surface from one that's kept, within reach of it and
 * facing much the same way, become it, each the nearest. An edge and a seam keep points of their own. `bone` and `share`:
 * four to a point, or empty. */
void lighten(Geometry& g, std::vector<uint8_t>& bone, std::vector<float>& share, const Fineness& fine);
