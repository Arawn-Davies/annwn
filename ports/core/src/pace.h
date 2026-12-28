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

/** What a frame may spend taking in the world as you go: milliseconds, and pieces of it at most. */
struct Loading {
  double ms;
  int pieces;
};

/** That for the next frame, after one `dt` seconds long of which `work` was the game's own (without the loading). `held`:
 * frames held to ERYRI_FPS, with whatever's left of each idle. `near`: what's round you isn't in yet. By the clock, not
 * the frame: at 30 a second, a piece a frame was half what it was at 60, and an island flown to came in after you'd landed. */
inline Loading loading(float dt, float work, bool held, bool flying, bool near) {
  const double sixtieths = std::clamp(double(dt) * 60, 1.0, 3.0);
  Loading out{(near ? (flying ? 4 : 8) : flying ? 1.5 : 2) * sixtieths, int((near ? 32 : flying ? 1 : 2) * sixtieths + 0.5)};
  const double budget = 1.0 / ERYRI_FPS;
  if (held && dt < budget * 1.14) {
    // (most of what's idle: the rest is the graphics card's, and for a frame heavier than the last)
    const double idle = std::min(12.0, (budget - double(work)) * 1000 * 0.6 - 3);
    if (idle > out.ms) out = {idle, 64};
  }
  return out;
}
