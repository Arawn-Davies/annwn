#include "onefile.h"

#include <zlib.h>

#include <cstdlib>
#include <cstring>
#include <fstream>
#include <map>

#include "files.h"
#include "json.hpp"
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>  // (here, not in a header: it takes words like "near" and "far" for itself)
#endif

namespace {
struct Part {
  uint64_t at = 0, size = 0, raw = 0;
};
struct Inside {
  std::string program, server, key;
  std::map<std::string, Part> parts;
};
/** (made when it's first asked for: that's before main, as the program finds its data) */
Inside& in() {
  static Inside one;
  return one;
}
}  // namespace

std::string onefile::program() {
  if (const char* other = std::getenv("ARDUDWY_ONE")) return other;
#ifdef _WIN32
  std::wstring at(32768, L'\0');
  const DWORD n = GetModuleFileNameW(nullptr, at.data(), DWORD(at.size()));
  if (!n || n >= at.size()) return "";
  at.resize(n);
  return std::filesystem::path(at).u8string();
#elif defined(__linux__)
  return "/proc/self/exe";
#else
  return "";
#endif
}

bool onefile::open(const std::string& path) {
  std::ifstream f(filePath(path), std::ios::binary | std::ios::ate);
  if (!f) return false;
  const uint64_t whole = uint64_t(f.tellg());
  char tail[12];
  if (whole < sizeof tail || !f.seekg(std::streamoff(whole - sizeof tail)) || !f.read(tail, sizeof tail) || std::memcmp(tail + 4, "ANNWNONE", 8) != 0) return false;
  uint32_t size = 0;
  std::memcpy(&size, tail, 4);
  if (size > whole - sizeof tail || size > (1u << 24)) return false;
  std::string text(size, '\0');
  if (!f.seekg(std::streamoff(whole - sizeof tail - size)) || !f.read(text.data(), size)) return false;
  const auto j = nlohmann::json::parse(text, nullptr, false);
  if (!j.is_object() || !j.contains("files") || !j["files"].is_object()) return false;
  Inside found;
  for (const auto& [name, p] : j["files"].items()) {
    if (!p.is_array() || p.size() != 3) return false;
    const Part part{p[0].get<uint64_t>(), p[1].get<uint64_t>(), p[2].get<uint64_t>()};
    if (part.at > whole || part.size > whole - part.at || part.raw > (uint64_t(1) << 30)) return false;
    found.parts[name] = part;
  }
  found.program = path;
  found.server = j.value("server", std::string());
  found.key = j.value("key", std::string());
  in() = std::move(found);
  return true;
}

bool onefile::has(const std::string& name) { return in().parts.count(name) > 0; }

std::string onefile::read(const std::string& name) {
  const auto p = in().parts.find(name);
  if (p == in().parts.end()) return "";
  std::string z(size_t(p->second.size), '\0'), out(size_t(p->second.raw), '\0');
  std::ifstream f(filePath(in().program), std::ios::binary);
  if (!f.seekg(std::streamoff(p->second.at)) || !f.read(z.data(), std::streamsize(z.size()))) return "";
  uLongf n = uLongf(out.size());
  if (out.empty() || uncompress(reinterpret_cast<Bytef*>(out.data()), &n, reinterpret_cast<const Bytef*>(z.data()), uLong(z.size())) != Z_OK || n != out.size()) return "";
  return out;
}

const std::string& onefile::server() { return in().server; }
const std::string& onefile::key() { return in().key; }
