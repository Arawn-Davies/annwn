// Everybody's walking, worked out here and by the rules: the same, to a millionth. src/npc/walkers.test.ts builds this and
// gives it, a line at a time, what each was given and what the rules made of it.
#include "../src/people.h"

#include <cassert>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

using namespace people;

static bool near(double a, double b) { return (std::isnan(a) && std::isnan(b)) || std::fabs(a - b) < 1e-6; }

int main() {
  Strides strides{};
  int ways = 0, stopped = 0, steps = 0, feet = 0, line = 0;
  for (std::string text; std::getline(std::cin, text);) {
    line++;
    std::istringstream words(text);
    std::string what, word;
    words >> what;
    std::vector<double> v;
    while (words >> word) v.push_back(std::strtod(word.c_str(), nullptr));
    double row[ROW] = {};
    const auto same = [&](double got, double want) {
      if (near(got, want)) return;
      std::printf("line %d (%s): %.9f, not %.9f\n", line, what.c_str(), got, want);
      std::exit(1);
    };
    if (what == "strides") {
      assert(v.size() == 9);
      strides = Strides::from(v.data());
    } else if (what == "way") {
      for (int k = 0; k <= OFF_Z; k++) row[k] = v[size_t(k)];
      const double* a = &v[OFF_Z + 1];
      double t = a[0], x = a[3], z = a[4];
      const bool on = walk(row, t, a[1], a[2], x, z);
      same(on, a[5]);
      if (on) same(t, a[6]), same(x, a[7]), same(z, a[8]), ways++;
      else stopped++;
    } else if (what == "stride") {
      for (int k = 0; k < 4; k++) row[WAS_X + k] = v[size_t(k)];
      const double pose = stride(row, v[4], v[5], v[6], v[7], int(v[8]), strides);
      for (int k = 0; k < 4; k++) same(row[WAS_X + k], v[size_t(9 + k)]);
      same(pose, v[13]);
      steps++;
    } else if (what == "foot") {
      row[FOOT_X] = v[0], row[FOOT_Z] = v[1], row[LOOKS] = v[2];
      same(footing(row, v[3], v[4], v[5]), v[6]);
      same(row[FOOT_X], v[7]), same(row[FOOT_Z], v[8]), same(row[LOOKS], v[9]);
      feet++;
    }
  }
  assert(ways > 40 && stopped > 1 && steps > 100 && feet == 80);

  // stood where they are, facing the way they face, the size they are (THREE's makeRotationY, columns first)
  float m[16];
  stand(m, 3, 4, 5, 0.7, 2);
  const float want[16] = {2 * std::cos(0.7f), 0, -2 * std::sin(0.7f), 0, 0, 2, 0, 0, 2 * std::sin(0.7f), 0, 2 * std::cos(0.7f), 0, 3, 4, 5, 1};
  for (int k = 0; k < 16; k++) assert(std::fabs(m[k] - want[k]) < 1e-6);

  // put where there's room: the finest shape near you, and a coarser one if that's full; what they carry, near enough to see
  Crowd crowd;
  const double cloth[4] = {1, 2, 3, 4};
  assert(crowd.put(300, m, 5.25, cloth, 2, false) && crowd.at(300, 0).size() == Crowd::EACH && crowd.at(300, 0)[20] == -6.25f && crowd.at(300, 0)[16] == 1);
  assert(crowd.put(300, m, 5.25, cloth, 20, true) && crowd.at(300, 2)[20] == -6 && crowd.at(300, Crowd::GUN).size() == Crowd::EACH);
  assert(crowd.put(300, m, 5.25, cloth, 200, true) && crowd.at(300, 4).size() == Crowd::EACH && crowd.at(300, Crowd::GUN).size() == Crowd::EACH);
  for (int k = 0; k < Crowd::ROOM; k++) assert(crowd.put(300, m, 0, cloth, 1, false));
  assert(crowd.at(300, 0).size() == size_t(Crowd::ROOM * Crowd::EACH) && crowd.at(300, 1).size() == Crowd::EACH);
  for (int k = 0; k < 5 * Crowd::ROOM; k++) crowd.put(300, m, 0, cloth, 1, false);
  assert(!crowd.put(300, m, 0, cloth, 1, false));
  crowd.clear();
  assert(crowd.at(300, 0).empty() && crowd.put(300, m, 0, cloth, 1, false));
  std::printf("people: %d on their way, %d at its end, %d strides and %d footings the same as the rules'\n", ways, stopped, steps, feet);
}
