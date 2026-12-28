// Bodies bent by their bones (src/npc/body.ts), on the graphics card: each point's bones and its share of each go up with
// its shape, once, and where the bones are goes up in a texture, each frame they've moved.
#pragma once

#include <cstdint>
#include <vector>

/** Where the bones are of everybody who's drawn: three texels a bone (its matrix's three rows), PER_ROW bones to a row. */
class Poses {
 public:
  static constexpr int PER_ROW = 256;
  ~Poses();
  /** Room for so many bones: the first one's number. */
  int take(int bones);
  /** That room given back. */
  void give(int at, int bones);
  /** The bones from `at` on: 16 numbers each, by columns. */
  void set(int at, const std::vector<float>& matrices);
  /** The same, as they're kept: 12 numbers each, by rows. */
  void setRows(int at, const std::vector<float>& rows);
  /** What's changed, to the card: before anybody's drawn. The texture to read. */
  unsigned send();

 private:
  // (a texture that's being drawn from can't be written without waiting for it: three, each in its turn)
  unsigned textures_[3] = {0, 0, 0};
  int rows_[3] = {0, 0, 0}, now_ = 0;
  bool changed_ = false;
  std::vector<float> texels_;
  std::vector<std::pair<int, int>> spare_;  // (room given back: from, how much)
};

/** Whether `bone` and `share` are a body's: four of each to a point, and no bone past `bones`. */
bool goodBones(const std::vector<uint8_t>& bone, const std::vector<float>& share, size_t points);
