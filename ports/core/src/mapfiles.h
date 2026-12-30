// A map's files, wherever it is: in a folder, or on a server (a path starting https://). From a server they're fetched
// as they're needed, a piece at a time, and kept on disk up to a limit, so what's been seen once comes from there.
#pragma once
#include <cstdint>
#include <cstdio>
#include <functional>
#include <memory>
#include <string>
#include <vector>

#include "net.h"

namespace mapfiles {

struct Server {
  std::string url;                      // ending in '/': the maps are under url + "map/"
  std::string key;                      // yours, that it knows you by
  std::string keep;                     // the folder for what's been fetched, ending in '/'
  uint64_t most = uint64_t(6) << 30;    // bytes of it at most: the longest unused goes first
  uint64_t piece = 64 * 1024;           // a big file's fetched and kept in pieces of this many bytes
  int askers = 12;                      // questions at once
  // A console's card is slow to look through a folder and to make a file: what's kept there is in a list of its own
  // (kept.txt), a piece is written once, not beside itself and renamed, and half of what's free is the most it takes.
  bool listed = false;
  uint64_t spare = 0;                   // (what's free there, if it isn't to be asked: a test's)
};
/** How it asks (net::get; a test's own). */
using Ask = std::function<net::Reply(const std::string& url)>;

/** Read from this server from now on: its list of files read first. Throws, in words for the player, if it can't. */
void join(const Server& server, Ask ask = {});
/** The game's closing (or going to another region): whoever's waiting for something is let go, and it reads as missing. */
void letGo();
/** And no more is read from the server. */
void leave();
/** Starting (or going to another region): a server that doesn't answer is given up on after a while, and what's being
 * read throws. Once playing, never: it's asked again till it does. */
void playing(bool now);
/** Called on this thread, a few times a second, while it waits for something (to keep the window alive). */
void whileWaiting(std::function<void()> tick);
/** Something else is taking a while on this thread: the same call. */
void stillWaiting();

bool remote(const std::string& path);
bool there(const std::string& path);
/** Whether these can all be read whole without waiting. Those that can't are sent for: ask again later. */
bool here(const std::vector<std::string>& paths);
/** All of a file, or "" if there isn't one ("own:/logic.js": one inside the program itself, onefile.h). */
std::string read(const std::string& path);
/** These will be wanted, whole: several fetched at once, `first` before any scenery, else after it. */
void soon(const std::vector<std::string>& paths, bool first = false);

struct Progress {
  uint64_t fetched = 0;  // bytes from the server, this time
  int waiting = 0;       // pieces asked for and not here yet
  bool trouble = false;  // the server isn't answering, and is being asked again
};
Progress progress();

}  // namespace mapfiles

/** A big file, read in pieces. */
class MapFile {
 public:
  /** None if there isn't one. */
  static std::unique_ptr<MapFile> open(const std::string& path);
  ~MapFile();
  MapFile(const MapFile&) = delete;
  MapFile& operator=(const MapFile&) = delete;
  /** `n` bytes from `at` on, waited for if they're to be fetched; on any thread. */
  bool read(uint64_t at, void* to, size_t n);
  /** Whether that wouldn't have to wait. If it would, it's sent for: ask again next frame. */
  bool here(uint64_t at, size_t n);
  /** That'll be wanted: sent for, after whatever's wanted now. */
  void soon(uint64_t at, size_t n);
  /** Read in from a server (several at once then go faster than one after another). */
  bool remote() const { return !file_; }

 private:
  MapFile() = default;
  bool ask(uint64_t at, size_t n, bool now);
  std::FILE* file_ = nullptr;
  struct Lock;
  std::unique_ptr<Lock> lock_;
  std::string name_;
};
