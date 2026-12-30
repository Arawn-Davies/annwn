// What the script puts there live is left out of the maps' captured scenery (captured.h), and nothing else is, a
// station's signs among them.
#include <cstdio>

#include "../src/captured.h"

static int failed = 0;
static void check(bool ok, const std::string& what) {
  if (!ok) std::printf("FAIL: %s\n", what.c_str()), failed++;
}

int main() {
  for (const char* name : {"sheep", "body", "bus stop poles", "hull", "sail"}) check(capturedLive(name, 1, 1, 1), std::string(name) + " is left out");
  for (const char* name : {"railway", "platforms", "sign:Yr Hebog", "maidOfHarlech:boom:left", "landmark:clockTower", "tile:0_0:1", "buildings:walls", "bodywork", ""})
    check(!capturedLive(name, 1, 1, 1), std::string(name) + " stays");
  check(capturedLive("sign", 0.88f, 1.08f, 0.05f), "a bus stop's flag is left out");
  check(!capturedLive("sign", 4.08f, 1.08f, 0.05f) && !capturedLive("sign", 2.48f, 1.28f, 0.05f) && !capturedLive("sign", 0.08f, 3.6f, 0.08f), "a station's signs and their posts stay");
  if (!failed) std::puts("captured: all good");
  return failed ? 1 : 0;
}
