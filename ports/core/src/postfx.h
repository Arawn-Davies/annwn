// What you've taken, on the screen: the web game puts a CSS filter on its canvas; here the scene is drawn
// into a texture and then onto the screen through the same colours (one matrix, src/shared/cssFilter.ts)
// and blur. Only used while something's in effect; the HUD is drawn after, untouched, as the web game's.
#pragma once

class PostFX {
 public:
  ~PostFX();
  /** Draw the scene into the texture from here (sized to the screen). */
  void begin(int width, int height);
  /** The scene's depth, in the texture. */
  unsigned depth() const { return depth_; }
  /** Onto the screen: rgb' = matrix · rgb + offset (row by row), blurred by `blur` pixels. */
  void end(const float matrix[9], const float offset[3], float blur, int width, int height);
  /** Onto the screen out of focus and a little darker, for the title to be read over. */
  void endSoft(int width, int height);
  /** Indoors: the picture darker in the room's corners and where things stand, from its depth. `inverse` takes the screen
   * back to metres from the camera. Before `end`. */
  void shadeRoom(const float inverse[16]);

 private:
  void makeSoft();
  void quad();
  unsigned softProgram_ = 0, soft_[2] = {0, 0}, softFbo_[2] = {0, 0};
  int softW_ = 0, softH_ = 0;
  unsigned nearProgram_ = 0, smoothProgram_ = 0, near_[2] = {0, 0}, nearFbo_[2] = {0, 0};
  int nearW_ = 0, nearH_ = 0;
  void make(int width, int height);
  unsigned fbo_ = 0, colour_ = 0, depth_ = 0, program_ = 0, vao_ = 0, vbo_ = 0;
  int w_ = 0, h_ = 0;
};
