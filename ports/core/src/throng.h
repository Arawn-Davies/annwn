// Everybody in the crowd (src/npc/throng.ts): each look's shapes are on the card once, with where its bones are at every
// point of a stride; and each person's a place, a pose and four colours, so a street of them's a draw or two a look.
#pragma once

#include <unordered_map>
#include <vector>

#include "body.h"
#include "render.h"
#include "script.h"

class Throng {
 public:
  ~Throng();
  /** What's new of them this frame, and who's where. */
  void take(Script::ThrongFrame& frame);
  /** Those there are to see, and those of `crowd` (people.h). How many were drawn. */
  int draw(Renderer& renderer, const people::Crowd& crowd) const;
  /** The poses that aren't in a stride's (somebody thrown): in with every other body's, so before those are sent. */
  Poses* poses = nullptr;

 private:
  /** Numbers to a copy: its matrix, its skin's, hair's, top's and trousers' colours, and its pose. */
  static constexpr int EACH = people::Crowd::EACH;
  /** Rows the strides' texture has: 256 bones each. */
  static constexpr int ROWS = 512;
  struct Piece {
    Mesh shape;
    int look = 0, level = 0;
    unsigned vao = 0, copies = 0;
  };
  void add(Script::ThrongFrame::Shape& given);
  void put(Renderer& renderer, const Piece& p, int strides, const std::vector<float>& data) const;
  static void drop(Piece& p);
  std::unordered_map<int, Piece> pieces_;
  std::unordered_map<int, int> strides_;  // each look's first row
  std::vector<Script::ThrongDraw> draws_;
  unsigned still_ = 0;
  int rows_ = 0, moving_ = -1, bones_ = 0;
  bool hidden_ = false;
};
