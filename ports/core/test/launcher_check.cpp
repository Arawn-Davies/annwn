// The launcher's fetching, without its window, for server/release.test.ts: what it did is printed.
//   launcher_check fetch DIR SYSTEM ENDING MODULUS SERVER KEY
//   launcher_check good MODULUS TEXT SIG     whether that's signed
#include <cstdio>
#include <string>

#include "../../launcher/builds.h"
#include "../../launcher/signed.h"

int main(int argc, char** argv) {
  const std::string what = argc > 1 ? argv[1] : "";
  if (what == "good" && argc == 5) return std::puts(signedby::good(argv[2], argv[3], argv[4]) ? "yes" : "no"), 0;
  if (what != "fetch" || argc != 8) return 2;
  const builds::Shelf shelf{argv[2], argv[3], argv[4], argv[5]};
  builds::Going going;
  const builds::Got got = builds::fetch(shelf, argv[6], argv[7], going);
  std::printf("%s|%s", got.fetched ? "fetched" : "not", got.why.c_str());
  for (const auto& b : builds::kept(shelf)) std::printf("|%s %s", b.version.c_str(), builds::sound(shelf, b) ? "sound" : "damaged");
  std::puts("");
  return 0;
}
