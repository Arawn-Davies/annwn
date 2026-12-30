#include "mapfiles.h"

#include <zlib.h>

#include <algorithm>
#include <chrono>
#include <condition_variable>
#include <cstring>
#include <deque>
#include <fstream>
#include <list>
#include <mutex>
#include <set>
#include <sstream>
#include <stdexcept>
#include <thread>
#include <unordered_map>

#include "files.h"
#include "json.hpp"
#include "onefile.h"
#include "threads.h"

#ifndef __SWITCH__
namespace fs = std::filesystem;
#endif
using Clock = std::chrono::steady_clock;
using Bytes = std::shared_ptr<const std::string>;

namespace {

constexpr uint64_t RUN = 1024 * 1024;        // bytes next to each other, asked for in one question at most
constexpr uint64_t WHOLE = ~uint64_t(0);     // (a piece's number: all of a file)
constexpr size_t RECENT = 32 * 1024 * 1024;  // bytes of what was last read, held in memory
constexpr int BESIDE = 2;                    // of those, not for the ground, while the ground's being fetched
constexpr auto PATIENCE = std::chrono::seconds(30);  // at the start: how long a server's given to answer

/** How soon something's wanted: waited for by the ground itself or the start; by the scenery; or for later on. */
enum Soon { FIRST, NEXT, LATER };

struct File {
  uint64_t size = 0;
  std::string stamp;  // when it was made, as the server has it
  std::string id;     // this file, as it is now: another once it's changed
};

/** Some pieces, side by side, being asked for. */
struct Job {
  std::string name;
  uint64_t first = 0, count = 1;
  Soon soon = LATER;
  bool going = false;
};

std::string idOf(const std::string& name, uint64_t size, const std::string& stamp) {
  uint64_t h = 1469598103934665603ull;
  for (const unsigned char c : name + "\n" + std::to_string(size) + "\n" + stamp) h = (h ^ c) * 1099511628211ull;
  char out[17];
  std::snprintf(out, sizeof out, "%016llx", static_cast<unsigned long long>(h));
  return out;
}

bool unsqueeze(const std::string& in, std::string& out, uint64_t size) {
  out.assign(size_t(size), '\0');
  z_stream z{};
  if (inflateInit2(&z, 16 + 15) != Z_OK) return false;
  z.next_in = reinterpret_cast<Bytef*>(const_cast<char*>(in.data()));
  z.avail_in = uInt(in.size());
  z.next_out = reinterpret_cast<Bytef*>(out.empty() ? nullptr : &out[0]);
  z.avail_out = uInt(out.size());
  const int r = inflate(&z, Z_FINISH);
  const bool good = r == Z_STREAM_END && z.total_out == size;
  inflateEnd(&z);
  return good;
}

std::mutex tickLock;
std::function<void()> tick;
std::thread::id tickThread;

struct Store {
  mapfiles::Server server;
  mapfiles::Ask ask;
  std::unordered_map<std::string, File> files;

  std::mutex lock;
  std::condition_variable changed;
  bool over = false, playing = false, trouble = false;
  bool shut = false;    // the game's closing: nothing's waited for
  int turn = 0;         // goes up when whoever's waiting is let go
  std::string failure;  // given up on (at the start): why
  std::deque<std::shared_ptr<Job>> queue[3];  // by how soon they're wanted (Soon)
  int going[3] = {0, 0, 0};                   // and how many of each are being asked for
  std::unordered_map<std::string, std::shared_ptr<Job>> jobs;  // by the pieces they'll bring
  uint64_t fetched = 0;
  // what's kept on disk: each piece's size there and when it was last wanted
  struct Kept {
    uint64_t bytes = 0, used = 0;
    bool touched = false;
  };
  std::unordered_map<std::string, Kept> kept;
  uint64_t total = 0, clock = 0;
  std::FILE* list = nullptr;  // (listed: kept.txt, a line added for each thing put by or first wanted again)
  // and what was last read, in memory
  std::list<std::pair<std::string, Bytes>> recent;
  std::unordered_map<std::string, std::list<std::pair<std::string, Bytes>>::iterator> recentAt;
  size_t recentBytes = 0;

