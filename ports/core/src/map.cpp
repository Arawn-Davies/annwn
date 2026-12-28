#include "map.h"
#include "files.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <sstream>
#include <vector>

#include <zlib.h>

#include "gl.h"
#include "json.hpp"

namespace {

constexpr unsigned char SEA[3] = {0x3d, 0x6a, 0x8a}, COAST[3] = {0xe4, 0xd8, 0xb0};  // (MAP_STYLE.water and coast, mapStyle.ts)
constexpr float RANGE = 400;  // metres across, as the web game's corner map

const char* VS = R"(layout(location = 0) in vec2 aPos;  // -1 to 1 across the map's square
uniform vec4 uRect;                 // x, y, w, h in pixels from the top left
uniform vec2 uScreen;
out vec2 vLocal;
void main() {
  vLocal = aPos;
  vec2 p = uRect.xy + (aPos * 0.5 + 0.5) * uRect.zw;
  gl_Position = vec4(p.x / uScreen.x * 2.0 - 1.0, 1.0 - p.y / uScreen.y * 2.0, 0.0, 1.0);
}
)";

// the map round you, clipped to a circle with a light rim, and you as an arrow in the middle
const char* FS = R"(in vec2 vLocal;
uniform sampler2D uMap;
uniform vec2 uCentre;   // where you are, in the map image's pixels
uniform vec2 uSize;     // the image's size, pixels
uniform float uSpan;    // the image's pixels across the corner map
uniform float uHeading; // which way you face
uniform vec2 uYou;      // where you are on it, from the middle, in its units (-1 to 1 across)
uniform float uRound;   // 1: clipped to a circle; 0: the whole rectangle
uniform float uAspect;  // its height over its width
uniform float uArrow;   // the arrow's scale: its units across the map over the arrow's own (it's ~14 px on screen)
out vec4 outColour;
uniform vec4 uWaste[8];   // where a bomb's been (wastedMap.ts), from the middle of the map, metres: x, z, how far its front is
uniform int uWasteCount;
uniform vec2 uHalf;     // metres from the middle to its edges
uniform vec4 uEdges;    // the ground's edges from the middle, metres: west, north, east, south
uniform float uMargin;  // metres of open sea shown past them
uniform vec3 uSea;
// how far inside a triangle, from its nearest edge (less than 0: outside it)
float inside(vec2 p, vec2 a, vec2 b, vec2 c) {
  vec2 ab = normalize(b - a), bc = normalize(c - b), ca = normalize(a - c);
  return min(min(dot(p - a, vec2(-ab.y, ab.x)), dot(p - b, vec2(-bc.y, bc.x))), dot(p - c, vec2(-ca.y, ca.x)));
}
void main() {
  float r = length(vLocal), pixel = fwidth(vLocal.x);
  float cover = uRound > 0.5 ? clamp((1.0 - r) / pixel + 0.5, 0.0, 1.0) : 1.0;
  if (cover <= 0.0) discard;
  vec2 px = uCentre + vec2(vLocal.x, vLocal.y * uAspect) * uSpan * 0.5;
  vec2 at = vLocal * uHalf;
  float past = max(max(uEdges.x - at.x, at.x - uEdges.z), max(uEdges.y - at.y, at.y - uEdges.w));
  vec3 c = past > 0.0 ? uSea : texture(uMap, clamp(px / uSize, 0.0, 1.0)).rgb;
  // burnt where a bomb's been, and a glowing line round the edge of it
  // (being put back, its last number's less than nought: how much is left to go)
  float within = -1e9, burnt = 0.0, edge = 0.0;
  for (int i = 0; i < uWasteCount; i++) {
    float in1 = uWaste[i].z - distance(vLocal * uHalf, uWaste[i].xy), left = uWaste[i].w < 0.0 ? -uWaste[i].w : 1.0;
    if (in1 > 0.0) burnt = max(burnt, left);
    within = max(within, in1);
    edge = max(edge, left);
  }
  c = mix(c, wastedMap(c), burnt);
  if (uWasteCount > 0) c = mix(c, vec3(0.878, 0.337, 0.11), edge * (1.0 - smoothstep(1.0, 2.0, abs(within) / (pixel * uHalf.x))));
  // (the large map ends with that sea, in a plain frame)
  if (uRound < 0.5 && past > uMargin) c = vec3(0.086, 0.141, 0.173);
  // you: an arrow pointing the way you face (north up), white with a dark edge
  float s = sin(uHeading), co = cos(uHeading);
  vec2 l = vec2(vLocal.x - uYou.x, (vLocal.y - uYou.y) * uAspect);
  vec2 q = vec2(co * l.x - s * l.y, s * l.x + co * l.y) * uArrow;
  float d = inside(q, vec2(0.0, -1.0), vec2(0.7, 0.8), vec2(-0.7, 0.8)), aa = pixel * uArrow;
  c = mix(c, vec3(0.1), clamp((d + 0.17) / aa + 0.5, 0.0, 1.0));
  c = mix(c, vec3(1.0), clamp(d / aa + 0.5, 0.0, 1.0));
  // the rim
  if (uRound > 0.5) c = mix(c, vec3(1.0), 0.6 * clamp((r - 0.97) / pixel + 0.5, 0.0, 1.0));
  outColour = vec4(c, cover);
}
)";

