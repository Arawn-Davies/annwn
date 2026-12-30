// What's on the ground, told from the colour it's drawn in: the desktop maps keep no more of the land cover than that.
// Header only, for the test (ports/core/test/cover_test.cpp).
#pragma once

#include <cmath>

/** The classes' colours (src/shared/look.ts COVER_COLOURS), farmland and meadows (`field`) first. */
constexpr unsigned COVER_HEX[] = {0x7b964c, 0x5d7b42, 0x657f48, 0x6e9a46, 0x6d6a3c, 0x3d5530, 0x58684a, 0xcdbf90, 0x7b776d, 0x9c9379, 0x3e4144, 0x8e877a, 0x8f8b84};

/** Whether ground of this colour (linear light) is a field: which class's red and blue, for its green, are nearest. (Its
 * brightness varies from place to place, all three together.) */
inline bool isField(float r, float g, float b) {
  constexpr int N = int(sizeof COVER_HEX / sizeof *COVER_HEX);
  static const auto ratios = [] {
    struct { float r[N], b[N]; } out{};
    const auto linear = [](unsigned v) { const float c = float(v & 255) / 255; return c <= 0.04045f ? c / 12.92f : std::pow((c + 0.055f) / 1.055f, 2.4f); };
    for (int k = 0; k < N; k++) {
      const float g = linear(COVER_HEX[k] >> 8);
      out.r[k] = linear(COVER_HEX[k] >> 16) / g, out.b[k] = linear(COVER_HEX[k]) / g;
    }
    return out;
  }();
  if (g <= 0) return false;
  int best = 0;
  float least = 1e9f;
  for (int k = 0; k < N; k++) {
    const float dr = r / g - ratios.r[k], db = b / g - ratios.b[k], d = dr * dr + db * db;
    if (d < least) least = d, best = k;
  }
  return best == 0;
}
