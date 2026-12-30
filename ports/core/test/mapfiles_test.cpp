// The map from a server (ports/core/src/mapfiles.h): fetched in pieces, kept on disk, and carried on with when the
// connection's bad. The server here is made up: a map of files, and what's wrong with it.
#include "../src/mapfiles.h"
#include "../src/onefile.h"
#include "../src/together.h"

#include <atomic>
#include <chrono>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <map>
#include <thread>
#include <zlib.h>

namespace fs = std::filesystem;
static int failed = 0;
static void check(bool ok, const char* what) {
  if (!ok) failed++, std::printf("FAILED: %s\n", what);
}

static std::map<std::string, std::string> files;
static std::atomic<int> asked{0}, down{0}, refuse{0};

static std::string gz(const std::string& s) {
  z_stream z{};
  deflateInit2(&z, 6, Z_DEFLATED, 16 + 15, 8, Z_DEFAULT_STRATEGY);
  std::string out(deflateBound(&z, uLong(s.size())) + 64, '\0');
  z.next_in = reinterpret_cast<Bytef*>(const_cast<char*>(s.data())), z.avail_in = uInt(s.size());
  z.next_out = reinterpret_cast<Bytef*>(&out[0]), z.avail_out = uInt(out.size());
  deflate(&z, Z_FINISH);
  out.resize(z.total_out);
  deflateEnd(&z);
  return out;
}

static net::Reply ask(const std::string& url) {
  asked++;
  net::Reply r;
  if (refuse) return r.status = 403, r;
  if (down > 0) return down--, r.error = "nothing answers there", r;
  const std::string root = "https://here/map/";
  std::string name = url.substr(root.size()), wanted;
  if (const size_t q = name.find("?v="); q != std::string::npos) wanted = name.substr(q + 3), name.resize(q);
  unsigned long at = 0, size = 0;
  if (const size_t p = wanted.find('&'); p != std::string::npos) std::sscanf(wanted.c_str() + p, "&from=%lu&size=%lu", &at, &size), wanted.resize(p);
  if (name == "index.json") {
    std::string j = "{\"files\":{";
    for (const auto& [n, b] : files) j += (j.back() == '{' ? "\"" : ",\"") + n + "\":[" + std::to_string(b.size()) + ",\"" + std::to_string(std::hash<std::string>()(b)) + "\"]";
    return r.status = 200, r.body = j + "}}", r;
  }
  const auto f = files.find(name);
  if (f == files.end()) return r.status = 404, r;
  if (wanted != std::to_string(std::hash<std::string>()(f->second))) return r.status = 409, r;
  if (!size) return r.status = 200, r.body = gz(f->second), r.squeezed = true, r;
  const std::string piece = f->second.substr(at, size);
  return r.status = 200, r.squeezed = at % 131072 == 0, r.body = r.squeezed ? gz(piece) : piece, r;  // (squeezed or not, as it likes)
}

