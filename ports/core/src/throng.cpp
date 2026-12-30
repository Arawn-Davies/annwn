#include "throng.h"

#include "geometry.h"
#include "gl.h"

#include <algorithm>

void Throng::drop(Piece& p) {
  if (p.copies) glDeleteBuffers(1, &p.copies);
  if (p.vao) glDeleteVertexArrays(1, &p.vao);
  p.shape.free();
}

Throng::~Throng() {
  for (auto& [id, p] : pieces_) drop(p);
  if (still_) glDeleteTextures(1, &still_);
}

void Throng::add(Script::ThrongFrame::Shape& one) {
  Script::MoverShape& given = one.shape;
  const Geometry g = fromArrays(given.shape.arrays, 0xffffff, 0);
  if (g.empty() || !goodBones(given.bone, given.share, g.v.size())) return;
  Piece& p = pieces_[given.id];
  p.look = one.look;
  p.level = one.level;
  p.shape.upload(g);
  p.shape.bend(given.bone, given.share);
  p.shape.surface = {given.shape.roughness, given.shape.metalness, given.shape.detailKind};
  if (!p.vao) glGenVertexArrays(1, &p.vao);
  if (!p.copies) glGenBuffers(1, &p.copies);
  glBindVertexArray(p.vao);
  const auto at = [](size_t bytes) { return reinterpret_cast<void*>(uintptr_t(bytes)); };
  glBindBuffer(GL_ARRAY_BUFFER, p.shape.vbo);
  layPoints();
  glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, p.shape.ibo);
  glBindBuffer(GL_ARRAY_BUFFER, p.shape.bones);
  glEnableVertexAttribArray(9);
  glVertexAttribIPointer(9, 4, GL_UNSIGNED_BYTE, 8, nullptr);
  glEnableVertexAttribArray(10);
  glVertexAttribPointer(10, 4, GL_UNSIGNED_BYTE, GL_TRUE, 8, at(4));
  glBindBuffer(GL_ARRAY_BUFFER, p.copies);
  for (int c = 0; c < 6; c++) {
    const int slot = c < 5 ? 4 + c : 11;
    glEnableVertexAttribArray(slot);
    glVertexAttribPointer(slot, c < 5 ? 4 : 1, GL_FLOAT, GL_FALSE, EACH * sizeof(float), at(size_t(c) * 16));
    glVertexAttribDivisor(slot, 1);
  }
  glBindVertexArray(0);
}

void Throng::take(Script::ThrongFrame& f) {
  if (f.bones) bones_ = f.bones;
  for (auto& s : f.strides) {
    constexpr int ACROSS = Poses::PER_ROW * 3;
    const int rows = int(s.rows.size()) / (ACROSS * 4);
    // (one that's been before, in a world since left: in its place)
    const auto had = strides_.find(s.look);
    for (auto it = pieces_.begin(); had != strides_.end() && it != pieces_.end();)
      if (it->second.look == s.look) {
        drop(it->second);
        it = pieces_.erase(it);
      } else ++it;
    if (!rows || (had == strides_.end() && rows_ + rows > ROWS)) continue;
    const int row = had == strides_.end() ? rows_ : had->second;
    glActiveTexture(GL_TEXTURE15);
    if (!still_) {
      glGenTextures(1, &still_);
      glBindTexture(GL_TEXTURE_2D, still_);
      glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA32F, ACROSS, ROWS, 0, GL_RGBA, GL_FLOAT, nullptr);
      glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_NEAREST);
      glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_NEAREST);
      glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
      glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
    } else glBindTexture(GL_TEXTURE_2D, still_);
    glTexSubImage2D(GL_TEXTURE_2D, 0, 0, row, ACROSS, rows, GL_RGBA, GL_FLOAT, s.rows.data());
    glActiveTexture(GL_TEXTURE0);
    if (had == strides_.end()) rows_ += rows;
    strides_[s.look] = row;
  }
  for (auto& one : f.added) add(one);
  if (!f.moving.empty() && poses) {
    if (moving_ < 0) moving_ = poses->take(int(f.moving.size() / 12));
    poses->setRows(moving_, f.moving);
  }
  draws_ = std::move(f.draws);
  hidden_ = f.hidden;
}

void Throng::put(Renderer& renderer, const Piece& p, int strides, const std::vector<float>& data) const {
  glBindBuffer(GL_ARRAY_BUFFER, p.copies);
  glBufferData(GL_ARRAY_BUFFER, GLsizeiptr(data.size() * sizeof(float)), data.data(), GL_STREAM_DRAW);
  glBindBuffer(GL_ARRAY_BUFFER, 0);
  renderer.drawThrong(p.shape, p.vao, int(data.size()) / EACH, still_, {strides * Poses::PER_ROW, std::max(moving_, 0), bones_});
}

int Throng::draw(Renderer& renderer, const people::Crowd& crowd) const {
  int drawn = 0;
  std::vector<float> data;
  // (behind you, or to the side)
  const auto seen = [&](const float* m) { return renderer.visible(glm::vec3(m[12], m[13], m[14]) - 2.2f, glm::vec3(m[12], m[13], m[14]) + 2.2f, 1e9f); };
  for (const int look : crowd.looks()) {
    const auto strides = strides_.find(look);
    if (hidden_ || strides == strides_.end()) continue;
    for (int level = 0; level <= people::Crowd::GUN; level++) {
      const std::vector<float>& all = crowd.at(look, level);
      data.clear();
      for (size_t k = 0; k + EACH <= all.size(); k += EACH)
        if (seen(&all[k])) data.insert(data.end(), all.begin() + long(k), all.begin() + long(k) + EACH);
      if (data.empty()) continue;
      for (const auto& [id, p] : pieces_)
        if (p.look == look && p.level == level) put(renderer, p, strides->second, data), drawn += int(data.size()) / EACH;
    }
  }
  for (const auto& d : draws_) {
    const auto it = pieces_.find(d.id);
    if (it == pieces_.end()) continue;
    const Piece& p = it->second;
    const auto strides = strides_.find(p.look);
    if (strides == strides_.end()) continue;
    data.clear();
    for (size_t k = 0; k < d.poses.size() && (k + 1) * 16 <= d.matrices.size() && (k + 1) * 4 <= d.cloth.size(); k++) {
      if (!seen(&d.matrices[k * 16])) continue;
      data.insert(data.end(), &d.matrices[k * 16], &d.matrices[k * 16] + 16);
      data.insert(data.end(), &d.cloth[k * 4], &d.cloth[k * 4] + 4);
      data.push_back(d.poses[k]);
    }
    if (data.empty()) continue;
    put(renderer, p, strides->second, data);
    drawn += int(data.size()) / EACH;
  }
  return drawn;
}
