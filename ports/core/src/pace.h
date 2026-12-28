#pragma once
#include <algorithm>

/** ERYRI's held at this many frames a second (Classic goes as fast as the screen does). */
constexpr int ERYRI_FPS = 30;

/** Holds frames to ERYRI_FPS, each up for as long as the last. Seconds, on any clock that only goes forward. */
class Pace {
 public:
  /** Don't show the next frame before this. A little early, for a screen that draws every `refresh` seconds: it's
   * shown as the screen next draws, and one asked for just after that would be up half as long again. */
  double until(double refresh) const { return due_ - 0.4 * refresh; }
  /** A frame was shown at `t`. (One shown early doesn't bring the next forward; one late doesn't hurry it.) */
  void shown(double t) { due_ = std::max(t, due_) + 1.0 / ERYRI_FPS; }

 private:
  double due_ = 0;
};

/** How far what's drawn is thinned, nought to one: more when a frame took (`dt`) longer than it has (`budget`), less when
 * it didn't and the game was `busy` for well under that. Seconds, all three. */
inline float thinned(float now, float dt, float busy, float budget) {
  if (dt > budget * 1.14f) return std::min(1.f, now + dt * 0.85f);
  if (dt < budget * 1.05f && busy < budget * 0.8f) return std::max(0.f, now - dt * 0.15f);
  return now;
}