  ~Store() {
    if (list) std::fclose(list);
  }
  std::string keyOf(const File& f, uint64_t k) const { return f.id + (k == WHOLE ? "-w" : "-" + std::to_string(k)); }
  std::string pathOf(const std::string& key) const { return server.keep + key.substr(0, 2) + "/" + key; }

  // --- (all of these with the lock held) ---
  void remember(const std::string& key, Bytes b) {
    if (recentAt.count(key)) return;
    recentBytes += b->size();
    recent.emplace_front(key, std::move(b));
    recentAt[key] = recent.begin();
    while (recentBytes > RECENT && recent.size() > 1) {
      recentBytes -= recent.back().second->size();
      recentAt.erase(recent.back().first);
      recent.pop_back();
    }
  }
  bool have(const std::string& key) const { return recentAt.count(key) || kept.count(key); }
  void forget(const std::string& key) {
    const auto k = kept.find(key);
    if (k == kept.end()) return;
    total -= k->second.bytes;
    kept.erase(k);
    note(key, 0);
    removeFile(pathOf(key));
  }
  /** On the card's list: this many bytes of it are kept, as of now (none: it's gone). */
  void note(const std::string& key, uint64_t bytes) {
    if (!list) return;
    std::fprintf(list, "%s %llu\n", key.c_str(), static_cast<unsigned long long>(bytes));
    std::fflush(list);
  }
  /** Down to nine tenths of what it may keep, the longest unused gone first. */
  void trim() {
    if (total <= server.most) return;
    std::vector<std::pair<uint64_t, std::string>> old;
    for (const auto& [key, k] : kept) old.emplace_back(k.used, key);
    std::sort(old.begin(), old.end());
    for (const auto& [used, key] : old) {
      if (total <= server.most / 10 * 9) break;
      forget(key);
    }
  }
  /** Pieces `a` to `b` of a file sent for, those that aren't here or on their way. */
  void want(const std::string& name, const File& f, uint64_t a, uint64_t b, Soon soon) {
    std::shared_ptr<Job> run;
    bool more = false;
    for (uint64_t k = a;; k++) {
      const std::string key = keyOf(f, k);
      const auto going = jobs.find(key);
      if (going != jobs.end() || have(key)) {
        run.reset();
        if (going != jobs.end() && !going->second->going && soon < going->second->soon) {  // (wanted sooner than it was)
          const auto j = going->second;
          auto& from = queue[j->soon];
          from.erase(std::find(from.begin(), from.end(), j));
          j->soon = soon;
          queue[soon].push_back(j);
        }
      } else {
        if (!run || run->count >= std::max<uint64_t>(1, RUN / server.piece)) {
          run = std::make_shared<Job>();
          run->name = name;
          run->first = k;
          run->soon = soon;
          queue[soon].push_back(run);
          more = true;
        } else
          run->count++;
        jobs[key] = run;
      }
      if (k == b) break;
    }
    if (more) changed.notify_all();
  }

