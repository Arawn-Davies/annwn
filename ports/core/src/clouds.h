// ERYRI's clouds: a layer of them with depth, light and shade, drifting on the wind, that you can fly up through and
// look down on. Drawn small and built up over a few frames (a sixteenth of the picture's pixels each), then laid in the
// sky, or, once you're up among them, in front of whatever's further off.
#pragma once
#include <cstdint>
#include <glm/glm.hpp>
#include <string>
#include <vector>

struct Frame;

/** The clouds the weather makes: from `base` to `top` metres above the sea, `cover` of the sky, 0 to 1. */
struct CloudLayer {
  float base, top, cover;
};
/** For the weather's own cover (world/sky.ts: 0 clear, 0.35 cloudy, 0.7 rain, 0.93 a thunderstorm). Never as low as the
 * highest mountain: from the ground everything's in front of them. */
CloudLayer cloudLayer(float weather);
/** Whether, from `height` metres up, there can be cloud nearer than the land. */
bool cloudsInFront(float height, const CloudLayer& layer);
/** An n by n by n box of noise that repeats without a seam, `cells` across at its coarsest: billows, or finer wisps. */
std::vector<uint8_t> cloudNoise(int n, int cells, bool billows);

class Clouds {
 public:
  ~Clouds();
  /** Compiled and made; false, and `why`, if this card can't. */
  bool make(std::string& why);
  /** This frame's share of them, for a picture `width` by `height`. Before anything else is drawn (it leaves the screen
   * bound). `map`: the repeating tile of where clouds gather (render.cpp cloudTile). */
  void march(const Frame& f, unsigned map, int width, int height);
  /** Their colour and how much shows through (rgb, a), as they stand. */
  unsigned colour() const { return colour_[now_]; }
  /** Over the finished scene, in front of what's further off than they are: `depth` is the scene's own, in the
   * framebuffer that's bound, and is put back in it after. */
  void over(const Frame& f, unsigned depth);
  bool inFront() const { return inFront_; }

 private:
  void size(int width, int height);
  unsigned marchProgram_ = 0, blendProgram_ = 0, overProgram_ = 0, vao_ = 0;
  unsigned shape_ = 0, wisps_ = 0;
  // this frame's few pixels; and the whole, built up, one frame's from the last's. Each with how near and how far it is
  unsigned few_ = 0, fewFar_ = 0, fewFbo_ = 0;
  unsigned colour_[2] = {0, 0}, far_[2] = {0, 0}, fbo_[2] = {0, 0};
  int w_ = 0, h_ = 0, fw_ = 0, fh_ = 0, now_ = 0;
  unsigned long frame_ = 0;
  int since_ = 0;  // frames since there was nothing to build on
  bool inFront_ = false;
  glm::mat4 lastView_{1};
  glm::dvec3 lastAt_{0};  // where the eye was in the clouds, drift and all
};
