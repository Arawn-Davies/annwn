#include "builds.h"

#include <ctime>
#include <algorithm>
#include <chrono>
#include <cstdlib>
#include <thread>

#include "files.h"
#include "json.hpp"
#include "net.h"
#include "signed.h"
#ifndef _WIN32
#include <dirent.h>
#endif

namespace {
constexpr uint64_t PIECE = 1 << 20;
constexpr size_t KEEP = 2;

std::vector<std::string> namesIn(const std::string& dir) {
  std::vector<std::string> out;
#ifdef _WIN32
  std::error_code no;
  for (const auto& e : std::filesystem::directory_iterator(filePath(dir), no)) out.push_back(e.path().filename().u8string());
#else
  if (DIR* d = opendir(dir.c_str())) {
    while (const dirent* e = readdir(d)) out.push_back(e->d_name);
    closedir(d);
  }
#endif
  return out;
}

int64_t sizeOf(const std::string& file) {
  std::FILE* f = openFile(file, "rb");
  if (!f) return -1;
  const int64_t size = std::fseek(f, 0, SEEK_END) == 0 ? int64_t(std::ftell(f)) : -1;
  std::fclose(f);
  return size;
}

/** The end of a name that's a number and then `ending`, or 0. */
uint64_t numbered(const std::string& name, const std::string& ending) {
  if (name.size() <= ending.size() || name.compare(name.size() - ending.size(), std::string::npos, ending) != 0) return 0;
  const std::string n = name.substr(0, name.size() - ending.size());
  return n.size() < 16 && n.find_first_not_of("0123456789") == std::string::npos ? std::strtoull(n.c_str(), nullptr, 10) : 0;
}

void throwAway(const std::string& at) {
#if defined(__SWITCH__)
  removeFile(at);
#else
  std::error_code no;  // (a Mac's is a folder too, once it's been unpacked)
  std::filesystem::remove_all(filePath(at), no);
#endif
}

/** Those before the last two, and what was left of any that never came. */
void tidy(const builds::Shelf& shelf) {
  const auto here = builds::kept(shelf);
  if (here.empty()) return;
  for (const std::string& name : namesIn(shelf.dir)) {
    const uint64_t n = std::max({numbered(name, ".txt"), numbered(name, shelf.ending), numbered(name, ".part"), numbered(name, "")});
    if (!n || std::any_of(here.begin(), here.begin() + std::ptrdiff_t(std::min(KEEP, here.size())), [&](const auto& b) { return b.number == n; })) continue;
    throwAway(shelf.dir + name);
  }
}
}  // namespace

builds::Build builds::read(const Shelf& shelf, const std::string& text, const std::string& sig) {
  if (!signedby::good(shelf.modulus, text, sig)) return {};
  const auto line = [&](const std::string& name) {
    const size_t at = text.find("\n" + name + " ");
    if (at == std::string::npos) return std::string();
    const size_t from = at + name.size() + 2;
    return text.substr(from, text.find('\n', from) - from);
  };
  // (signed for another system, or for something else altogether: no more use than one that isn't)
  if (text.rfind("annwn build\n", 0) != 0 || line("system") != shelf.system) return {};
  Build b;
  b.number = std::strtoull(line("number").c_str(), nullptr, 10);
  b.size = std::strtoull(line("size").c_str(), nullptr, 10);
  b.version = line("version"), b.sha256 = line("sha256"), b.text = text, b.sig = sig, b.restart = line("restart") == "now";
  return b.size && b.sha256.size() == 64 ? b : Build{};
}

std::vector<builds::Build> builds::kept(const Shelf& shelf) {
  std::vector<Build> out;
  for (const std::string& name : namesIn(shelf.dir)) {
    const uint64_t n = numbered(name, ".txt");
    std::string said;
    if (!n || !wholeFile(shelf.dir + name, said)) continue;
    const size_t end = said.find('\n');
    if (end == std::string::npos) continue;
    const Build b = read(shelf, said.substr(end + 1), said.substr(0, end));
    if (b.number == n && sizeOf(shelf.file(b)) == int64_t(b.size)) out.push_back(b);
  }
  std::sort(out.begin(), out.end(), [](const Build& a, const Build& b) { return a.number > b.number; });
  return out;
}

bool builds::sound(const Shelf& shelf, const Build& b) {
  std::FILE* f = openFile(shelf.file(b), "rb");
  if (!f) return false;
  std::setvbuf(f, nullptr, _IONBF, 0);
  signedby::Sha256 h;
  std::string bytes(size_t(PIECE), '\0');
  while (const size_t n = std::fread(bytes.data(), 1, bytes.size(), f)) h.add(bytes.data(), n);
  std::fclose(f);
  return signedby::hex(h.done()) == b.sha256;
}

uint64_t builds::numberIn(const std::string& file) {
  const size_t name = file.find_last_of("/\\") + 1, end = file.rfind('.');
  return end == std::string::npos || end < name ? 0 : numbered(file.substr(name, end - name), "");
}