  // --- (and these without it) ---
  /** A piece off the disk: none if it's not there, or not as it was written. */
  Bytes fromDisk(const std::string& key, const File& f, uint64_t k) {
    std::ifstream in(filePath(pathOf(key)), std::ios::binary);
    std::stringstream ss;
    ss << in.rdbuf();
    const std::string raw = ss.str();
    if (raw.size() < 5) return nullptr;
    uint32_t sum = 0;
    std::memcpy(&sum, &raw[raw.size() - 4], 4);
    if (uint32_t(crc32(0, reinterpret_cast<const Bytef*>(raw.data()), uInt(raw.size() - 4))) != sum) return nullptr;
    const std::string body = raw.substr(1, raw.size() - 5);
    const uint64_t size = sizeOf(f, k);
    if (raw[0] == 'g') {
      std::string out;
      return unsqueeze(body, out, size) ? std::make_shared<const std::string>(std::move(out)) : nullptr;
    }
    return body.size() == size ? std::make_shared<const std::string>(body) : nullptr;
  }
  uint64_t toDisk(const std::string& key, char how, const char* data, size_t n) {
    const std::string path = pathOf(key), beside = server.listed ? path : path + ".new";
    makeFolder(path.substr(0, path.rfind('/') + 1));
    uint32_t sum = uint32_t(crc32(0, reinterpret_cast<const Bytef*>(&how), 1));
    sum = uint32_t(crc32(sum, reinterpret_cast<const Bytef*>(data), uInt(n)));
    {
      std::ofstream out(filePath(beside), std::ios::binary | std::ios::trunc);
      out.put(how);
      out.write(data, std::streamsize(n));
      out.write(reinterpret_cast<const char*>(&sum), 4);
      out.close();
      if (!out) return removeFile(beside), 0;  // (a full disk: held in memory, and fetched again another time)
    }
    if (server.listed) return n + 5;  // (cut off half-way, its sum's wrong, and it's fetched again)
    removeFile(path);  // (Windows won't rename over a file)
    if (renameFile(beside, path) != 0) return removeFile(beside), 0;
    return n + 5;
  }
  uint64_t sizeOf(const File& f, uint64_t k) const { return k == WHOLE ? f.size : std::min(server.piece, f.size - k * server.piece); }

  /** A worker: takes the next thing wanted, asks till it's got, and puts it by. */
  void work() {
    std::unique_lock<std::mutex> g(lock);
    for (;;) {
      std::deque<std::shared_ptr<Job>>* from = nullptr;
      changed.wait(g, [&] {
        // (the connection's shared by all that's asked for at once: with the scenery's dozen, the ground got a twelfth of it)
        const bool room = !going[FIRST] || going[NEXT] + going[LATER] < BESIDE;
        from = !queue[FIRST].empty() ? &queue[FIRST] : !room ? nullptr : !queue[NEXT].empty() ? &queue[NEXT] : !queue[LATER].empty() ? &queue[LATER] : nullptr;
        return over || from;
      });
      if (over) return;
      const std::shared_ptr<Job> job = from->front();
      from->pop_front();
      job->going = true;
      const struct Counted {
        int& n;
        explicit Counted(int& of) : n(of) { n++; }
        ~Counted() { n--; }
      } counted(going[job->soon]);
      const File f = files.at(job->name);
      const bool whole = job->first == WHOLE;
      const uint64_t part = server.piece, at = whole ? 0 : job->first * part, size = whole ? f.size : std::min(f.size, (job->first + job->count) * part) - at;
      // (which file, as the list had it; and a piece of it by where it is: an address of its own, that nothing on the
      // way treats specially, as it might a request for a range)
      const std::string url = server.url + "map/" + job->name + "?v=" + f.stamp + (whole ? "" : "&from=" + std::to_string(at) + "&size=" + std::to_string(size));
      const auto began = Clock::now();
      auto wait = std::chrono::milliseconds(250);
      const int mine = turn;
      for (;;) {
        g.unlock();
        net::Reply r = ask(url);
        const uint64_t came = r.body.size();
        std::string body;
        bool good = r.status == 200;
        if (good && r.squeezed) good = unsqueeze(r.body, body, size);
        else if (good) good = r.body.size() == size, body = whole ? r.body : std::move(r.body);
        std::vector<std::pair<std::string, uint64_t>> wrote;
        std::vector<std::pair<std::string, Bytes>> got;
        if (good) {
          for (uint64_t i = 0; i < job->count; i++) {
            const std::string key = keyOf(f, whole ? WHOLE : job->first + i);
            if (whole) {
              wrote.emplace_back(key, toDisk(key, r.squeezed ? 'g' : 'p', r.body.data(), r.body.size()));
              got.emplace_back(key, std::make_shared<const std::string>(std::move(body)));
            } else {
              const size_t from = size_t(i * part), n = std::min(size_t(part), body.size() - from);
              wrote.emplace_back(key, toDisk(key, 'p', body.data() + from, n));
              got.emplace_back(key, std::make_shared<const std::string>(body, from, n));
            }
          }
        }
        g.lock();
        if (good) {
          fetched += came;
          trouble = false;
          for (auto& [key, bytes] : wrote)
            if (bytes) {
              total += bytes - kept[key].bytes;
              kept[key] = {bytes, ++clock, true};
              note(key, bytes);
            }
          for (auto& [key, b] : got) remember(key, b), jobs.erase(key);
          trim();
          changed.notify_all();
          break;
        }
        if (over) return;
        trouble = true;
        const bool refused = r.status == 401 || r.status == 403, stale = r.status == 409;
        if (turn != mine || stale || (!playing && (refused || r.status == 404 || Clock::now() - began > PATIENCE))) {
          // given up on: whoever wants it is told (or was let go of already)
          if (turn == mine)
            failure = stale ? "The map's been changed on its server. Start Annwn again to have the new one."
                      : refused ? "The map's server doesn't know your key any more." : r.status ? "The map's server can't give a file it should have (" + job->name + ", answer " + std::to_string(r.status) + ")."
                                                                                              : "The map's server isn't answering: " + r.error + ".";
          for (uint64_t i = 0; i < job->count; i++) jobs.erase(keyOf(f, whole ? WHOLE : job->first + i));
          changed.notify_all();
          break;
        }
        changed.wait_for(g, wait, [&] { return over || turn != mine; });
        if (over) return;
        wait = std::min(wait * 2, std::chrono::milliseconds(3000));
      }
    }
  }

