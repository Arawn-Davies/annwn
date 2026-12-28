#pragma once

#include <algorithm>
#include <cmath>
#include <vector>

#include <glm/glm.hpp>

/**
 * Whether part of what's in a box is down where a bomb's been and part isn't: there's seeing in under what's between, at
 * the backs of its walls. `waste` as the shaders have it (world/devastation.ts): x, z, how far its front is, its radius,
 * for each; the radius less than nothing once it's being put back, when it all comes up together.
 */
inline bool halfDown(const std::vector<float>& waste, const glm::vec3& lo, const glm::vec3& hi) {
  constexpr float FALLING = 120;  // metres behind the front that things are still on their way down (wastePlace)
  for (size_t k = 0; k + 3 < waste.size(); k += 4) {
    const float x = waste[k], z = waste[k + 1], front = waste[k + 2], radius = waste[k + 3];
    if (radius < 0) continue;
    const float nearest = std::hypot(std::max({lo.x - x, 0.f, x - hi.x}), std::max({lo.z - z, 0.f, z - hi.z}));
    const float furthest = std::hypot(std::max(x - lo.x, hi.x - x), std::max(z - lo.z, hi.z - z));
    if (nearest < front && furthest > (front >= radius ? front : front - FALLING)) return true;
  }
  return false;
}