unsigned compile(unsigned kind, const char* src, const char* shared = "") {
  unsigned s = glCreateShader(kind);
  const char* parts[3] = {shaderHeader(), shared, src};
  glShaderSource(s, 3, parts, nullptr);
  glCompileShader(s);
  return s;
}

std::string readAll(const std::string& path) {
  std::ifstream f(filePath(path), std::ios::binary);
  std::stringstream ss;
  ss << f.rdbuf();
  return ss.str();
}

}  // namespace

MapView::MapView(const std::vector<Pack::Place>& worlds, const std::function<int(float, float)>& worldAt, const std::string& wastedMap) {
  const std::string& dir = worlds[0].dir;
  const std::string text = readAll(dir + "map.json");
  if (text.empty()) return;
  const nlohmann::json j = nlohmann::json::parse(text);
  w_ = j["width"].get<int>();
  h_ = j["height"].get<int>();
  scale_ = j["scale"].get<float>();
  x0_ = j["x0"].get<float>();
  z0_ = j["z0"].get<float>();
  const std::string z = readAll(dir + j["file"].get<std::string>());
  std::vector<unsigned char> img(size_t(w_) * h_ * 3);
  uLongf len = uLongf(img.size());
  if (uncompress(img.data(), &len, reinterpret_cast<const Bytef*>(z.data()), uLong(z.size())) != Z_OK || len != img.size()) {
    std::printf("map: can't read %s\n", (dir + "map.bin").c_str());
    return;
  }
  if (worlds.size() > 1) uncoast(img, w_, h_, scale_, x0_, z0_, 0, worldAt);
  for (size_t k = 1; k < worlds.size(); k++) join(img, worlds[k], int(k), worldAt);
  // the sea between the worlds, to its own shore (channel.h) and with the line along it, wherever there's no world's own ground
  for (const Pack::Place& w : worlds) {
    const Channel& c = w.sea;
    if (c.x1 <= c.x0) continue;
    const int px0 = std::max(0, int((c.x0 - x0_) * scale_)), px1 = std::min(w_, int((c.x1 - x0_) * scale_));
    const int py0 = std::max(0, int((c.z0 - z0_) * scale_)), py1 = std::min(h_, int((c.z1 - z0_) * scale_));
    const int across = px1 - px0 + 2;
    if (px1 <= px0 || py1 <= py0) continue;
    std::vector<char> sea(size_t(across) * size_t(py1 - py0 + 2));  // (a pixel over, all round)
    const auto wet = [&](int x, int y) -> char& { return sea[size_t(y - py0 + 1) * across + (x - px0 + 1)]; };
    for (int y = py0; y < py1; y++)
      for (int x = px0; x < px1; x++) {
        const float wx = x0_ + (float(x) + 0.5f) / scale_, wz = z0_ + (float(y) + 0.5f) / scale_;
        wet(x, y) = channelBed(10, wx, wz, c) < 0 && worldAt(wx, wz) < 0;
      }
    for (int y = py0; y < py1; y++)
      for (int x = px0; x < px1; x++) {
        unsigned char* const to = &img[(size_t(y) * w_ + x) * 3];
        bool same = true;
        for (int j = y - 1; j <= y + 1; j++)
          for (int i = x - 1; i <= x + 1; i++) same &= wet(i, j) == wet(x, y);
        if (same) {
          if (wet(x, y)) std::copy_n(SEA, 3, to);
          continue;
        }
        if (worldAt(x0_ + (float(x) + 0.5f) / scale_, z0_ + (float(y) + 0.5f) / scale_) >= 0) continue;
        // by the shore: how much of it's sea, looked at over a little more than itself, or the line's a flight of steps
        int in = 0;
        for (int j = 0; j < 8; j++)
          for (int i = 0; i < 8; i++) in += channelBed(10, x0_ + (float(x) + (float(i) + 0.5f) / 4 - 0.5f) / scale_, z0_ + (float(y) + (float(j) + 0.5f) / 4 - 0.5f) / scale_, c) < 0;
        const float t = float(in) / 32;  // (0 land, 1 the line, 2 sea)
        for (int k = 0; k < 3; k++) to[k] = (unsigned char)(t < 1 ? float(to[k]) + (float(COAST[k]) - float(to[k])) * t : float(COAST[k]) + (float(SEA[k]) - float(COAST[k])) * (t - 1));
      }
  }
  glGenTextures(1, &texture_);
  glBindTexture(GL_TEXTURE_2D, texture_);
  glPixelStorei(GL_UNPACK_ALIGNMENT, 1);
  glTexImage2D(GL_TEXTURE_2D, 0, GL_RGB8, w_, h_, 0, GL_RGB, GL_UNSIGNED_BYTE, img.data());
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
  program_ = glCreateProgram();
  glAttachShader(program_, compile(GL_VERTEX_SHADER, VS));
  glAttachShader(program_, compile(GL_FRAGMENT_SHADER, FS, wastedMap.c_str()));
  glLinkProgram(program_);
  const float quad[12] = {-1, -1, 1, -1, -1, 1, 1, -1, 1, 1, -1, 1};
  glGenVertexArrays(1, &vao_);
  glBindVertexArray(vao_);
  glGenBuffers(1, &vbo_);
  glBindBuffer(GL_ARRAY_BUFFER, vbo_);
  glBufferData(GL_ARRAY_BUFFER, sizeof(quad), quad, GL_STATIC_DRAW);
  glEnableVertexAttribArray(0);
  glVertexAttribPointer(0, 2, GL_FLOAT, GL_FALSE, 0, nullptr);
  glBindVertexArray(0);
  std::printf("map: %d x %d\n", w_, h_);
  shapes_ = std::make_unique<MapShapes>(worlds);
}

