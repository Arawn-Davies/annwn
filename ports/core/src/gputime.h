// What the graphics chip takes over each part of a frame, asked of the chip itself: what the processor's timed at says
// nothing of it (it only waits for the last frame's, wherever in this one it happens to). A console's builds, for the log.
#pragma once
#include "gl.h"

#if defined(ARDUDWY_CONSOLE) && !defined(ARDUDWY_DESKTOP_GL)
class GpuTime {
 public:
  static constexpr int PARTS = 3;
  /** Part `k` of this frame begins, and the one before it's over; PARTS: the last is. */
  void part(int k) {
    if (!ready_ && !start()) return;
    if (going_) glEndQueryEXT(GL_TIME_ELAPSED_EXT), going_ = false;
    if (k == PARTS) {
      asked_[now_] = true;
      now_ = (now_ + 1) % FRAMES;
      return;
    }
    if (k == 0 && asked_[now_]) gather();
    glBeginQueryEXT(GL_TIME_ELAPSED_EXT, ids_[now_][k]);
    going_ = true;
  }
  /** Milliseconds a frame each part's taken since last asked; false if that isn't known here. */
  bool taken(double (&ms)[PARTS]) {
    if (!frames_) return false;
    for (int k = 0; k < PARTS; k++) ms[k] = total_[k] / frames_ / 1e6, total_[k] = 0;
    frames_ = 0;
    return true;
  }

 private:
  static constexpr int FRAMES = 4;  // (as far behind as its answers may be before they're waited for)
  bool start() {
    if (!GLAD_GL_EXT_disjoint_timer_query || !glBeginQueryEXT || !glGetQueryObjectui64vEXT) return false;
    glGenQueriesEXT(FRAMES * PARTS, &ids_[0][0]);
    return ready_ = true;
  }
  void gather() {
    for (int k = 0; k < PARTS; k++) {
      GLuint64 ns = 0;
      glGetQueryObjectui64vEXT(ids_[now_][k], GL_QUERY_RESULT_EXT, &ns);
      total_[k] += double(ns);
    }
    frames_++;
  }
  GLuint ids_[FRAMES][PARTS] = {};
  bool asked_[FRAMES] = {}, ready_ = false, going_ = false;
  int now_ = 0, frames_ = 0;
  double total_[PARTS] = {};
};
#else
class GpuTime {
 public:
  static constexpr int PARTS = 3;
  void part(int) {}
  bool taken(double (&)[PARTS]) { return false; }
};
#endif
