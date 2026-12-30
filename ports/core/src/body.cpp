#include "body.h"

#include "gl.h"

#include <algorithm>
#include <cmath>

bool goodBones(const std::vector<uint8_t>& bone, const std::vector<float>& share, size_t points) {
  return points && bone.size() == points * 4 && share.size() == points * 4;
}

Poses::~Poses() {
  for (unsigned t : textures_)
    if (t) glDeleteTextures(1, &t);
}

int Poses::take(int bones) {
  for (auto it = spare_.begin(); it != spare_.end(); ++it)
    if (it->second >= bones) {
      const int at = it->first;
      it->first += bones;
      it->second -= bones;
      if (!it->second) spare_.erase(it);
      return at;
    }
  const int at = int(texels_.size() / 12);
  texels_.resize(texels_.size() + size_t(bones) * 12, 0.f);
  return at;
}

void Poses::give(int at, int bones) {
  // (joined to what's spare on either side of it, or it'd be in ever smaller pieces)
  auto it = std::lower_bound(spare_.begin(), spare_.end(), std::make_pair(at, 0));
  it = spare_.insert(it, {at, bones});
  if (auto next = it + 1; next != spare_.end() && it->first + it->second == next->first) {
    it->second += next->second;
    spare_.erase(next);
  }
  if (it != spare_.begin())
    if (auto before = it - 1; before->first + before->second == it->first) {
      before->second += it->second;
      spare_.erase(it);
    }
}

void Poses::set(int at, const std::vector<float>& m) {
  float* to = &texels_[size_t(at) * 12];
  for (size_t b = 0; b + 16 <= m.size(); b += 16)
    for (int r = 0; r < 3; r++)
      for (int c = 0; c < 4; c++) *to++ = m[b + size_t(c * 4 + r)];
  changed_ = true;
}

void Poses::setRows(int at, const std::vector<float>& rows) {
  std::copy(rows.begin(), rows.end(), texels_.begin() + long(at) * 12);
  changed_ = true;
}

unsigned Poses::send() {
  if (!changed_) return textures_[now_];
  changed_ = false;
  now_ = (now_ + 1) % 3;
  constexpr int ACROSS = PER_ROW * 3;
  const int rows = int((texels_.size() / 4 + ACROSS - 1) / ACROSS);
  glActiveTexture(GL_TEXTURE14);
  if (!textures_[now_]) glGenTextures(1, &textures_[now_]);
  glBindTexture(GL_TEXTURE_2D, textures_[now_]);
  if (rows > rows_[now_]) {
    rows_[now_] = std::max(16, rows + rows / 2);
    glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA32F, ACROSS, rows_[now_], 0, GL_RGBA, GL_FLOAT, nullptr);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_NEAREST);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_NEAREST);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
  }
  // (whole rows, and what's in the last of them)
  const int whole = int(texels_.size() / 4) / ACROSS, left = int(texels_.size() / 4) % ACROSS;
  if (whole) glTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, ACROSS, whole, GL_RGBA, GL_FLOAT, texels_.data());
  if (left) glTexSubImage2D(GL_TEXTURE_2D, 0, 0, whole, left, 1, GL_RGBA, GL_FLOAT, texels_.data() + size_t(whole) * ACROSS * 4);
  glActiveTexture(GL_TEXTURE0);
  return textures_[now_];
}