  /** A piece, waited for. None if it's let go; at the start, a server that doesn't answer throws. */
  Bytes piece(const std::string& name, const File& f, uint64_t k) {
    const std::string key = keyOf(f, k);
    const bool ticks = [] { std::lock_guard<std::mutex> t(tickLock); return tick && tickThread == std::this_thread::get_id(); }();
    std::unique_lock<std::mutex> g(lock);
    const int mine = turn;
    for (;;) {
      if (over || shut || turn != mine) return nullptr;
      if (const auto r = recentAt.find(key); r != recentAt.end()) {
        recent.splice(recent.begin(), recent, r->second);
        return recent.front().second;
      }
      if (const auto d = kept.find(key); d != kept.end()) {
        d->second.used = ++clock;
        const bool touch = !d->second.touched;
        d->second.touched = true;
        if (touch) note(key, d->second.bytes);
        g.unlock();
        Bytes b = fromDisk(key, f, k);
#ifndef __SWITCH__
        if (b && touch && !server.listed) {  // (when it was last wanted, for the next time you play)
          std::error_code no;
          fs::last_write_time(filePath(pathOf(key)), fs::file_time_type::clock::now(), no);
        }
#endif
        g.lock();
        if (b) return remember(key, b), b;
        forget(key);  // (spoilt: fetched again)
        continue;
      }
      if (!failure.empty()) throw std::runtime_error(failure);
      want(name, f, k, k, k == WHOLE ? FIRST : NEXT);
      if (ticks) {
        changed.wait_for(g, std::chrono::milliseconds(50));
        g.unlock();
        tick();
        g.lock();
      } else
        changed.wait(g);
    }
  }

