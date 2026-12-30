// Everybody near you, walked and drawn here for the rules (src/npc/walkers.ts, which has the same rows and the same sums:
// ports/core/test/people_test.cpp holds the two together). The script engine did them one by one, a tenth of the Switch's
// frame; whatever's out of the ordinary, somebody down or come to a turning, is still the rules'.
#pragma once

#include <cstddef>
#include <vector>

namespace people {
/** What's in a row: the way they're on; where they are this frame, and whether that's known; and how they're going. */
enum { FROM, TO, VERSION, AX, AZ, DX, DZ, LEN, HEADING, OFF_X, OFF_Z, X, Z, FACING, KNOWN, WAS_X, WAS_Z, PACE, CYCLE, FOOT_X, FOOT_Z, FOOT_Y, LOOKS, ROW = 24 };

/** Metres to a stride at each pace, and at each with a gun; and how the poses are counted (likeness.ts). */
struct Strides {
  double at[4], armed[2];
  int poses, armedPoses, phases;
  static Strides from(const double* t) { return {{t[0], t[1], t[2], t[3]}, {t[4], t[5]}, int(t[6]), int(t[7]), int(t[8])}; }
};

/** On along their way, `t` of it so far, for `dt` seconds, and shown there or making for it. False if they'd come to the
 * end of it, and nothing's changed: which way they go on is for the rules. */
bool walk(const double* row, double& t, double speed, double dt, double& shownX, double& shownZ);
/** Come to (x, z), drawn `scale` times life size, `armed` with nothing (0) or a gun that's carried (1) or aimed (2): the pose they're in. */
double stride(double* row, double x, double z, double dt, double scale, int armed, const Strides& strides);
/** Whether the ground under them, `away` metres from you, is to be looked for now (and put in FOOT_Y). */
bool footing(double* row, double x, double z, double away);
/** Stood at (x, y, z), facing `heading`: a matrix, columns first. */
void stand(float* m, double x, double y, double z, double heading, double scale);

/** Who's drawn this frame, by who they look like and how finely (throng.ts). */
class Crowd {
 public:
  /** Numbers to each: their matrix, their skin's, hair's, top's and trousers' colours, and their pose. */
  static constexpr int EACH = 21;
  /** How finely: so many ways, and then what they carry. */
  static constexpr int LEVELS = 5, GUN = LEVELS;
  /** The most of one look drawn at one of them. */
  static constexpr int ROOM = 48;
  void clear();
  /** False if there's no room for them. */
  bool put(int look, const float* matrix, double pose, const double* cloth, double away, bool armed);
  const std::vector<float>& at(int look, int level) const;
  /** Each look that has somebody, and has had. */
  const std::vector<int>& looks() const { return looks_; }

 private:
  struct Look {
    std::vector<float> of[LEVELS + 1];
  };
  Look& look(int id);
  std::vector<int> looks_;       // which look each of `all_` is
  std::vector<Look> all_;
};
}  // namespace people
