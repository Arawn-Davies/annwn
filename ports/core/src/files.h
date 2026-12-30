// Files by their paths as the game has them (UTF-8), for the platform's own file calls. Windows takes
// paths in wide characters (else in the system's code page, so a folder with a ï or a ŵ in its name isn't
// found); everywhere else a UTF-8 path is the path.
#pragma once
#include <cstdint>
#include <cstdio>
#include <string>
#ifdef __SWITCH__
#include <sys/stat.h>
#include <sys/statvfs.h>
#else
#include <filesystem>
#endif

#ifdef _WIN32
/** A path for std::ifstream, std::ofstream and std::filesystem. */
inline std::filesystem::path filePath(const std::string& utf8) { return std::filesystem::u8path(utf8); }
inline std::FILE* openFile(const std::string& utf8, const char* mode) {
  const std::wstring m(mode, mode + std::char_traits<char>::length(mode));
  return _wfopen(filePath(utf8).c_str(), m.c_str());
}
inline int removeFile(const std::string& utf8) { return _wremove(filePath(utf8).c_str()); }
inline int renameFile(const std::string& from, const std::string& to) { return _wrename(filePath(from).c_str(), filePath(to).c_str()); }
#else
inline const std::string& filePath(const std::string& utf8) { return utf8; }
inline std::FILE* openFile(const std::string& utf8, const char* mode) { return std::fopen(utf8.c_str(), mode); }
inline int removeFile(const std::string& utf8) { return std::remove(utf8.c_str()); }
inline int renameFile(const std::string& from, const std::string& to) { return std::rename(from.c_str(), to.c_str()); }
#endif

/** All of a file, in one go: false, and nothing, if it can't be read. (By a stream it's 1 KB at a time on the Switch, each
 * a question to its card: a 256 KB piece of the map was 256 of them.) */
inline bool wholeFile(const std::string& utf8, std::string& out) {
  out.clear();
  std::FILE* f = openFile(utf8, "rb");
  if (!f) return false;
  std::setvbuf(f, nullptr, _IONBF, 0);
  long size = -1;
  if (std::fseek(f, 0, SEEK_END) == 0) size = std::ftell(f);
  bool good = size >= 0 && std::fseek(f, 0, SEEK_SET) == 0;
  if (good && size > 0) {
    out.resize(size_t(size));
    good = std::fread(&out[0], 1, out.size(), f) == out.size();
  }
  std::fclose(f);
  if (!good) out.clear();
  return good;
}

#ifdef __SWITCH__
// (the card's paths start "sdmc:/", which std::filesystem takes for a folder's name)
inline bool fileThere(const std::string& path) {
  struct stat is {};
  return stat(path.c_str(), &is) == 0 && S_ISREG(is.st_mode);
}
/** A folder and all it's in, made if they aren't there (`path` ends in '/'). */
inline void makeFolder(const std::string& path) {
  for (size_t at = path.find(":/") == std::string::npos ? 1 : path.find(":/") + 2; (at = path.find('/', at)) != std::string::npos; at++) mkdir(path.substr(0, at).c_str(), 0777);
}
/** Bytes free where `path` is, or none if that can't be told. */
inline uint64_t bytesFree(const std::string& path) {
  struct statvfs is {};
  return statvfs(path.c_str(), &is) == 0 ? uint64_t(is.f_bavail) * is.f_frsize : 0;
}
#else
inline bool fileThere(const std::string& path) {
  std::error_code no;
  return std::filesystem::is_regular_file(filePath(path), no);
}
inline void makeFolder(const std::string& path) {
  std::error_code no;
  std::filesystem::create_directories(filePath(path), no);
}
inline uint64_t bytesFree(const std::string& path) {
  std::error_code no;
  const auto space = std::filesystem::space(filePath(path), no);
  return no ? 0 : uint64_t(space.available);
}
#endif
