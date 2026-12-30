#include "looks.h"

#include <algorithm>
#include <cstdio>
#include <initializer_list>
#include <set>
#include <vector>

#include "mapfiles.h"
#include "gl.h"
#include "json.hpp"
#include "pictures.h"

namespace {

#ifdef ARDUDWY_CONSOLE
constexpr int CLASSIC_SHRINK = 2;  // (a quarter the memory, and drawn at 720p: nothing's lost but close by)
constexpr float SLANTED = 4;       // how finely a surface seen edge-on is read, at most
#else
constexpr int CLASSIC_SHRINK = 1;
constexpr float SLANTED = 8;
#endif

std::string readAll(const std::string& path) { return mapfiles::read(path); }

/** A texture that repeats, mipmapped (and anisotropic where the GL offers it): 0 if there's no image. */
unsigned upload(const unsigned char* px, int w, int h, bool srgb) {
  if (!px || w <= 0 || h <= 0) return 0;
  unsigned t = 0;
  glGenTextures(1, &t);
  glBindTexture(GL_TEXTURE_2D, t);
  glPixelStorei(GL_UNPACK_ALIGNMENT, 1);
  glTexImage2D(GL_TEXTURE_2D, 0, srgb ? GL_SRGB8_ALPHA8 : GL_RGBA8, w, h, 0, GL_RGBA, GL_UNSIGNED_BYTE, px);
  glGenerateMipmap(GL_TEXTURE_2D);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_REPEAT);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_REPEAT);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR_MIPMAP_LINEAR);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
  // anisotropic filtering (the web game's 8), where the GL has it: the ground seen low doesn't blur
  float most = 0;
  glGetFloatv(0x84FF /* GL_MAX_TEXTURE_MAX_ANISOTROPY */, &most);
  if (glGetError() == GL_NO_ERROR && most > 1) glTexParameterf(GL_TEXTURE_2D, 0x84FE /* GL_TEXTURE_MAX_ANISOTROPY */, std::min(most, SLANTED));
  while (glGetError() != GL_NO_ERROR) {
  }
  glBindTexture(GL_TEXTURE_2D, 0);
  return t;
}

}  // namespace

