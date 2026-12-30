// What the graphics chip takes over each kind of thing in a frame, asked of the chip itself: what the processor's timed at
// says nothing of it (it only waits for the last frame's, wherever in this one it happens to). A console's builds, for the log.
#pragma once
#include "gl.h"

#include <cstdio>
#include <string>

/** What a frame's time goes on. */
enum class Draws { Sky, Ground, Roads, Buildings, FarBuildings, Trees, Plants, Rest, Town, Movers, Glow, Over };

#if defined(ARDUDWY_CONSOLE) && !defined(ARDUDWY_DESKTOP_GL)
class GpuTime {
 public:
  static constexpr int KINDS = 12, MOST = 160;
  /** What's drawn from here on is `kind`; `triangles`, how many have been drawn so far this frame. */
  void now(Draws kind, long triangles) {
    if (!ready_ && !start()) return;
    Frame& f = frames_[at_];
    if (!open_) {
      if (f.n) gather(f);
      open_ = true;
    } else {
      sent_[int(last_)] += triangles - before_;
      if (kind == last_ || f.n == MOST) {  // (past that many changes in a frame, it goes on what was last)
        before_ = triangles;
        return;
      }
      glEndQueryEXT(GL_TIME_ELAPSED_EXT);
    }
    before_ = triangles;
    last_ = kind;
    f.kind[f.n] = kind;
    glBeginQueryEXT(GL_TIME_ELAPSED_EXT, f.ids[f.n++]);
  }
  void over(long triangles) {
    if (!open_) return;
    sent_[int(last_)] += triangles - before_;
    glEndQueryEXT(GL_TIME_ELAPSED_EXT);
    open_ = false;
    at_ = (at_ + 1) % FRAMES;
    shown_++;
  }
  /** A line for the log: milliseconds and thousands of triangles a frame each, since it was last asked. */
  std::string said() {
    static const char* const NAMES[KINDS] = {"sky", "ground", "roads", "buildings", "far buildings", "trees", "plants", "rest", "town", "movers", "glow", "over it"};
    if (!answered_ || !shown_) return "";
    double all = 0;
    std::string parts;
    for (int k = 0; k < KINDS; k++) {
      const double ms = ns_[k] / answered_ / 1e6;
      all += ms;
      char one[64];
      std::snprintf(one, sizeof one, "  %s %.1f (%ldk)", NAMES[k], ms, sent_[k] / shown_ / 1000);
      if (ns_[k] > 0 || sent_[k]) parts += one;
      ns_[k] = 0;
      sent_[k] = 0;
    }
    answered_ = shown_ = 0;
    char head[48];
    std::snprintf(head, sizeof head, "graphics chip: %.1f ms:", all);
    return head + parts;
  }

 private:
  static constexpr int FRAMES = 4;  // (as far behind as its answers may be before they're waited for)
#ifdef __SWITCH__
  // (its clock runs at 19.2 MHz and the driver takes it for the 31.25 of a card in a PC)
  static constexpr double TICK = 31.25 / 19.2;
#else
  static constexpr double TICK = 1;
#endif
  struct Frame {
    GLuint ids[MOST];
    Draws kind[MOST];
    int n = 0;
  };
  bool start() {
    if (!GLAD_GL_EXT_disjoint_timer_query || !glBeginQueryEXT || !glGetQueryObjectui64vEXT) return false;
    for (Frame& f : frames_) glGenQueriesEXT(MOST, f.ids);
    return ready_ = true;
  }
  void gather(Frame& f) {
    for (int k = 0; k < f.n; k++) {
      GLuint64 ns = 0;
      glGetQueryObjectui64vEXT(f.ids[k], GL_QUERY_RESULT_EXT, &ns);
      ns_[int(f.kind[k])] += double(ns) * TICK;
    }
    f.n = 0;
    answered_++;
  }
  Frame frames_[FRAMES];
  bool ready_ = false, open_ = false;
  Draws last_ = Draws::Sky;
  int at_ = 0, answered_ = 0, shown_ = 0;
  long before_ = 0, sent_[KINDS] = {};
  double ns_[KINDS] = {};
};
#else
class GpuTime {
 public:
  void now(Draws, long) {}
  void over(long) {}
  std::string said() { return ""; }
};
#endif
