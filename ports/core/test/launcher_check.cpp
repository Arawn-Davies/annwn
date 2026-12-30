// The launcher's fetching, without its window, for server/release.test.ts: what it did is printed.
//   launcher_check fetch DIR SYSTEM ENDING MODULUS SERVER KEY
//   launcher_check good MODULUS TEXT SIG     whether that's signed
//   launcher_check again DIR SYSTEM ENDING MODULUS SERVER KEY RUNNING     whether the game at RUNNING should start again
//   launcher_check hangup SERVER     two questions, hung up, and a third, hung up
//   launcher_check came DIR RUNNING     whether that's the build a game has just been started again for
#include <cstdio>
#include <string>

#include "../../launcher/builds.h"
#include "../../launcher/signed.h"
#include "net.h"

int main(int argc, char** argv) {
  const std::string what = argc > 1 ? argv[1] : "";
  if (what == "good" && argc == 5) return std::puts(signedby::good(argv[2], argv[3], argv[4]) ? "yes" : "no"), 0;
  if (what == "again" && argc == 9) {
    const uint64_t n = builds::again({argv[2], argv[3], argv[4], argv[5]}, argv[6], argv[7], builds::numberIn(argv[8]));
    return n ? std::printf("again %llu\n", (unsigned long long)n) : std::puts("no"), 0;
  }
  if (what == "hangup" && argc == 3) {
    const std::string at = argv[2];
    net::get(at + "one", ""), net::get(at + "two", "");
    net::hangUp();
    net::get(at + "three", "");
    net::hangUp();
    return std::getchar(), 0;  // (still going till it's told: what's closed was closed by that)
  }
  if (what == "came" && argc == 4) return std::puts(builds::startedAgain({argv[2], "", "", ""}, builds::numberIn(argv[3])) ? "straight in" : "no"), 0;
  if (what != "fetch" || argc != 8) return 2;
  const builds::Shelf shelf{argv[2], argv[3], argv[4], argv[5]};
  builds::Going going;
  const builds::Got got = builds::fetch(shelf, argv[6], argv[7], going);
  std::printf("%s|%s", got.fetched ? "fetched" : "not", got.why.c_str());
  for (const auto& b : builds::kept(shelf)) std::printf("|%s %s", b.version.c_str(), builds::sound(shelf, b) ? "sound" : "damaged");
  std::puts("");
  return 0;
}
