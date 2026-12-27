#pragma once
#include <cstdint>
#include <unordered_map>
#include <vector>
#include <glm/glm.hpp>

/**
 * What you stand on, as it's drawn: the triangles of the roads, paths, streets and pavements being drawn now, kept to look
 * the height underfoot up in (src/world/underfoot.ts says why, and does the same on the web). In from the moment a unit's
 * uploaded until it's freed, so your feet are never down in something you can see.
 */
class Underfoot {
 public:
  /** A mesh of `unit`'s, in the world's own metres: three to a triangle, by `index`. */
  void add(int unit, std::vector<glm::vec3> points, std::vector<uint32_t> index);
  void remove(int unit);
  /** The highest of them at (x, z) between two heights, or NaN: none there. */
  float topAt(float x, float z, float low, float high) const;

 private:
  /** The triangles by square of CELL metres: over square k, list[start[k]] to list[start[k + 1]]. Filed when first walked on. */
  struct Sheet {
    std::vector<glm::vec3> points;
    std::vector<uint32_t> index;
    glm::vec2 lo{0}, hi{0};
    int nx = 0, nz = 0;
    std::vector<uint32_t> start, list;
    void file();
  };
  mutable std::unordered_map<int, std::vector<Sheet>> units_;
};
