#include "skirt.h"

#include <algorithm>
#include <cmath>
#include <vector>

namespace {

constexpr double PI = 3.14159265358979323846, APART = 0.1;  // (each hip joint from the middle, metres)

struct V3 {
  double x, y, z;
};
double smoothstep(double x, double lo, double hi) {
  const double t = std::clamp((x - lo) / (hi - lo), 0.0, 1.0);
  return t * t * (3 - 2 * t);
}
V3 unit(V3 v) {
  const double l = std::sqrt(v.x * v.x + v.y * v.y + v.z * v.z), i = l > 0 ? 1 / l : 1;
  return {v.x * i, v.y * i, v.z * i};
}
V3 mix(V3 a, V3 b, double t) { return {a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t}; }

struct Limb {
  V3 at, turn;
  const float* m;
  V3 out(V3 v) const { return {m[0] * v.x + m[3] * v.y + m[6] * v.z, m[1] * v.x + m[4] * v.y + m[7] * v.z, m[2] * v.x + m[5] * v.y + m[8] * v.z}; }
  V3 in(V3 v) const { return {m[0] * v.x + m[1] * v.y + m[2] * v.z, m[3] * v.x + m[4] * v.y + m[5] * v.z, m[6] * v.x + m[7] * v.y + m[8] * v.z}; }
};

}  // namespace

