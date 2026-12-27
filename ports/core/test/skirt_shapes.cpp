// Skirts shaped by the native games' own code, for src/npc/skirtNative.test.ts to hold against the web game's.
// In, as floats: how many numbers the cut has, how many the points take, how many poses; the cut; the poses.
// Out: each pose's points, then which way they face.
#include "../src/skirt.h"

#include <cstdio>
#include <vector>

int main() {
  std::vector<float> in;
  float some[4096];
  for (size_t n; (n = std::fread(some, sizeof(float), 4096, stdin)) > 0;) in.insert(in.end(), some, some + n);
  if (in.size() < 3) return 1;
  const size_t cut = size_t(in[0]), room = size_t(in[1]), poses = size_t(in[2]);
  if (in.size() != 3 + cut + poses * SKIRT_POSE) return 2;
  std::vector<float> position(room), normal(room);
  for (size_t k = 0; k < poses; k++) {
    if (!drapeSkirt(in.data() + 3, cut, in.data() + 3 + cut + k * SKIRT_POSE, position.data(), normal.data(), room)) return 3;
    std::fwrite(position.data(), sizeof(float), room, stdout);
    std::fwrite(normal.data(), sizeof(float), room, stdout);
  }
  // a cut that isn't whole, or too little room, is refused
  if (drapeSkirt(in.data() + 3, cut - 1, in.data() + 3 + cut, position.data(), normal.data(), room)) return 4;
  if (drapeSkirt(in.data() + 3, cut, in.data() + 3 + cut, position.data(), normal.data(), room - 3)) return 5;
  return 0;
}
