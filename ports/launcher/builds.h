// The builds of the game kept on this machine, and fetching the latest from the server (server/release.ts puts them up).
// A build's kept as NUMBER.nro (or .exe, or .zip for a Mac), with what was said of it, and that saying signed, beside it in
// NUMBER.txt, which is written last: no .txt, no build. Two are kept, so there's always the one before. Nothing's ever
// written over: a power cut in the middle leaves the game that was there.
#pragma once
#include <atomic>
#include <cstdint>
#include <string>
#include <vector>

namespace builds {

struct Build {
  uint64_t number = 0, size = 0;  // (its number's when it was put up, in seconds)
  std::string version, sha256;
  std::string text, sig;  // what was said of it, and that signed
  bool restart = false;   // whoever's playing an older one is to start again for it
};

/** Where they're kept, for which system, and whose signature is taken. */
struct Shelf {
  std::string dir;      // ending in /
  std::string system;   // "switch"
  std::string ending;   // ".nro"
  std::string modulus;  // the signing key's public half (publickey.h)
  std::string file(const Build& b) const { return dir + std::to_string(b.number) + ending; }
};

/** What `text` says of a build for this shelf's system, if it's signed: else its number's 0. */
Build read(const Shelf& shelf, const std::string& text, const std::string& sig);
/** Those that are here, the newest first (whole, by their size: `sound` has a proper look). */
std::vector<Build> kept(const Shelf& shelf);
/** Whether its file's what was signed, every byte. */
bool sound(const Shelf& shelf, const Build& b);

/** How the fetching's going, for whoever's drawing. */
struct Going {
  std::atomic<uint64_t> have{0}, size{0};  // of the one that's coming
  std::atomic<bool> stop{false};           // give up
};
struct Got {
  bool fetched = false;  // there's a new one on the shelf
  std::string why;       // the server couldn't be asked, or the new one didn't come: what to tell the player ("" if it's all well)
};
/** Ask the server, and fetch the latest if it's newer than what's here. Takes as long as it takes: never on the thread that draws. */
Got fetch(const Shelf& shelf, const std::string& server, const std::string& key, Going& going);

/** The number of the build a file is ("…/builds/123.nro"), or 0: it isn't one of a shelf's. */
uint64_t numberIn(const std::string& file);
/** For the game, while it's played (build number `running`): the newer build on the server that says to start again for it,
 * or 0. Once for each, or one that won't come would have it start again for ever. */
uint64_t again(const Shelf& shelf, const std::string& server, const std::string& key, uint64_t running);

/** For the game as it starts (build number `running`): whether it's the one a game's just been started again for, and so
 * goes straight in and not to its title. The first time it's asked, and within minutes: not one started by hand. */
bool startedAgain(const Shelf& shelf, uint64_t running);

}  // namespace builds
