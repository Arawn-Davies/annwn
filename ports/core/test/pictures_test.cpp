// Pictures unpacked on several threads: handed over in the order asked for, whatever order they're ready in.
#include <cstdio>
#include <string>
#include <vector>

#include "../src/mapfiles.h"
#include "../src/pictures.h"
#define STB_IMAGE_IMPLEMENTATION
#include "../third_party/stb_image.h"

static int bad = 0;
static void check(bool ok, const char* what) {
  if (!ok) bad++, std::printf("pictures: WRONG: %s\n", what);
}

int main() {
  const std::string dir = "ports/build/tests/pictures-";
  std::vector<Pictures::Wanted> all;
  for (int k = 0; k < 60; k++) {
    const int side = k % 3 ? 8 : 512;  // (some take longer than others)
    const std::string file = dir + std::to_string(k) + ".ppm";
    std::FILE* f = std::fopen(file.c_str(), "wb");
    std::fprintf(f, "P6 %d %d 255\n", side, side);
    for (int i = 0; i < side * side; i++) std::fputc(k, f), std::fputc(i % 2 ? 200 : 100, f), std::fputc(0, f);
    std::fclose(f);
    all.push_back({file, k % 2 ? 2 : 1, 0});
  }
  all.push_back({dir + "none.ppm"});
  all.push_back({dir + "0.ppm", 1, 128});
  all.push_back({dir + "1.ppm", 1, 128});  // (8 a side: too small)
  Pictures p(all);
  bool order = true, sizes = true, averaged = true;
  for (int k = 0; k < 60; k++) {
    const Picture one = p.next();
    const int side = (k % 3 ? 8 : 512) / (k % 2 ? 2 : 1);
    sizes &= one.w == side && one.h == side && one.px.size() == size_t(side) * side * 4;
    order &= !one.px.empty() && one.px[0] == k;
    averaged &= !one.px.empty() && one.px[1] == (k % 2 ? 150 : 100);
  }
  check(order, "in the order asked for");
  check(sizes, "each its own size, or so many times smaller");
  check(averaged, "made smaller by averaging");
  check(p.next().px.empty(), "one that isn't there is empty");
  const Picture square = p.next();
  check(square.w == 128 && square.h == 128 && square.px.size() == 128u * 128 * 4, "brought down to a size");
  check(p.next().px.empty(), "too small for the size asked for: none");
  check(p.next().px.empty(), "and after the last, none");
  for (int k = 0; k < 60; k++) std::remove((dir + std::to_string(k) + ".ppm").c_str());
  if (!bad) std::printf("pictures: all good\n");
  return bad ? 1 : 0;
}