Skins::Skins(const std::string& worldDir, const std::string& table, int size) {
  const auto list = nlohmann::json::parse(table, nullptr, false);
  if (!list.is_array() || list.empty()) return;
  int most = 0;
  glGetIntegerv(GL_MAX_ARRAY_TEXTURE_LAYERS, &most);
  const int layers = int(list.size());
  if (layers > most) return;
  const size_t one = size_t(size) * size * 4;
  std::vector<unsigned char> colours(one * layers), surfaces(one * layers);
  std::vector<Pictures::Wanted> wanted;
  for (const std::string& f : files(worldDir, table)) wanted.push_back({f, 1, size});
  Pictures pictures(std::move(wanted));
  for (int k = 0; k < layers; k++) {
    const auto& s = list[size_t(k)];
    const std::string dir = worldDir + "textures/skins/" + s.value("set", std::string()) + "/";
    const auto c = pictures.next().px, n = pictures.next().px, r = pictures.next().px;
    if (c.empty() || n.empty() || r.empty()) {
      std::printf("skins: no %s in the world (its buildings draw in plain colours)\n", dir.c_str());
      mean.clear();
      depth.clear();
      return;
    }
    std::copy(c.begin(), c.end(), colours.begin() + long(one * k));
    for (size_t i = 0; i < one; i += 4) {
      unsigned char* to = &surfaces[one * k + i];
      to[0] = n[i], to[1] = n[i + 1], to[2] = r[i + 1], to[3] = r[i];
    }
    for (int j = 0; j < 3; j++) mean.push_back(s["mean"][size_t(j)].get<float>());
    mean.push_back(1.0f / s.value("metres", 2.0f));
    depth.push_back(s.value("relief", 1.0f));
    depth.push_back(s.value("tone", 1.0f));
  }
  auto array = [&](const std::vector<unsigned char>& px, bool srgb) {
    unsigned t = 0;
    glGenTextures(1, &t);
    glBindTexture(GL_TEXTURE_2D_ARRAY, t);
    glPixelStorei(GL_UNPACK_ALIGNMENT, 1);
    glTexImage3D(GL_TEXTURE_2D_ARRAY, 0, srgb ? GL_SRGB8_ALPHA8 : GL_RGBA8, size, size, layers, 0, GL_RGBA, GL_UNSIGNED_BYTE, px.data());
    glGenerateMipmap(GL_TEXTURE_2D_ARRAY);
    glTexParameteri(GL_TEXTURE_2D_ARRAY, GL_TEXTURE_WRAP_S, GL_REPEAT);
    glTexParameteri(GL_TEXTURE_2D_ARRAY, GL_TEXTURE_WRAP_T, GL_REPEAT);
    glTexParameteri(GL_TEXTURE_2D_ARRAY, GL_TEXTURE_MIN_FILTER, GL_LINEAR_MIPMAP_LINEAR);
    glTexParameteri(GL_TEXTURE_2D_ARRAY, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
    float best = 0;
    glGetFloatv(0x84FF /* GL_MAX_TEXTURE_MAX_ANISOTROPY */, &best);
    if (glGetError() == GL_NO_ERROR && best > 1) glTexParameterf(GL_TEXTURE_2D_ARRAY, 0x84FE, std::min(best, SLANTED));
    while (glGetError() != GL_NO_ERROR) {
    }
    glBindTexture(GL_TEXTURE_2D_ARRAY, 0);
    return t;
  };
  colour = array(colours, true);
  surface = array(surfaces, false);
  std::printf("skins: %d scans at %d\n", layers, size);
}

std::vector<std::string> Skins::files(const std::string& worldDir, const std::string& table) {
  std::vector<std::string> out;
  for (const auto& s : nlohmann::json::parse(table, nullptr, false))
    for (const char* file : {"color.jpg", "normal.jpg", "roughness.jpg"}) out.push_back(worldDir + "textures/skins/" + s.value("set", std::string()) + "/" + file);
  return out;
}

Skins::~Skins() {
  if (colour) glDeleteTextures(1, &colour);
  if (surface) glDeleteTextures(1, &surface);
}

Looks::Looks(const std::string& worldDir) { read(worldDir, 1, false); }

std::vector<std::string> Looks::files(const std::string& worldDir, bool eryri) {
  std::vector<std::string> out;
  const auto set = [&](const nlohmann::json& of, const char* name) {
    if (of.contains(name))
      for (const char* file : {"color.jpg", "normal.jpg", "roughness.jpg"}) out.push_back(worldDir + "textures/" + of.value(name, std::string()) + "/" + file);
  };
  for (const auto& l : nlohmann::json::parse(readAll(worldDir + "looks.json"), nullptr, false)) {
    if (l.contains("photo")) set(l["photo"], "set"), out.pop_back();  // (no roughness)
    if (l.contains("detail")) out.push_back(worldDir + "textures/detail-" + l["detail"].value("kind", std::string("ground")) + ".rgba");
  }
  if (eryri)
    for (const auto& l : nlohmann::json::parse(readAll(worldDir + "looks-eryri.json"), nullptr, false)) set(l, "set"), set(l, "cliff");
  return out;
}

Looks::Looks(const std::string& worldDir, int shrink) { read(worldDir, std::max(1, shrink), true); }

void Looks::read(const std::string& worldDir, int shrink, bool eryri) {
  const nlohmann::json table = nlohmann::json::parse(readAll(worldDir + "looks.json"), nullptr, false);
  if (!table.is_object()) {
    std::printf("looks: no looks.json in the world (everything drawn plain)\n");
    return;
  }
  const nlohmann::json scans = eryri ? nlohmann::json::parse(readAll(worldDir + "looks-eryri.json"), nullptr, false) : nlohmann::json();
  if (eryri && !scans.is_object()) failed_ = "the world has no looks-eryri.json (baked before ERYRI came to the native ports)";
  // ERYRI: a look's scan in place of its photograph, at its own size (applyLook.ts lookPhoto)
  const auto scanOf = [&](const std::string& name) { return eryri && scans.is_object() && scans.contains(name) ? &scans[name] : nullptr; };
  const auto folder = [&](const nlohmann::json& of, const char* key) { return worldDir + "textures/" + of.value(key, std::string()) + "/"; };
  // all of them, unpacked ahead in the order they're come to below
  std::vector<Pictures::Wanted> wanted;
  std::set<std::string> asked;
  const auto want = [&](const std::string& dir, std::initializer_list<const char*> kinds, int by) {
    for (const char* kind : kinds)
      if (asked.insert(dir + kind).second) wanted.push_back({dir + kind, by});
  };
  for (const auto& [name, spec] : table.items()) {
    if (const auto* e = scanOf(name)) {
      want(folder(*e, "set"), {"color.jpg", "normal.jpg", "roughness.jpg"}, shrink);
      if (e->contains("cliff")) want(folder(*e, "cliff"), {"color.jpg", "normal.jpg", "roughness.jpg"}, shrink);
    } else if (spec.contains("photo")) want(folder(spec["photo"], "set"), {"color.jpg", "normal.jpg"}, CLASSIC_SHRINK);
  }
  Pictures pictures(std::move(wanted));
  // each texture once, however many looks use it
  std::unordered_map<std::string, unsigned> loaded;
  auto image = [&](const std::string& file, bool srgb) -> unsigned {
    const auto hit = loaded.find(file);
    if (hit != loaded.end()) return hit->second;
    const Picture p = pictures.next();
    const unsigned t = p.px.empty() ? 0 : upload(p.px.data(), p.w, p.h, srgb);
    if (!t) std::printf("looks: no %s (that look draws plain)\n", file.c_str());
    else textures_.push_back(t);
    return loaded[file] = t;
  };
  auto detailImage = [&](const std::string& kind) -> unsigned {
    const std::string file = worldDir + "textures/detail-" + kind + ".rgba";
    const auto hit = loaded.find(file);
    if (hit != loaded.end()) return hit->second;
    const std::string raw = readAll(file);
    const int side = 256;
    const unsigned t = raw.size() == size_t(side) * side * 4 ? upload(reinterpret_cast<const unsigned char*>(raw.data()), side, side, false) : 0;
    if (!t) std::printf("looks: no %s (that look draws plain)\n", file.c_str());
    else textures_.push_back(t);
    return loaded[file] = t;
  };
  for (const auto& [name, spec] : table.items()) {
    SurfaceLook l;
    const auto* scan = scanOf(name);
    if (!scan && spec.contains("photo")) {
      const auto& p = spec["photo"];
      const std::string dir = folder(p, "set");
      l.colour = image(dir + "color.jpg", true);
      l.normal = image(dir + "normal.jpg", false);
      if (l.colour && l.normal) {
        l.photo = p.value("from", std::string("all sides")) == "above" ? 1 : 2;
        l.brightness = p.value("colour", std::string("photo")) == "brightness";
        l.photoScale = 1.0f / std::max(0.01f, p.value("metres", 3.0f));
        l.wash = p.value("wash", 0.0f);
        l.relief = p.value("relief", 1.0f);
        l.gain = p.value("gain", 2.0f);
      }
    }
    if (!l.photo && !(scan && spec.contains("photo")) && spec.contains("detail")) {
      const auto& d = spec["detail"];
      l.detailMap = detailImage(d.value("kind", std::string("ground")));
      if (l.detailMap) {
        l.detail = d.value("from", std::string("all sides")) == "above" ? 1 : 2;
        l.detailScale = 1.0f / std::max(0.01f, d.value("metres", 4.0f));
        l.strength = d.value("strength", 0.5f);
      }
    }
    l.water = spec.value("water", false);
    if (scan) {
      const auto& e = *scan;
      const std::string dir = folder(e, "set");
      const unsigned colour = image(dir + "color.jpg", true);
      const unsigned normal = image(dir + "normal.jpg", false);
      const unsigned mask = image(dir + "roughness.jpg", false);
      if (!colour || !normal || !mask) {
        failed_ = "the scan " + e.value("set", std::string()) + " wouldn't load";
        break;
      }
      l.colour = colour;
      l.normal = normal;
      l.mask = mask;
      l.photo = e.value("from", std::string("all sides")) == "above" ? 1 : 2;
      l.brightness = e.value("colour", std::string("photo")) == "brightness";
      l.photoScale = 1.0f / std::max(0.01f, e.value("metres", 3.0f));
      l.wash = e.value("wash", 0.0f);
      l.relief = e.value("relief", 1.0f);
      l.gain = e.value("gain", 2.0f);
      l.packed = e.value("packed", false);
      l.weathering = e.value("weathering", false);
      if (e.contains("cliff")) {
        const std::string rock = folder(e, "cliff");
        l.cliffColour = image(rock + "color.jpg", true);
        l.cliffNormal = image(rock + "normal.jpg", false);
        l.cliffMask = image(rock + "roughness.jpg", false);
        if (!l.cliffColour || !l.cliffNormal || !l.cliffMask) {
          failed_ = "the scan " + e.value("cliff", std::string()) + " wouldn't load";
          break;
        }
      }
    }
    byName_[name] = int(looks_.size());
    looks_.push_back(l);
  }
  std::printf("looks%s: %zu looks, %zu textures%s%s\n", eryri ? " (ERYRI)" : "", looks_.size(), textures_.size(), failed_.empty() ? "" : "; can't: ", failed_.c_str());
}

Looks::~Looks() {
  if (!textures_.empty()) glDeleteTextures(GLsizei(textures_.size()), textures_.data());
}

int Looks::index(const std::string& name) const {
  const auto it = byName_.find(name);
  return it == byName_.end() ? -1 : it->second;
}