int main() {
  const std::string keep = (fs::temp_directory_path() / ("annwn-test-" + std::to_string(std::chrono::steady_clock::now().time_since_epoch().count()))).generic_string() + "/";
  std::string big(3000000, '\0');
  for (size_t i = 0; i < big.size(); i++) big[i] = char((i * 2654435761u) >> 13);
  files = {{"world/pack.bin", big}, {"world/small.json", "{\"a\":1}"}, {"world-b/other.json", "[2]"}, {"world/empty.json", ""}};
  mapfiles::Server s{"https://here/", "k", keep};

  // a server that won't have you, and one that isn't there: said so, in words
  refuse = 1;
  std::string said;
  try { mapfiles::join(s, ask); } catch (const std::exception& e) { said = e.what(); }
  check(said.find("key") != std::string::npos, "a key it doesn't know is said to be the trouble");
  refuse = 0;

  mapfiles::join(s, ask);
  check(mapfiles::remote("https://here/map/world/x") && !mapfiles::remote("/a/b"), "what's on a server");
  check(mapfiles::there("https://here/map/world/pack.bin") && !mapfiles::there("https://here/map/world/none.bin"), "what it has, from its list");
  int before = asked;
  check(mapfiles::read("https://here/map/world/none.json").empty() && asked == before, "a file it hasn't got isn't asked for");
  check(mapfiles::read("https://here/map/world/small.json") == "{\"a\":1}", "a whole file, unsqueezed");
  check(mapfiles::read("https://here/map/world/../world-b/other.json") == "[2]", "a joined world, beside the first");
  check(mapfiles::read("https://here/map/world/empty.json").empty(), "an empty file");
  before = asked;
  check(mapfiles::read("https://here/map/world/small.json") == "{\"a\":1}" && asked == before, "asked for once: it's kept");

  auto f = MapFile::open("https://here/map/world/pack.bin");
  check(f != nullptr && MapFile::open("https://here/map/world/none.bin") == nullptr, "a big file opens; a missing one doesn't");
  std::vector<char> got(5000);
  before = asked;
  check(f->read(1234567, got.data(), got.size()) && !std::memcmp(got.data(), &big[1234567], got.size()), "a piece from its middle");
  check(asked == before + 1, "in one question");
  check(f->read(1234567 + 5000, got.data(), 2000) && asked == before + 1, "and what's beside it came with it");
  got.resize(1500000);
  check(f->read(1400000, got.data(), got.size()) && !std::memcmp(got.data(), &big[1400000], got.size()), "a long piece, over many");
  check(asked <= before + 3, "still in a question or two");
  check(f->read(big.size() - 10, got.data(), 10) && !std::memcmp(got.data(), &big[big.size() - 10], 10), "its very end");
  check(!f->read(big.size() - 5, got.data(), 10), "not past its end");

  // asked for without waiting
  before = asked;
  check(!f->here(300000, 1000), "not here yet, and it says so at once");
  for (int k = 0; k < 200 && !f->here(300000, 1000); k++) std::this_thread::sleep_for(std::chrono::milliseconds(5));
  check(f->here(300000, 1000) && asked == before + 1, "sent for, once, and here soon after");

  // many at once, for the same things: each asked for once
  files["world/a.json"] = std::string(100, 'a'), files["world/b.json"] = std::string(100, 'b');
  mapfiles::leave();
  mapfiles::join(s, ask);
  before = asked;
  mapfiles::soon({"https://here/map/world/a.json", "https://here/map/world/b.json", "https://here/map/world/none.json"});
  std::vector<std::thread> crowd;
  std::atomic<int> right{0};
  for (int k = 0; k < 16; k++) crowd.emplace_back([&, k] { right += mapfiles::read(k % 2 ? "https://here/map/world/a.json" : "https://here/map/world/b.json") == std::string(100, k % 2 ? 'a' : 'b'); });
  for (auto& t : crowd) t.join();
  check(right == 16 && asked == before + 2, "sixteen at once, two files, two questions");

  // from the disk, next time you play; and a piece spoilt there is fetched again
  f = MapFile::open("https://here/map/world/pack.bin");
  got.resize(5000);
  before = asked;
  check(f->read(1234567, got.data(), 5000) && asked == before, "next time it's read off the disk");
  mapfiles::leave();
  for (const auto& e : fs::recursive_directory_iterator(keep))
    if (e.is_regular_file()) {
      std::fstream io(e.path(), std::ios::in | std::ios::out | std::ios::binary);
      io.seekp(20);
      io.put('!'), io.put('?');
    }
  mapfiles::join(s, ask);
  f = MapFile::open("https://here/map/world/pack.bin");
  check(f->read(1234567, got.data(), 5000) && !std::memcmp(got.data(), &big[1234567], 5000), "a piece spoilt on the disk is fetched again, not believed");

  // a changed map: the new file, not the one kept
  files["world/small.json"] = "{\"a\":2}";
  mapfiles::leave();
  mapfiles::join(s, ask);
  check(mapfiles::read("https://here/map/world/small.json") == "{\"a\":2}", "a file that's changed on the server is fetched afresh");

  // playing, with the server gone for a bit: it waits and carries on
  mapfiles::playing(true);
  down = 3;
  files["world/late.json"] = "late";
  f = MapFile::open("https://here/map/world/pack.bin");
  check(f->read(2900000, got.data(), 100) && !std::memcmp(got.data(), &big[2900000], 100), "the server gone and back: what was asked for still comes");
  check(!mapfiles::progress().trouble, "and there's no trouble once it's back");

  // the map changed under it: said so, even playing (it'd be asked for ever, and never come)
  files["world/new.json"] = "one";
  mapfiles::leave();
  mapfiles::join(s, ask);
  mapfiles::playing(true);
  files["world/new.json"] = "two";
  said.clear();
  try { mapfiles::read("https://here/map/world/new.json"); } catch (const std::exception& e) { said = e.what(); }
  check(said.find("changed") != std::string::npos, "a map changed while it's played is said to have been");

  // asked whether they're here yet, without waiting
  files["world/x.jpg"] = "x", files["world/y.jpg"] = "y";
  mapfiles::leave();
  mapfiles::join(s, ask);
  const std::vector<std::string> pictures{"https://here/map/world/x.jpg", "https://here/map/world/y.jpg", "https://here/map/world/none.jpg"};
  check(!mapfiles::here(pictures), "not here yet");
  for (int k = 0; k < 200 && !mapfiles::here(pictures); k++) std::this_thread::sleep_for(std::chrono::milliseconds(5));
  check(mapfiles::here(pictures), "and then they are");

  // quitting while it's gone: nobody's left waiting for ever
  fs::remove_all(keep);
  mapfiles::leave();
  mapfiles::join(s, ask);
  mapfiles::playing(true);
  f = MapFile::open("https://here/map/world/pack.bin");
  down = 1 << 20;
  std::atomic<bool> out{false};
  std::thread stuck([&] { check(!f->read(0, got.data(), 100), "let go with nothing"); out = true; });
  for (int k = 0; k < 400 && !mapfiles::progress().trouble; k++) std::this_thread::sleep_for(std::chrono::milliseconds(5));
  check(mapfiles::progress().trouble, "it's known the server isn't answering");
  mapfiles::leave();
  stuck.join();
  check(out, "quitting lets go of whoever's waiting");
  down = 0;

  // no more kept than it's told
  s.most = 1000000;
  mapfiles::join(s, ask);
  f = MapFile::open("https://here/map/world/pack.bin");
  for (uint64_t at = 0; at + 1000 < big.size(); at += 200000) check(f->read(at, got.data(), 1000), "read along it");
  uint64_t kept = 0;
  for (const auto& e : fs::recursive_directory_iterator(keep)) if (e.is_regular_file()) kept += e.file_size();
  check(kept <= 1100000 && kept > 300000, "what's kept stays within its limit");
  mapfiles::leave();
  fs::remove_all(keep);

  // the game in one file (server/onefile.ts makes the same)
  {
    const std::string path = fs::temp_directory_path().generic_string() + "/annwn-one-test.exe";
    const std::string rules(5000, 'r');
    uLongf n = compressBound(uLong(rules.size()));
    std::string z(n, '\0');
    compress(reinterpret_cast<Bytef*>(&z[0]), &n, reinterpret_cast<const Bytef*>(rules.data()), uLong(rules.size()));
    z.resize(n);
    const std::string list = "{\"files\":{\"logic.js\":[2," + std::to_string(n) + ",5000]},\"server\":\"https://here/\",\"key\":\"k\"}";
    const uint32_t size = uint32_t(list.size());
    std::ofstream(path, std::ios::binary) << "MZ" << z << list << std::string(reinterpret_cast<const char*>(&size), 4) << "ANNWNONE";
    check(onefile::open(path) && onefile::server() == "https://here/" && onefile::key() == "k", "whose copy it is");
    check(mapfiles::read("own:/logic.js") == rules && mapfiles::there("own:/logic.js") && !mapfiles::there("own:/none"), "the rules, from inside the program");
    std::ofstream(path, std::ios::binary) << "MZ and nothing else in it";
    check(!onefile::open(path), "a program by itself");
    fs::remove(path);
  }

  // a folder, as ever
  const std::string dir = fs::temp_directory_path().generic_string() + "/annwn-plain-test.bin";
  std::ofstream(dir, std::ios::binary) << "0123456789";
  auto p = MapFile::open(dir);
  char five[5];
  check(p && !p->remote() && p->here(3, 5) && p->read(3, five, 5) && !std::memcmp(five, "34567", 5), "a file in a folder, a piece");
  check(mapfiles::read(dir) == "0123456789" && mapfiles::there(dir) && !mapfiles::there(dir + "x") && mapfiles::read(dir + "x").empty(), "and whole");
  p.reset();
  fs::remove(dir);

  // a console's card, where looking through a folder of thousands is slow: what's kept is in a list of its own (kept.txt)
  {
    files = {{"world/pack.bin", big}, {"world/small.json", "{\"a\":1}"}};
    const std::string card = fs::temp_directory_path().generic_string() + "/annwn-card-test/";
    fs::remove_all(card);
    mapfiles::Server c{"https://here/", "k", card};
    c.listed = true, c.piece = 256 * 1024, c.askers = 3;
    const auto count = [&] {
      int n = 0;
      for (const auto& e : fs::recursive_directory_iterator(card)) n += e.is_regular_file() && e.path().filename() != "kept.txt";
      return n;
    };
    std::vector<char> bit(100);
    const auto look = [&](int piece) {
      const auto m = MapFile::open("https://here/map/world/pack.bin");
      return m->read(uint64_t(piece) * 262144 + 7, bit.data(), bit.size()) && !std::memcmp(bit.data(), &big[size_t(piece) * 262144 + 7], bit.size());
    };
    mapfiles::join(c, ask);
    check(look(0) && look(1) && look(2) && mapfiles::read("https://here/map/world/small.json") == "{\"a\":1}", "pieces of another size");
    check(count() == 4, "kept in as many files");
    mapfiles::leave();
    before = 0;
    asked = 0;
    mapfiles::join(c, ask);
    check(look(1) && look(0) && asked == 1, "the next time they're there, known from the list");
    mapfiles::leave();
    // (less room now than they take: whichever was longest ago goes, the third)
    c.most = 256 * 1024 * 5 / 2;
    mapfiles::join(c, ask);
    asked = 0;
    check(look(0) && look(1) && asked == 0, "the ones last wanted are kept");
    check(look(2) && asked == 1, "the one longest unused had gone");
    mapfiles::leave();
    // (cut off in the middle of a line, and with a file gone that it names)
    std::ofstream(card + "kept.txt", std::ios::app) << "0123456789ab";
    for (const auto& e : fs::recursive_directory_iterator(card))
      if (e.is_regular_file() && e.path().filename() != "kept.txt") fs::remove(e.path());
    c.most = uint64_t(1) << 30;
    mapfiles::join(c, ask);
    check(look(0) && look(1), "a list that's wrong does no harm");
    mapfiles::leave();
    // (half of what's free on the card at most)
    c.spare = 256 * 1024 * 2 + 20000;
    fs::remove_all(card);
    mapfiles::join(c, ask);
    check(look(0) && look(1) && look(2) && look(3), "read all the same");
    check(count() <= 2, "no more kept than there's room for");
    mapfiles::leave();
    fs::remove_all(card);
  }

  // held up for a while (the Switch's keyboard is over the game): the server's told you're still here, and nothing twice
  {
    const std::string was = "{\"id\":\"a1\",\"t\":5,\"s\":{\"x\":1},\"say\":[\"hello\"],\"world\":{\"id\":\"w\",\"n\":4,\"tell\":[[\"b\",1]]},\"day\":{\"time\":3},\"after\":2}";
    const std::string still = stillHere(was);
    check(still.find("hello") == std::string::npos && still.find("tell") == std::string::npos && still.find("day") == std::string::npos, "nothing said again");
    check(still.find("\"id\":\"a1\"") != std::string::npos && still.find("\"s\":{\"x\":1}") != std::string::npos && still.find("\"n\":4") != std::string::npos, "where you are, and what you've heard");
    check(stillHere("").empty() && stillHere("{\"bye\":true,\"id\":\"a1\"}").empty(), "nothing before you've come, or once you've gone");
  }

  std::printf(failed ? "%d failed\n" : "map files: all good\n", failed);
  return failed ? 1 : 0;
}