// A world's picture has a coast along every edge its ground stops at. Where another's ground goes on there's none.
void MapView::uncoast(std::vector<unsigned char>& img, int w, int h, float scale, float x0, float z0, int world, const std::function<int(float, float)>& worldAt) {
  constexpr unsigned char LAND[3] = {0x3f, 0x5a, 0x35};  // (MAP_STYLE, minimap.ts)
  constexpr float NEAR = 200;  // metres: a few of the picture's pixels
  for (int y = 0; y < h; y++)
    for (int x = 0; x < w; x++) {
      unsigned char* p = &img[(size_t(y) * w + x) * 3];
      if (!std::equal(p, p + 3, COAST)) continue;
      const float wx = x0 + (float(x) + 0.5f) / scale, wz = z0 + (float(y) + 0.5f) / scale;
      for (const auto& [dx, dz] : {std::pair{-NEAR, 0.f}, {NEAR, 0.f}, {0.f, -NEAR}, {0.f, NEAR}}) {
        const int there = worldAt(wx + dx, wz + dz);
        if (there < 0 || there == world) continue;
        std::copy_n(LAND, 3, p);
        break;
      }
    }
}

void MapView::join(std::vector<unsigned char>& img, const Pack::Place& at, int world, const std::function<int(float, float)>& worldAt) {
  const nlohmann::json j = nlohmann::json::parse(readAll(at.dir + "map.json"), nullptr, false);
  if (!j.is_object()) return;
  const int w = j["width"].get<int>(), h = j["height"].get<int>();
  const float scale = j["scale"].get<float>(), x0 = j["x0"].get<float>() + at.x, z0 = j["z0"].get<float>() + at.z;
  const std::string z = readAll(at.dir + j["file"].get<std::string>());
  std::vector<unsigned char> other(size_t(w) * h * 3);
  uLongf len = uLongf(other.size());
  if (uncompress(other.data(), &len, reinterpret_cast<const Bytef*>(z.data()), uLong(z.size())) != Z_OK || len != other.size()) return;
  uncoast(other, w, h, scale, x0, z0, world, worldAt);
  // the picture made big enough for both, this one's scale kept (plain land where neither is)
  const int left = std::max(0, int(std::ceil((x0_ - x0) * scale_))), top = std::max(0, int(std::ceil((z0_ - z0) * scale_)));
  const int nw = left + std::max(w_, int(std::ceil((x0 + w / scale - x0_) * scale_))), nh = top + std::max(h_, int(std::ceil((z0 + h / scale - z0_) * scale_)));
  std::vector<unsigned char> both(size_t(nw) * nh * 3);
  for (size_t k = 0; k < both.size(); k += 3) both[k] = 47, both[k + 1] = 74, both[k + 2] = 42;
  for (int y = 0; y < h_; y++) std::copy_n(img.begin() + long(size_t(y) * w_ * 3), size_t(w_) * 3, both.begin() + long((size_t(y + top) * nw + left) * 3));
  x0_ -= left / scale_;
  z0_ -= top / scale_;
  w_ = nw;
  h_ = nh;
  // each of its pixels the average of the other's under it
  const float step = scale / scale_;
  const int ax = std::max(0, int(std::floor((x0 - x0_) * scale_))), az = std::max(0, int(std::floor((z0 - z0_) * scale_)));
  for (int y = az; y < nh; y++)
    for (int x = ax; x < nw; x++) {
      // (only its own ground: round it, its picture has sea or bare land where another's ground is)
      if (worldAt(x0_ + (float(x) + 0.5f) / scale_, z0_ + (float(y) + 0.5f) / scale_) != world) continue;
      const float u = std::max(0.f, (x0_ + x / scale_ - x0) * scale), v = std::max(0.f, (z0_ + y / scale_ - z0) * scale);
      int sum[3] = {0, 0, 0}, n = 0;
      for (int b = int(v); b < std::min(h, int(v + step) + 1); b++)
        for (int a = int(u); a < std::min(w, int(u + step) + 1); a++, n++)
          for (int c = 0; c < 3; c++) sum[c] += other[(size_t(b) * w + a) * 3 + c];
      if (n)
        for (int c = 0; c < 3; c++) both[(size_t(y) * nw + x) * 3 + c] = static_cast<unsigned char>(sum[c] / n);
    }
  img = std::move(both);
}

