// A field's told from the rest of the ground by its colour (cover.h), as dark or light as it's drawn and to the byte its
// colour's kept in; and the colours are the game's own.
#include <cstdio>
#include <fstream>
#include <sstream>
#include <string>

#include "../src/cover.h"

static int failed = 0;
static void check(bool ok, const char* what, unsigned hex) {
  if (!ok) std::printf("FAIL: %s (%06x)\n", what, hex), failed++;
}

int main() {
  std::stringstream look;
  look << std::ifstream("src/shared/look.ts").rdbuf();
  const std::string text = look.str();
  const auto from = text.find("COVER_COLOURS"), to = text.find("};", from);
  const std::string colours = text.substr(from, to - from);
  int classes = 0;
  for (size_t k = colours.find("0x"); k != std::string::npos; k = colours.find("0x", k + 2)) classes++;
  check(classes == int(sizeof COVER_HEX / sizeof *COVER_HEX), "as many colours as the game has", unsigned(classes));
  char hex[16];
  std::snprintf(hex, sizeof hex, "field: 0x%06x", COVER_HEX[0]);
  check(colours.find(hex) != std::string::npos, "the field's is the game's", COVER_HEX[0]);
  for (unsigned c : COVER_HEX) {
    std::snprintf(hex, sizeof hex, "0x%06x", c);
    check(colours.find(hex) != std::string::npos, "each is one of the game's", c);
    const auto linear = [](unsigned v) { const float x = float(v & 255) / 255; return x <= 0.04045f ? x / 12.92f : std::pow((x + 0.055f) / 1.055f, 2.4f); };
    for (float light : {0.82f, 0.9f, 1.0f, 1.1f, 1.18f}) {
      const auto kept = [&](unsigned v) { return std::round(linear(v) * light * 255) / 255; };
      check(isField(kept(c >> 16), kept(c >> 8), kept(c)) == (c == COVER_HEX[0]), "a field, and nothing else, is a field", c);
    }
  }
  if (!failed) std::puts("cover: all good");
  return failed ? 1 : 0;
}