  /** What's on the card from before, by its list: each line a thing and its size, the last about it the one that counts,
   * and the longest unused first. (What it names that isn't there, or not whole, is found out when it's wanted.) */
  void lookThroughList(const std::set<std::string>& ids) {
    const std::string at = server.keep + "kept.txt";
    std::unordered_map<std::string, std::pair<uint64_t, uint64_t>> found;  // its size, and its line
    uint64_t line = 0;
    {
      std::ifstream in(filePath(at));
      std::string text;
      for (; std::getline(in, text); line++) {
        const size_t gap = text.find(' ');
        if (gap == std::string::npos || gap < 18 || text[16] != '-' || text.find_first_not_of("0123456789", gap + 1) != std::string::npos || gap + 1 == text.size()) continue;
        found[text.substr(0, gap)] = {std::strtoull(text.c_str() + gap + 1, nullptr, 10), line};
      }
    }
    std::vector<std::pair<uint64_t, std::string>> order;
    for (const auto& [key, is] : found) {
      if (!is.first) continue;
      if (ids.count(key.substr(0, 16))) order.emplace_back(is.second, key);
      else removeFile(pathOf(key));  // (a file since changed on the server)
    }
    std::sort(order.begin(), order.end());
    for (const auto& [when, key] : order) kept[key] = {found[key].first, ++clock, false}, total += found[key].first;
    // (written out afresh: a line each)
    if (std::FILE* fresh = openFile(at, "wb")) {
      for (const auto& [when, key] : order) std::fprintf(fresh, "%s %llu\n", key.c_str(), static_cast<unsigned long long>(found[key].first));
      std::fclose(fresh);
    }
    list = openFile(at, "ab");
    server.most = std::min(server.most, total + (server.spare ? server.spare : bytesFree(server.keep)) / 2);
  }
  /** What's on the disk from before. */
  void lookOver() {
    makeFolder(server.keep);
    std::set<std::string> ids;
    for (const auto& [name, f] : files) ids.insert(f.id);
    if (server.listed) lookThroughList(ids);
#ifndef __SWITCH__
    else lookThroughFolders(ids);
#endif
    trim();
  }
#ifndef __SWITCH__
  void lookThroughFolders(const std::set<std::string>& ids) {
    std::error_code no;
    std::vector<std::pair<fs::file_time_type, std::pair<std::string, uint64_t>>> found;
    for (const auto& dir : fs::directory_iterator(filePath(server.keep), no)) {
      if (!dir.is_directory(no)) continue;
      for (const auto& e : fs::directory_iterator(dir.path(), no)) {
        const std::string key = e.path().filename().string();
        // (a file since changed on the server, or one cut off as it was written)
        if (key.size() < 18 || key.find('.') != std::string::npos || !ids.count(key.substr(0, 16))) {
          std::error_code gone;
          if (key.size() >= 18 && key[16] == '-') fs::remove(e.path(), gone);
          continue;
        }
        found.push_back({e.last_write_time(no), {key, uint64_t(e.file_size(no))}});
      }
    }
    std::sort(found.begin(), found.end());
    for (const auto& [when, k] : found) kept[k.first] = {k.second, ++clock, false}, total += k.second;
  }
#endif
};

std::mutex storeLock;
std::shared_ptr<Store> theStore;
std::shared_ptr<Store> store() {
  std::lock_guard<std::mutex> g(storeLock);
  return theStore;
}

/** A file's name in the server's list, from its address: "../" done away with. "" if it's not on this server. */
std::string nameOf(const Store& s, const std::string& path) {
  const std::string root = s.server.url + "map/";
  if (path.compare(0, root.size(), root) != 0) return "";
  std::vector<std::string> parts;
  std::stringstream in(path.substr(root.size()));
  for (std::string p; std::getline(in, p, '/');) {
    if (p == "..") {
      if (!parts.empty()) parts.pop_back();
    } else if (!p.empty() && p != ".")
      parts.push_back(p);
  }
  std::string out;
  for (const auto& p : parts) out += (out.empty() ? "" : "/") + p;
  return out;
}

}  // namespace