MapView::~MapView() {
  if (texture_) glDeleteTextures(1, &texture_);
  if (vbo_) glDeleteBuffers(1, &vbo_);
  if (vao_) glDeleteVertexArrays(1, &vao_);
  if (program_) glDeleteProgram(program_);
}

void MapView::draw(int width, int height, float right, float top, float size, float x, float z, float heading) {
  drawRect(width, height, width - right - size, top, size, size, true, x, z, RANGE, x, z, heading);
}

void MapView::drawRect(int width, int height, float x0, float y0, float w, float h, bool round, float cx, float cz, float range, float mx, float mz, float heading) {
  if (!texture_) return;
  // from its shapes, to the pixel (so on whole ones); else the picture's part of it
  const float px = std::round(x0), py = std::round(y0), pw = std::round(w), ph = std::round(h);
  float offX = 0, offZ = 0;
  const float spare = round ? 1.4f : 1.0f;
  unsigned texture = shapes_->draw(round ? 0 : 1, cx, cz, range, int(pw), int(ph), float(height) / 720.0f, {texture_, w_, h_, scale_, x0_, z0_}, spare, &offX, &offZ);
  const bool sharp = texture != 0;
  if (sharp) x0 = px, y0 = py, w = pw, h = ph;
  else texture = texture_;
  glDisable(GL_DEPTH_TEST);
  glDisable(GL_CULL_FACE);
  glEnable(GL_BLEND);
  glBlendFunc(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);
  glUseProgram(program_);
  glUniform4f(glGetUniformLocation(program_, "uRect"), x0, y0, w, h);
  glUniform2f(glGetUniformLocation(program_, "uScreen"), float(width), float(height));
  glUniform2f(glGetUniformLocation(program_, "uCentre"), sharp ? std::ceil(w * spare) / 2 + offX : (cx - x0_) * scale_, sharp ? std::ceil(h * spare) / 2 + offZ : (cz - z0_) * scale_);
  glUniform2f(glGetUniformLocation(program_, "uSize"), sharp ? std::ceil(w * spare) : float(w_), sharp ? std::ceil(h * spare) : float(h_));
  glUniform1f(glGetUniformLocation(program_, "uSpan"), sharp ? w : range * scale_);
  glUniform1f(glGetUniformLocation(program_, "uHeading"), heading);
  glUniform2f(glGetUniformLocation(program_, "uYou"), (mx - cx) / (range / 2), (mz - cz) / (range / 2 * h / w));
  glUniform1f(glGetUniformLocation(program_, "uRound"), round ? 1.0f : 0.0f);
  glUniform1f(glGetUniformLocation(program_, "uAspect"), h / w);
  // the arrow the same size on screen whatever the map's size (at 720 high): on the large map it
  // was a fraction of the map, and huge
  // (the corner map's smaller, not to hide the street you're in)
  glUniform1f(glGetUniformLocation(program_, "uArrow"), (w / 2) / ((round ? 9.0f : 12.0f) * float(height) / 720.0f));
  glUniform1i(glGetUniformLocation(program_, "uMap"), 0);
  float rings[32] = {};
  const int count = std::min(8, int(waste.size() / 4));
  for (int k = 0; k < count; k++) rings[k * 4] = waste[k * 4] - cx, rings[k * 4 + 1] = waste[k * 4 + 1] - cz, rings[k * 4 + 2] = waste[k * 4 + 2], rings[k * 4 + 3] = waste[k * 4 + 3];
  glUniform1i(glGetUniformLocation(program_, "uWasteCount"), count);
  if (count) glUniform4fv(glGetUniformLocation(program_, "uWaste[0]"), count, rings);
  glUniform2f(glGetUniformLocation(program_, "uHalf"), range / 2, range / 2 * h / w);
  glUniform4f(glGetUniformLocation(program_, "uEdges"), x0_ - cx, z0_ - cz, x0_ + float(w_) / scale_ - cx, z0_ + float(h_) / scale_ - cz);
  glUniform1f(glGetUniformLocation(program_, "uMargin"), MAP_MARGIN);
  glUniform3f(glGetUniformLocation(program_, "uSea"), float(SEA[0]) / 255, float(SEA[1]) / 255, float(SEA[2]) / 255);
  glActiveTexture(GL_TEXTURE0);
  glBindTexture(GL_TEXTURE_2D, texture);
  glBindVertexArray(vao_);
  glDrawArrays(GL_TRIANGLES, 0, 6);
  glBindVertexArray(0);
  glDisable(GL_BLEND);
  glEnable(GL_DEPTH_TEST);
  glEnable(GL_CULL_FACE);
}
