// channel.h's sums, for channelNative.test.ts to hold against the web game's: what's asked for on the standard input as
// floats (a 0, then h, x, z and four noughts; or a 1, then x, z, the map's edges, and the view's metres each way), the answers
// (two floats each) on the standard output.
#include <cstdio>
#include <cstdlib>
#include <vector>

#include "../src/channel.h"

// (its arguments: the land's runs of tiles with commas between, and the tiles' size)
int main(int argc, char** argv) {
  std::vector<int> runs;
  for (char* at = argc > 1 ? argv[1] : nullptr; at && *at; at += *at == ',') runs.push_back(int(std::strtol(at, &at, 10)));
  const Land land(runs, argc > 2 ? float(std::atof(argv[2])) : 256);
  std::vector<float> in(9), out;
  while (std::fread(in.data(), 4, 9, stdin) == 9) {
    if (in[0] == 0) {
      out.push_back(channelBed(in[1], in[2], in[3], land));
      out.push_back(channelFields(in[2], in[3]));
    } else {
      out.push_back(keptOn(in[1], in[3], in[5], in[7]));
      out.push_back(keptOn(in[2], in[4], in[6], in[8]));
    }
  }
  std::fwrite(out.data(), 4, out.size(), stdout);
}