bool drapeSkirt(const float* cut, size_t size, const float* pose, float* position, float* normal, size_t room) {
  constexpr size_t HEAD = 16;
  if (size < HEAD) return false;
  const int columns = int(cut[0]), roundN = int(cut[1]), rows = int(cut[2]), levelsN = int(cut[3]);
  const double length = cut[4], covered = cut[5], loose = cut[6], fold = cut[7], pleats = cut[8], low = cut[10], step = cut[11], tableStep = cut[14];
  const bool wrapped = cut[9] != 0;
  const int bodyRows = int(cut[12]), turns = int(cut[13]), tableN = int(cut[15]);
  if (columns < 3 || rows < 2 || levelsN < 1 || bodyRows < 2 || turns < 3 || tableN < 2 || roundN < 2) return false;
  if (size != HEAD + size_t(levelsN) + size_t(tableN) * 4 + size_t(bodyRows) * size_t(turns) || room != size_t(columns) * size_t(rows) * 3) return false;
  const int across = (columns - 2 * roundN) / 2;
  const float *levels = cut + HEAD, *table = levels + levelsN, *far = table + size_t(tableN) * 4;

  Limb limb[3];
  for (int k = 0; k < 3; k++) {
    const float* p = pose + 15 * k;
    limb[k] = {{p[0], p[1], p[2]}, {p[3], p[4], p[5]}, p + 6};
  }
  const Limb &left = limb[0], &right = limb[1], &torso = limb[2];
  const double swing = pose[45];

  struct Thigh {
    double wide, thick, front, square;
  };
  const auto thigh = [&](double r) {
    const double at = std::clamp(r / tableStep, 0.0, tableN - 1.001), u = at - int(at);
    const float *a = table + 4 * int(at), *b = a + 4;
    return Thigh{a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, a[3] + (b[3] - a[3]) * u};
  };
  // a point of the cloth out of a thigh it's in
  const auto pushedBy = [&](const Limb& leg, double side, V3& v) {
    if (std::abs(leg.turn.x) < 0.05) return;
    V3 l = leg.in({v.x - side * APART - leg.at.x, v.y - leg.at.y, v.z - leg.at.z});
    const double least = 1 - smoothstep(l.y, -0.05, 0.03);
    if (least < 0.3) return;
    const Thigh t = thigh(std::max(0.0, -l.y));
    const double x = l.x / t.wide, z = l.z / (l.z < 0 ? t.front : t.thick), s = std::sin(2 * std::atan2(z, x));
    const double inside = std::sqrt(x * x + z * z) / (1 + t.square * s * s);
    if (inside < 0.3 || inside >= least) return;
    l.x *= least / inside;
    l.z *= least / inside;
    const V3 o = leg.out(l);
    v = {o.x + side * APART + leg.at.x, o.y + leg.at.y, o.z + leg.at.z};
  };
  // the cloth over the body at a height and a turn, and which way it faces there
  const auto overBody = [&](double y, double angle, V3& here, V3& out) {
    const double up = std::clamp((y - low) / step, 0.0, bodyRows - 1.001);
    const int j = int(up);
    const double v = up - j;
    double around = std::fmod(angle * turns / (2 * PI), double(turns));
    if (around < 0) around += turns;
    const int i = int(around);
    const double u = around - i;
    const auto cell = [&](int row, int turn) { return double(far[row * turns + ((i + turn + turns) % turns)]); };
    const auto along = [&](int row) { return cell(row, 0) * (1 - u) + cell(row, 1) * u; };
    const double a = along(j), b = along(j + 1), R = a + (b - a) * v, rising = (b - a) / step;
    const auto steep = [&](int row) { return ((cell(row, 1) - cell(row, -1)) * (1 - u) + (cell(row, 2) - cell(row, 0)) * u) * (turns / (4 * PI)); };
    const double side = steep(j) * (1 - v) + steep(j + 1) * v, c = std::cos(angle), s = std::sin(angle);
    here = {c * R, y, s * R};
    out = unit({R * c + side * s, -rising * R, R * s - side * c});
  };

  struct At {
    double x, z, u, w, s;
  };
  static thread_local std::vector<At> at;
  at.resize(size_t(columns));
  for (int j = 0; j < rows; j++) {
    const bool hem = j == rows - 1;  // (the cloth turned under: a little up, and inside)
    const double r = levels[std::min(j, levelsN - 1)] - (hem ? 0.012 : 0);
    const double down = smoothstep(r, -0.035, 0.06);  // how far it's the legs' shape here, not the body's
    const double deep = std::max(0.0, r);
    const Thigh t = thigh(deep);
    const double td = t.thick / std::max(0.4, std::cos(((left.turn.x - right.turn.x) / 2) * down)), tw = t.wide;
    const double from = covered - 0.03, spread = from < length ? std::clamp((deep - from) / (length - from), 0.0, 1.0) : 0;
    const double shift = swing * loose * 0.52 * spread * spread;
    const double slack = loose * spread * (0.55 + 0.45 * spread) - (hem ? 0.005 : 0) - (j == 0 ? 0.006 : 0);
    // each thigh's middle at this level; both seen square on, down the middle of the two of them
    V3 mid[2];
    for (int k = 0; k < 2; k++) {
      const Limb& leg = limb[k];
      const double turn = leg.turn.x * down, out = leg.turn.z * down, drop = std::cos(turn) * deep;
      mid[k] = {(k ? APART : -APART) + leg.at.x + std::sin(out) * drop, leg.at.y - std::cos(out) * drop, leg.at.z - std::sin(turn) * deep};
    }
    const V3 &a = mid[0], &b = mid[1];
    const double bow = ((left.turn.x + right.turn.x) / 2) * down, c = std::cos(bow), s = std::sin(bow);
    const double za = (a.z * c - a.y * s) / td, zb = (b.z * c - b.y * s) / td, ya = a.z * s + a.y * c, yb = b.z * s + b.y * c, xa = a.x / tw, xb = b.x / tw;
    // the cloth leaves one thigh for the other where it's square to the line between them
    const double between = std::atan2(zb - za, xb - xa), rounder = 0.06 * (1 - smoothstep(deep, 0.02, 0.2));
    for (int i = 0; i < columns; i++) {
      int k = i;
      double angle, share;
      if (k < across) angle = between - PI / 2, share = double(k) / across;
      else if ((k -= across) < roundN) angle = between - PI / 2 + (PI * k) / roundN, share = 1;
      else if ((k -= roundN) < across) angle = between + PI / 2, share = 1 - double(k) / across;
      else angle = between + PI / 2 + (PI * (k - across)) / roundN, share = 0;
      const double s2 = std::sin(2 * angle), full = 1 + t.square * s2 * s2, u = std::cos(angle) * full, w = std::sin(angle) * full;
      const double round = w > 0 ? 4 * share * (1 - share) * rounder : 0, wide = std::sqrt((u / tw) * (u / tw) + (w / td) * (w / td));
      At& v = at[size_t(i)];
      v.u = u / tw / wide;
      v.w = w / td / wide;
      double clear = slack + shift * v.u;
      if (pleats) clear += fold * (deep / length) * (0.5 + 0.5 * std::cos((2 * PI * pleats * i) / columns));
      if (wrapped && i * 2 >= across && i * 2 < 2 * across + roundN) clear += 0.005;
      v.x = (xa + (xb - xa) * share + u) * tw + v.u * clear;
      v.z = (za + (zb - za) * share + w * (1 + round) * (w < 0 ? t.front / t.thick : 1)) * td + v.w * clear;
      v.s = ya + (yb - ya) * share + 0.22 * std::abs(shift) * (1 + (shift > 0 ? 1 : shift < 0 ? -1 : 0) * v.u);
    }
    for (int i = 0; i < columns; i++) {
      const At& v = at[size_t(i)];
      V3 p = {v.x, v.s * c - v.z * s, v.s * s + v.z * c}, q = {v.u, -v.w * s, v.w * c};
      if (pleats && deep > 0) {
        // (each fold's own slope)
        const At &before = at[size_t((i + columns - 1) % columns)], &after = at[size_t((i + 1) % columns)];
        double x = after.z - before.z, z = -(after.x - before.x);
        if (x * v.u + z * v.w < 0) x = -x, z = -z;
        q = unit({x, -z * s, z * c});
      }
      if (down < 1) {
        // the body's shape above the hips, turned with it, in the same direction from the middle
        V3 here, out;
        overBody(-r, std::atan2(v.z, v.x), here, out);
        if (j == 0) here = {here.x - 0.009 * out.x, here.y - 0.009 * out.y, here.z - 0.009 * out.z};
        here = torso.out(here);
        here = {here.x + torso.at.x, here.y + torso.at.y, here.z + torso.at.z};
        p = mix(here, p, down);
        q = unit(mix(torso.out(out), q, down));
      }
      if (r > -0.085) pushedBy(left, -1, p), pushedBy(right, 1, p);
      const size_t n = 3 * (size_t(j) * size_t(columns) + size_t(i));
      const float turned = hem ? -1.0f : 1.0f;
      position[n] = float(p.x), position[n + 1] = float(p.y), position[n + 2] = float(p.z);
      normal[n] = turned * float(q.x), normal[n + 1] = turned * float(q.y), normal[n + 2] = turned * float(q.z);
    }
  }
  return true;
}
