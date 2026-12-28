// channel.h's sums, for channelNative.test.ts to hold against the web game's: what's asked for on the standard input as
// floats (a 0, then h, x, z and the box; or a 1, then x, z, the map's edges, and the view's metres each way), the answers
// (two floats each) on the standard output.
#include <cstdio>
#include <vector>

#include "../src/channel.h"

int main() {
  std::vector<float> in(9), out;
  while (std::fread(in.data(), 4, 9, stdin) == 9) {
    if (in[0] == 0) {
      out.push_back(channelBed(in[1], in[2], in[3], {in[4], in[5], in[6], in[7]}));
      out.push_back(channelFields(in[2], in[3], {in[4], in[5], in[6], in[7]}));
    } else {
      out.push_back(keptOn(in[1], in[3], in[5], in[7]));
      out.push_back(keptOn(in[2], in[4], in[6], in[8]));
    }
  }
  std::fwrite(out.data(), 4, out.size(), stdout);
}
