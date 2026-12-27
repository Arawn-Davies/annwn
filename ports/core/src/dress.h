// What was baked in one flat colour, given its materials as it's read in: platforms their paving, coping and lines, the
// railway its stone and its rails their sides, bridges their concrete, field walls their stone, hedges their leaves,
// fences their grain. The web game's meshes are made so (src/world/dress.ts); a map baked with them already is left alone.
#pragma once

#include <string>

#include "render.h"

/** Dress a mesh by its name and its colour (sRGB hex) in the pack. Whether there was anything to do. */
bool dress(Geometry& g, const std::string& name, uint32_t hex);
/** Roofs on posts (a station's shelters, a filling station) in a tile's walls and roofs: steel, painted, and no higher than
 * one stands (a tree's height was measured over some, and they were built up to it: src/world/buildings.ts canopyTop). */
void dressCanopies(Geometry& walls, Geometry* roofs);
