// The corner map, as the web game's (src/ui/minimap.ts): north up, 400 m across, centred on you, round,
// with you as an arrow. The map itself is drawn from its shapes (mapshapes.h), or zoomed right out, or in a world
// baked without them, the web game's own drawing, baked on the computer (map.bin).
#pragma once
#include <functional>
#include <algorithm>
#include <memory>
#include <string>

#include "mapshapes.h"
#include "pack.h"

class MapView {
 public:
  /** Each world's `dir` holds map.json and map.bin. If the first's can't be read, nothing is drawn. On a map of several,
   * the coast past their ground is worked out from `land` and the `distant` ground's own heights. */
  MapView(const std::vector<Pack::Place>& worlds, const std::function<int(float, float)>& worldAt, const Land& land, const DistantHeights& distant, float seaLevel, const std::string& wastedMap);
  /** What a bomb's laid waste, for the maps to show (Frame::waste): x, z, how far its front is, its radius. */
  std::vector<float> waste;
  ~MapView();
  /** Draw it `size` px across with its top right at (right, top), round (x, z), you facing `heading`. */
  void draw(int width, int height, float right, float top, float size, float x, float z, float heading);
  /**
   * The map in a rectangle (px, from the top left), `range` metres across its width, centred on (cx, cz);
   * round or square; you (at mx, mz, facing `heading`) as an arrow wherever you are on it.
   */
  void drawRect(int width, int height, float x0, float y0, float w, float h, bool round, float cx, float cz, float range, float mx, float mz, float heading);
  bool wooded(float x, float z, bool bare = false) const { return shapes_ && shapes_->wooded(x,z,bare); }
  bool ready() const { return texture_ != 0; }
  /** How far across a view must be to have the whole map in it, metres, `tall` as high as it's wide: how far the large
   * map zooms out. 0 with no map. */
  float extent(float tall) const { return scale_ > 0 ? std::max(float(w_) / scale_ + 2 * margin_, (float(h_) / scale_ + 2 * margin_) / tall) : 0; }
  /** The middle of a view `across` by `down` metres at (x, z), kept on the map and the sea round it (channel.h). */
  glm::vec2 keptOn(float x, float z, float across, float down) const {
    return texture_ ? glm::vec2(::keptOn(x, x0_ - margin_, x0_ + float(w_) / scale_ + margin_, across), ::keptOn(z, z0_ - margin_, z0_ + float(h_) / scale_ + margin_, down)) : glm::vec2(x, z);
  }

 private:
  /** Another world's picture added to this one's, where it stands. */
  static void uncoast(std::vector<unsigned char>& img, int w, int h, float scale, float x0, float z0, int world, const std::function<int(float, float)>& worldAt);
  void pastGround(std::vector<unsigned char>& img, const std::function<int(float, float)>& worldAt, const Land& land, const DistantHeights& distant, float seaLevel);
  void join(std::vector<unsigned char>& img, const Pack::Place& at, int world, const std::function<int(float, float)>& worldAt);
  unsigned texture_ = 0, program_ = 0, vao_ = 0, vbo_ = 0;
  int w_ = 0, h_ = 0;
  float scale_ = 1, x0_ = 0, z0_ = 0;
  float margin_ = MAP_MARGIN;  // the open sea shown round the picture (none where it has its own: pastGround)
  std::unique_ptr<MapShapes> shapes_;
};
