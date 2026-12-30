// What was about when the web game's scenery was captured into the desktop maps (ports/capture.sh), and that the script now
// puts there itself, live: the sheep, the boats at their moorings, the bus stops and whoever was waiting at them. The
// captured ones stood there for good, even with the boat sailed away. Header only, for the test (captured_test.cpp).
#pragma once

#include <cmath>
#include <set>
#include <string>

/** Whether an object of the map's, by its name and its shape's size, is one of those: left out. */
inline bool capturedLive(const std::string& name, float width, float height, float depth) {
  static const std::set<std::string> live{
      "sheep", "bus stop poles", "bus stop flags", "body",  // (body: whoever's waiting)
      "hull", "gunwale", "seats", "oarShaft", "deck", "cabin", "seat", "handlebars", "outboard", "windscreen", "inboard", "mast", "boom", "sail", "rigging", "pennant",
  };
  if (live.count(name)) return true;
  // a bus stop's flag, among the stations' signs
  const auto is = [](float a, float b) { return std::fabs(a - b) < 0.02f; };
  return name == "sign" && is(width, 0.88f) && is(height, 1.08f) && is(depth, 0.05f);
}
