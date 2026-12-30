// The photographs of what everything's made of, read and unpacked on several threads at once (a JPEG of 2,048 pixels a
// side is 50 ms of one core's work, and there are over a hundred of them at the start), and handed over one at a time to
// whoever puts them on the graphics card.
#pragma once
#include <deque>
#include <future>
#include <string>
#include <vector>

struct Picture {
  std::vector<unsigned char> px;  // red, green, blue, alpha: empty if there's no such picture
  int w = 0, h = 0;
};

class Pictures {
 public:
  struct Wanted {
    std::string file;
    int shrink = 1;  // so many times smaller each way
    int side = 0;    // or a square one brought down to this many pixels a side (none, if it can't be)
  };
  explicit Pictures(std::vector<Wanted> wanted);
  /** The next of them, in the order they were asked for. */
  Picture next();

 private:
  std::vector<Wanted> wanted_;
  size_t sent_ = 0;
  std::deque<std::future<Picture>> coming_;  // (a few at a time: each is up to 16 MB)
  size_t atOnce_;
};