void mapfiles::join(const Server& server, Ask ask) {
  leave();
  auto s = std::make_shared<Store>();
  s->server = server;
  s->ask = ask ? std::move(ask) : Ask([key = server.key](const std::string& url) { return net::get(url, key); });
  // its list of files (asked for more than once: a home connection drops one now and then)
  net::Reply r;
  for (int go = 0; go < 4 && r.status != 200; go++) {
    if (go) std::this_thread::sleep_for(std::chrono::milliseconds(300 << go));
    r = s->ask(server.url + "map/index.json");
    if (r.status == 401 || r.status == 403) throw std::runtime_error("The map's server doesn't know your key. Ask whoever gave you the game for a new link.");
  }
  if (!r.status) throw std::runtime_error("Annwn can't reach the map's server: " + r.error + ".");
  if (r.status != 200) throw std::runtime_error("The map's server isn't ready (it answered " + std::to_string(r.status) + ").");
  std::string text = r.body;
  if (r.squeezed) {
    // (its size isn't known beforehand: gzip's own last four bytes say)
    uint32_t size = 0;
    if (r.body.size() > 18) std::memcpy(&size, &r.body[r.body.size() - 4], 4);
    if (size > (256u << 20) || !unsqueeze(r.body, text, size)) throw std::runtime_error("The map's list of files came spoilt.");
  }
  const auto j = nlohmann::json::parse(text, nullptr, false);
  if (!j.is_object() || !j.contains("files") || !j["files"].is_object()) throw std::runtime_error("What's at that address isn't an Annwn server.");
  for (const auto& [name, f] : j["files"].items()) {
    if (!f.is_array() || f.size() < 2 || !f[0].is_number_unsigned() || !f[1].is_string()) continue;
    File file;
    file.size = f[0].get<uint64_t>();
    file.stamp = f[1].get<std::string>();
    file.id = idOf(name, file.size, file.stamp);
    s->files[name] = file;
  }
  s->lookOver();
  for (int k = 0; k < s->server.askers; k++) Worker(Work::Fetch, [s] { s->work(); }).detach();  // (never waited for: a question can take half a minute to give up)
  std::lock_guard<std::mutex> g(storeLock);
  theStore = s;
}

void mapfiles::letGo() {
  if (const auto s = store()) {
    std::lock_guard<std::mutex> g(s->lock);
    s->turn++;
    s->shut = true;
    s->playing = false;
    s->failure.clear();
    for (auto& queue : s->queue) {
      for (const auto& j : queue)
        for (uint64_t i = 0; i < j->count; i++) s->jobs.erase(s->keyOf(s->files.at(j->name), j->first == WHOLE ? WHOLE : j->first + i));
      queue.clear();
    }
    s->changed.notify_all();
  }
}

void mapfiles::leave() {
  letGo();
  std::shared_ptr<Store> s;
  {
    std::lock_guard<std::mutex> g(storeLock);
    s.swap(theStore);
  }
  if (!s) return;
  std::lock_guard<std::mutex> g(s->lock);
  s->over = true;
  s->changed.notify_all();
}

void mapfiles::playing(bool now) {
  if (const auto s = store()) {
    std::lock_guard<std::mutex> g(s->lock);
    s->playing = now;
    s->shut = false;
    s->failure.clear();
  }
}

void mapfiles::whileWaiting(std::function<void()> t) {
  std::lock_guard<std::mutex> g(tickLock);
  tick = std::move(t);
  tickThread = std::this_thread::get_id();
}

void mapfiles::stillWaiting() {
  std::function<void()> t;
  {
    std::lock_guard<std::mutex> g(tickLock);
    if (tickThread == std::this_thread::get_id()) t = tick;
  }
  if (t) t();
}

bool mapfiles::remote(const std::string& path) { return path.rfind("https://", 0) == 0 || path.rfind("http://", 0) == 0; }

/** What's inside the program itself (onefile.h). */
static bool own(const std::string& path) { return path.rfind("own:/", 0) == 0; }

bool mapfiles::there(const std::string& path) {
  if (own(path)) return onefile::has(path.substr(5));
  if (!remote(path)) return fileThere(path);
  const auto s = store();
  return s && s->files.count(nameOf(*s, path));
}

std::string mapfiles::read(const std::string& path) {
  if (own(path)) return onefile::read(path.substr(5));
  if (!remote(path)) {
    std::ifstream f(filePath(path), std::ios::binary);
    std::stringstream ss;
    ss << f.rdbuf();
    return ss.str();
  }
  const auto s = store();
  if (!s) return "";
  const std::string name = nameOf(*s, path);
  const auto f = s->files.find(name);
  if (f == s->files.end() || !f->second.size) return "";
  const Bytes b = s->piece(name, f->second, WHOLE);
  return b ? *b : std::string();
}

