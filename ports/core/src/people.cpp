#include "people.h"

#include <algorithm>
#include <cmath>

namespace people {
namespace {
constexpr double CATCH_UP = 1.5;                       // metres a second faster than walking that someone moves to rejoin their way
constexpr double FOOTING_FAR = 45, FOOTING = 0.3;      // metres off that a footing is looked for only every so far
constexpr int FOOTING_KEPT = 30;                       // frames that it's kept at most
constexpr double REACHES[Crowd::LEVELS] = {6, 14, 34, 80, INFINITY};  // metres from you that each level's drawn to
constexpr double GUN_REACH = 120;
}  // namespace

bool walk(const double* row, double& t, double speed, double dt, double& shownX, double& shownZ) {
  const double going = speed * dt;
  if (!(going < (1 - t) * row[LEN])) return false;
  t += going / row[LEN];
  const double x = row[AX] + row[DX] * t + row[OFF_X], z = row[AZ] + row[DZ] * t + row[OFF_Z];
  const double dx = x - shownX, dz = z - shownZ, d = std::hypot(dx, dz), most = (speed + CATCH_UP) * dt;
  if (d <= most) shownX = x, shownZ = z;
  else shownX += (dx / d) * most, shownZ += (dz / d) * most;
  return true;
}

double stride(double* row, double x, double z, double dt, double scale, int armed, const Strides& s) {
  const double moved = std::hypot(x - row[WAS_X], z - row[WAS_Z]);  // (NaN for somebody new: not a step)
  row[WAS_X] = x;
  row[WAS_Z] = z;
  if (dt > 0) row[PACE] += ((moved < 3 ? moved / dt : 0) - row[PACE]) * (1 - std::exp(-8 * dt));
  const double speed = row[PACE];
  const int pace = armed ? (speed < 3 ? 0 : 1) : speed < 0.8 ? 0 : speed < 2.3 ? 1 : speed < 4.6 ? 2 : 3;
  if (moved < 3 && speed >= 0.12) row[CYCLE] = std::fmod(row[CYCLE] + std::min(1.95 * dt, moved / ((armed ? s.armed : s.at)[pace] * scale)), 1.0);
  const int from = armed == 0 ? 0 : armed == 1 ? s.poses : s.poses + s.armedPoses;
  if (speed < 0.12) return from;
  return from + 1 + pace * (s.phases + 1) + (row[CYCLE] - std::floor(row[CYCLE])) * s.phases;
}

bool footing(double* row, double x, double z, double away) {
  const double gone = std::fabs(x - row[FOOT_X]) + std::fabs(z - row[FOOT_Z]);
  if (gone <= (away > FOOTING_FAR ? FOOTING : 0) && ++row[LOOKS] < FOOTING_KEPT) return false;
  if (row[LOOKS] >= FOOTING_KEPT) row[LOOKS] = 0;
  row[FOOT_X] = x;
  row[FOOT_Z] = z;
  return true;
}

void stand(float* m, double x, double y, double z, double heading, double scale) {
  const float s = float(std::sin(heading) * scale), c = float(std::cos(heading) * scale), all[16] = {c, 0, -s, 0, 0, float(scale), 0, 0, s, 0, c, 0, float(x), float(y), float(z), 1};
  std::copy(all, all + 16, m);
}

void Crowd::clear() {
  for (Look& l : all_)
    for (auto& of : l.of) of.clear();  // (its room's kept for the next frame)
}

Crowd::Look& Crowd::look(int id) {
  for (size_t k = 0; k < looks_.size(); k++)
    if (looks_[k] == id) return all_[k];
  looks_.push_back(id);
  return all_.emplace_back();
}

bool Crowd::put(int id, const float* matrix, double pose, const double* cloth, double away, bool armed) {
  Look& l = look(id);
  int level = 0;
  while (level < LEVELS && !(away < REACHES[level])) level++;
  while (level < LEVELS && l.of[level].size() >= size_t(ROOM * EACH)) level++;
  if (level >= LEVELS) return false;
  // (between two poses only where it's near enough to see)
  const float at = float(-(level < 2 ? pose : std::floor(pose)) - 1);
  const auto add = [&](std::vector<float>& to) {
    to.insert(to.end(), matrix, matrix + 16);
    for (int k = 0; k < 4; k++) to.push_back(float(cloth[k]));
    to.push_back(at);
  };
  add(l.of[level]);
  if (armed && away < GUN_REACH && l.of[GUN].size() < size_t(ROOM * EACH)) add(l.of[GUN]);
  return true;
}

const std::vector<float>& Crowd::at(int id, int level) const {
  static const std::vector<float> none;
  for (size_t k = 0; k < looks_.size(); k++)
    if (looks_[k] == id) return all_[k].of[level];
  return none;
}
}  // namespace people