// The last build a game was told to start again for, and when that was ("came", once it's been started): asked.txt
static uint64_t askedFor(const builds::Shelf& shelf, std::string* when = nullptr) {
  std::string said;
  if (!wholeFile(shelf.dir + "asked.txt", said)) return 0;
  const size_t end = said.find(' ');
  if (when && end != std::string::npos) *when = said.substr(end + 1);
  return std::strtoull(said.c_str(), nullptr, 10);
}
static bool noteAsked(const builds::Shelf& shelf, uint64_t number, const std::string& when) {
  const std::string said = std::to_string(number) + " " + when;
  std::FILE* f = openFile(shelf.dir + "asked.txt", "wb");
  const bool wrote = f && std::fwrite(said.data(), 1, said.size(), f) == said.size();
  return f && std::fclose(f) == 0 && wrote;
}

uint64_t builds::again(const Shelf& shelf, const std::string& server, const std::string& key, uint64_t running) {
  if (!running) return 0;
  const net::Reply list = net::get(server + "game/latest.json", key);
  const auto all = nlohmann::json::parse(list.status == 200 ? list.body : "", nullptr, false);
  if (!all.is_object() || !all.contains(shelf.system) || !all[shelf.system].is_object()) return 0;
  const auto& mine = all[shelf.system];
  const auto word = [&](const char* name) { return mine.contains(name) && mine[name].is_string() ? mine[name].get<std::string>() : std::string(); };
  const Build b = read(shelf, word("text"), word("sig"));
  if (!b.restart || b.number <= running) return 0;
  return askedFor(shelf) == b.number || !noteAsked(shelf, b.number, std::to_string(std::time(nullptr))) ? 0 : b.number;
}

builds::Got builds::fetch(const Shelf& shelf, const std::string& server, const std::string& key, Going& going) {
  // (a piece that doesn't come is asked for again: Wi-Fi drops out)
  const auto ask = [&](const std::string& what, int tries) {
    net::Reply r;
    for (int k = 0; k < tries && !going.stop; k++) {
      if (k) std::this_thread::sleep_for(std::chrono::seconds(k));
      r = net::get(server + what, key);
      if (r.status && r.status < 500) break;
    }
    return r;
  };
  const net::Reply list = ask("game/latest.json", 1);
  if (list.status == 403) return {false, "The server doesn't know your key."};
  if (!list.status) return {false, "The server isn't answering (" + list.error + ")."};
  const auto all = nlohmann::json::parse(list.body, nullptr, false);
  if (list.status != 200 || !all.is_object()) return {false, "The server has no builds of the game to give."};
  const auto mine = all.find(shelf.system);
  if (mine == all.end() || !mine->is_object()) return {false, "The server has no build of the game for this."};
  const auto word = [&](const char* name) { return mine->contains(name) && (*mine)[name].is_string() ? (*mine)[name].get<std::string>() : std::string(); };
  const Build b = read(shelf, word("text"), word("sig"));
  if (!b.number) return {false, "The server's build isn't signed by Annwn's maker, so it was left alone."};
  const auto here = kept(shelf);
  if (!here.empty() && here[0].number >= b.number && sound(shelf, here[0])) return {};

  const std::string part = shelf.dir + std::to_string(b.number) + ".part";
  going.size = b.size;
  for (int go = 0; go < 2; go++) {
    // (carried on with, if it was cut off: it's all checked at the end)
    uint64_t have = uint64_t(std::max<int64_t>(sizeOf(part), 0));
    if (have > b.size) removeFile(part), have = 0;
    going.have = have;
    if (have < b.size) {
      std::FILE* f = openFile(part, "ab");
      if (!f) return {false, "The new build can't be written here."};
      std::setvbuf(f, nullptr, _IONBF, 0);
      std::string why;
      while (have < b.size && why.empty()) {
        const uint64_t want = std::min(PIECE, b.size - have);
        const net::Reply r = ask("game/" + b.sha256 + "?from=" + std::to_string(have) + "&size=" + std::to_string(want), 4);
        if (going.stop) why = "The new build's still to come.";
        else if (r.status != 200 || r.body.size() != want) why = "The new build stopped coming" + (r.error.empty() ? std::string() : " (" + r.error + ")") + ".";
        else if (std::fwrite(r.body.data(), 1, r.body.size(), f) != r.body.size()) why = "There's no room for the new build.";
        else going.have = have += want;
      }
      if (std::fclose(f) != 0 && why.empty()) why = "There's no room for the new build.";
      if (!why.empty()) return {false, why};
    }
    // checked as it was written, not as it came: then it's put on the shelf, and only then said to be there
    removeFile(shelf.file(b));
    if (renameFile(part, shelf.file(b)) != 0) return {false, "The new build can't be written here."};
    if (!sound(shelf, b)) {
      removeFile(shelf.file(b));
      continue;
    }
    std::FILE* f = openFile(shelf.dir + std::to_string(b.number) + ".txt", "wb");
    const std::string said = b.sig + "\n" + b.text;
    const bool wrote = f && std::fwrite(said.data(), 1, said.size(), f) == said.size();
    if ((f && std::fclose(f) != 0) || !wrote) return {false, "There's no room for the new build."};
    tidy(shelf);
    return {true, ""};
  }
  return {false, "The new build came damaged, twice."};
}

bool builds::startedAgain(const Shelf& shelf, uint64_t running) {
  std::string when;
  if (!running || askedFor(shelf, &when) != running || when == "came") return false;
  noteAsked(shelf, running, "came");
  // (no time: a build from before this one was asked)
  const long long since = when.empty() ? 0 : std::time(nullptr) - std::atoll(when.c_str());
  return since >= 0 && since < 600;
}