void mapfiles::soon(const std::vector<std::string>& paths, bool first) {
  const auto s = store();
  if (!s) return;
  std::lock_guard<std::mutex> g(s->lock);
  for (const auto& path : paths) {
    const std::string name = nameOf(*s, path);
    const auto f = s->files.find(name);
    if (f != s->files.end() && f->second.size) s->want(name, f->second, WHOLE, WHOLE, first ? FIRST : LATER);
  }
}

bool mapfiles::here(const std::vector<std::string>& paths) {
  const auto s = store();
  if (!s) return true;
  bool all = true;
  {
    std::lock_guard<std::mutex> g(s->lock);
    for (const auto& path : paths) {
      const auto f = s->files.find(nameOf(*s, path));
      if (f != s->files.end() && f->second.size) all &= s->have(s->keyOf(f->second, WHOLE));
    }
  }
  if (!all) soon(paths);
  return all;
}

mapfiles::Progress mapfiles::progress() {
  Progress p;
  if (const auto s = store()) {
    std::lock_guard<std::mutex> g(s->lock);
    p.fetched = s->fetched;
    p.waiting = int(s->jobs.size());
    p.trouble = s->trouble;
  }
  return p;
}

// --- a big file, in pieces ---

struct MapFile::Lock {
  std::mutex m;
  uint64_t size = 0;
};

std::unique_ptr<MapFile> MapFile::open(const std::string& path) {
  std::unique_ptr<MapFile> f(new MapFile());
  if (!mapfiles::remote(path)) {
    f->file_ = openFile(path, "rb");
    if (!f->file_) return nullptr;
    f->lock_ = std::make_unique<Lock>();
    return f;
  }
  const auto s = store();
  if (!s) return nullptr;
  f->name_ = nameOf(*s, path);
  if (!s->files.count(f->name_)) return nullptr;
  return f;
}

MapFile::~MapFile() {
  if (file_) std::fclose(file_);
}

bool MapFile::read(uint64_t at, void* to, size_t n) {
  if (!n) return true;
  if (file_) {
    std::lock_guard<std::mutex> g(lock_->m);
#ifdef _WIN32
    if (_fseeki64(file_, int64_t(at), SEEK_SET) != 0) return false;
#else
    if (fseeko(file_, off_t(at), SEEK_SET) != 0) return false;
#endif
    return std::fread(to, 1, n, file_) == n;
  }
  const auto s = store();
  if (!s) return false;
  const auto f = s->files.find(name_);
  if (f == s->files.end() || at + n > f->second.size) return false;
  const uint64_t part = s->server.piece, a = at / part, b = (at + n - 1) / part;
  if (b > a) {  // (all of it asked for together, not a piece at a time)
    std::lock_guard<std::mutex> g(s->lock);
    s->want(name_, f->second, a, b, NEXT);
  }
  for (uint64_t k = a; k <= b; k++) {
    const Bytes p = s->piece(name_, f->second, k);
    if (!p) return false;
    const uint64_t from = std::max(at, k * part), end = std::min(at + n, k * part + p->size());
    std::memcpy(static_cast<char*>(to) + (from - at), p->data() + (from - k * part), size_t(end - from));
  }
  return true;
}

bool MapFile::ask(uint64_t at, size_t n, bool now) {
  if (file_ || !n) return true;
  const auto s = store();
  if (!s) return true;  // (there's nothing to wait for: reading it says so)
  const auto f = s->files.find(name_);
  if (f == s->files.end() || at + n > f->second.size) return true;
  std::lock_guard<std::mutex> g(s->lock);
  bool all = true;
  const uint64_t part = s->server.piece, a = at / part, b = (at + n - 1) / part;
  for (uint64_t k = a; k <= b; k++) all &= s->have(s->keyOf(f->second, k));
  if (!all) s->want(name_, f->second, a, b, now ? NEXT : LATER);
  return all;
}

bool MapFile::here(uint64_t at, size_t n) { return ask(at, n, true); }
void MapFile::soon(uint64_t at, size_t n) { ask(at, n, false); }
