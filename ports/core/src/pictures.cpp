#include "pictures.h"

#include <algorithm>
#include <chrono>
#include <thread>

#include "mapfiles.h"
#include "stb_image.h"
#include "threads.h"

namespace {

/** An image `shrink` times smaller each way (a box of shrink x shrink pixels each): ERYRI's Texture quality. */
std::vector<unsigned char> smaller(const unsigned char* px, int& w, int& h, int shrink) {
  const int nw = std::max(1, w / shrink), nh = std::max(1, h / shrink);
  std::vector<unsigned char> out(size_t(nw) * nh * 4);
  for (int y = 0; y < nh; y++)
    for (int x = 0; x < nw; x++)
      for (int c = 0; c < 4; c++) {
        unsigned sum = 0;
        for (int j = 0; j < shrink; j++)
          for (int i = 0; i < shrink; i++) sum += px[(size_t(y * shrink + j) * w + size_t(x * shrink + i)) * 4 + c];
        out[(size_t(y) * nw + x) * 4 + c] = static_cast<unsigned char>(sum / unsigned(shrink * shrink));
      }
  w = nw;
  h = nh;
  return out;
}

Picture unpacked(const Pictures::Wanted& f) {
  Picture out;
  // (read through files.h, as every file: a folder named in any language opens on Windows too)
  const std::string bytes = mapfiles::read(f.file);
  int n = 0;
  unsigned char* px = bytes.empty() ? nullptr : stbi_load_from_memory(reinterpret_cast<const unsigned char*>(bytes.data()), int(bytes.size()), &out.w, &out.h, &n, 4);
  if (!px) return {};
  if (f.side && (out.w != out.h || out.w < f.side || out.w % f.side)) out = {};
  else if (const int by = f.side ? out.w / f.side : f.shrink; by > 1) out.px = smaller(px, out.w, out.h, by);
  else out.px.assign(px, px + size_t(out.w) * out.h * 4);
  stbi_image_free(px);
  return out;
}

}  // namespace

Pictures::Pictures(std::vector<Wanted> wanted) : wanted_(std::move(wanted)), atOnce_(std::clamp(std::thread::hardware_concurrency(), 2u, 12u)) {}

Picture Pictures::next() {
  while (sent_ < wanted_.size() && coming_.size() < atOnce_) {
    auto one = std::make_shared<std::packaged_task<Picture()>>([f = wanted_[sent_++]] { return unpacked(f); });
    coming_.push_back(one->get_future());
    Worker(Work::Read, [one] { (*one)(); }).detach();
  }
  if (coming_.empty()) return {};
  while (coming_.front().wait_for(std::chrono::milliseconds(50)) != std::future_status::ready) mapfiles::stillWaiting();
  Picture p = coming_.front().get();
  coming_.pop_front();
  return p;
}
