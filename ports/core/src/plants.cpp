#include "plants.h"

#include <algorithm>
#include <cmath>

#include "gl.h"

void Plants::paint(const std::vector<uint8_t>& pixels, int size) {
  if (size <= 0 || pixels.size() != size_t(size) * size * 4) return;
  if (leaves) glDeleteTextures(1, &leaves);
  glGenTextures(1, &leaves);
  glBindTexture(GL_TEXTURE_2D, leaves);
  glPixelStorei(GL_UNPACK_ALIGNMENT, 1);
  glTexImage2D(GL_TEXTURE_2D, 0, GL_SRGB8_ALPHA8, size, size, 0, GL_RGBA, GL_UNSIGNED_BYTE, pixels.data());
  glGenerateMipmap(GL_TEXTURE_2D);
  // (no smaller than 8 pixels a spray: any smaller and one runs into the next)
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAX_LEVEL, 5);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR_MIPMAP_LINEAR);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
  glBindTexture(GL_TEXTURE_2D, 0);
}

void Plants::free() {
  if (leaves) glDeleteTextures(1, &leaves);
  leaves = 0;
  for (auto& kind : shapes)
    for (Mesh& m : kind) m.free();
}

int plantAt(float x, float z, float height) {
  const double stand = std::sin(x * 0.021 + 1.7) * std::cos(z * 0.017 - 0.6) + 0.3 * std::sin(x * 0.11 + z * 0.09);
  if (height > 6 && stand > 0.72) return 2;
  return int(std::floor(std::abs(double(x)) * 3.1 + std::abs(double(z)) * 5.3)) % 2 ? 1 : 0;
}

void tintPlants(const Plants& plants, const std::vector<float>& matrices, std::vector<float>& colours, bool bushes, float x, float z) {
  const size_t n = matrices.size() / 16;
  colours.resize(n * 3);
  for (size_t k = 0; k < n; k++) {
    const float* m = &matrices[k * 16];
    const int kind = bushes ? 3 : plantAt(m[12] + x, m[14] + z, m[5]);
    // two numbers from 0 to 1, the plant's own wherever it's read from
    const auto h = uint32_t(int32_t(std::floor((m[12] + x) * 10)) * 73856093) ^ uint32_t(int32_t(std::floor((m[14] + z) * 10)) * 19349663);
    const float one = float((h * 2654435761u) >> 8) / 16777216.0f, two = float((h * 1597334677u) >> 8) / 16777216.0f;
    const glm::vec3 green = rgb(plants.greens[kind]) * (0.74f + 0.5f * one);
    colours[k * 3] = green.r * (0.8f + 0.3f * two);
    colours[k * 3 + 1] = green.g;
    colours[k * 3 + 2] = green.b * (1.15f - 0.3f * two);
  }
}

Grove::Grove(std::vector<float> matrices, std::vector<float> colours, bool bushes, float ox, float oz) : matrices_(std::move(matrices)), colours_(std::move(colours)) {
  const size_t n = std::min(matrices_.size() / 16, colours_.size() / 3);
  kinds_.resize(n);
  lo_[0] = lo_[1] = 1e9f, hi_[0] = hi_[1] = -1e9f;
  for (size_t k = 0; k < n; k++) {
    const float x = matrices_[k * 16 + 12], z = matrices_[k * 16 + 14];
    lo_[0] = std::min(lo_[0], x), hi_[0] = std::max(hi_[0], x), lo_[1] = std::min(lo_[1], z), hi_[1] = std::max(hi_[1], z);
    kinds_[k] = uint8_t(bushes ? 3 : plantAt(x + ox, z + oz, matrices_[k * 16 + 5]));
  }
}

bool Grove::sort(const Plants& plants, float x, float z, float scale) {
  const float moved = std::hypot(x - x_, z - z_);
  const float off = std::hypot(std::max({lo_[0] - x, 0.0f, x - hi_[0]}), std::max({lo_[1] - z, 0.0f, z - hi_[1]}));
  const bool far = off > plants.reach[Plants::STRENGTHS - 2] * scale;
  if (scale == scale_ && ((far && far_) || moved < 4 + off * 0.12f)) return false;
  x_ = x, z_ = z, scale_ = scale, far_ = far;
  std::vector<float> m[Plants::KINDS][Plants::STRENGTHS], c[Plants::KINDS][Plants::STRENGTHS];
  float d2[Plants::STRENGTHS - 1];
  for (int s = 0; s + 1 < Plants::STRENGTHS; s++) d2[s] = plants.reach[s] * scale * plants.reach[s] * scale;
  for (size_t k = 0; k < kinds_.size(); k++) {
    const float dx = matrices_[k * 16 + 12] - x, dz = matrices_[k * 16 + 14] - z, d = dx * dx + dz * dz;
    int s = 0;
    while (s + 1 < Plants::STRENGTHS && d > d2[s]) s++;
    auto& to = m[kinds_[k]][s];
    to.insert(to.end(), &matrices_[k * 16], &matrices_[k * 16] + 16);
    auto& tint = c[kinds_[k]][s];
    tint.insert(tint.end(), &colours_[k * 3], &colours_[k * 3] + 3);
  }
  for (int k = 0; k < Plants::KINDS; k++)
    for (int s = 0; s < Plants::STRENGTHS; s++) batches_[k][s].update(plants.shapes[k][s], m[k][s], c[k][s]);
  return true;
}

void Grove::free() {
  for (auto& kind : batches_)
    for (Instanced& b : kind) b.free();
}
