#pragma once

#include <vector>

#include <glm/glm.hpp>

struct Geometry;

/**
 * A road that goes under a junction (src/world/underpass.ts draws it, and says what its floor is). A map baked before
 * those were known has it laid over the top, and the ground closed over both its ends: those are put right here as each
 * tile comes in. In the world's own metres.
 */
struct Underpass {
  struct Way {
    glm::vec2 from, to;  // along its middle (x, z)
    float width;
  };
  glm::vec3 from, to;  // the middle of each mouth, at the road
  float half = 0;      // from its middle to its walls
  float headroom = 0;
  std::vector<Way> ways;
};

/** The ways themselves taken off the top (`street`: or their kerbs, pavements and painted lines). The mesh stands at `at`. */
void dropWays(Geometry& g, const glm::vec3& at, const Underpass& p, bool street);
/** The other roads there, laid on the old slope across a mouth: on to the lid where they're over it, and down to the
 * floor where they come in from the cutting (`street`: or their kerbs, pavements and painted lines). */
void layOver(Geometry& g, const glm::vec3& at, const Underpass& p, bool street);
/** The ground opened at each mouth, between the walls, up to the lid that's drawn over it, and brought down under the road
 * on the way in. */
void openMouths(Geometry& g, const glm::vec3& at, const Underpass& p);
