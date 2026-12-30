// The web game's world, baked (ports/core/js/bake.ts): every mesh it would ever stream, with the rule
// for when each is drawn, read from the card as you come near and freed as you leave. A loader thread
// reads and inflates; the game thread only uploads and draws. Nothing of the world is built here.
#pragma once

#include <atomic>
#include <functional>
#include <memory>
#include <condition_variable>
#include <cstdint>
#include <cmath>
#include <mutex>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include <vector>

#include <glm/glm.hpp>

#include "threads.h"
#include "channel.h"
#include "distant.h"
#include "mapfiles.h"
#include "render.h"
#include "sites.h"

struct PackBlock {
  uint64_t at = 0;
  uint32_t size = 0, raw = 0;  // deflated, inflated
  bool present() const { return raw > 0; }
};

struct PackMesh {
  std::string name;
  uint32_t vertices = 0, indices = 0, instances = 0;
  bool wide = false;
  PackBlock position, normal, colour, index, instance, tint;
  glm::vec3 origin{0}, extent{0};
  uint32_t hex = 0xffffff;
  float glow = 0;
  std::string look = "plain";  // what it's made of (src/world/materials.ts): its photo and detail, natively too
  mutable int lookId = -2;     // its index among the looks (-1 plain; -2 not looked up yet)
  bool twoSided = false;       // seen from either face (three.js's DoubleSide): drawn without culling
  glm::mat4 matrix{1};
  glm::vec3 lo{0}, hi{0};
  bool lod = false;
  glm::vec3 lodCentre{0};
  float lodFrom = 0, lodTo = 0;
  bool near = false;
  float nearX = 0, nearZ = 0, nearRange = 0;
  bool hidden = false;
};

struct PackUnit {
  /** Horizon: a square of the ground out to the horizon, on a console: only those near enough to be seen are kept. */
  enum Kind { Always, Chunk, StandIn, Horizon } kind = Always;
  float x = 0, z = 0, range = 0;
  int standIn = -1;  // the coarse ground this chunk replaces
  int source = 0;    // which of the joined worlds it's from (Pack::Source)
  std::vector<PackMesh> meshes;  // (a newer pack's: only while the unit's loaded, from pack-meta.bin)
  bool lazy = false;              // its meshes in pack-meta.bin, read when it's loaded
  uint64_t metaAt = 0;
  uint32_t metaSize = 0;
};

/** A unit's meshes, inflated and ready to upload. */
struct LoadedUnit {
  int unit = -1;
  std::vector<Geometry> geometry;
  std::vector<Geometry> far;  // a cheap shape for far away (trees), or empty
  std::vector<std::vector<float>> instances, tints;
  std::vector<PackMesh> meshes;  // what they are (for a unit whose meshes are read when it's loaded)
  std::vector<DistantPiece> distant;  // the distant ground among them, to stand on
};

class Pack {
 public:
  /** One of the worlds the map is made of: its folder, and how far its own metres are moved (whole sectors). */
  struct Place {
    std::string dir;
    float x = 0, z = 0;
    bool backdrop = true;  // whether its distant land is drawn (not one whose square lies in an earlier world's)
    bool island = false;  // it stands in the sea by itself: the others' distant land isn't carried on to it
  };
  /** Each world's `dir` holds pack.json, pack.bin and floor.bin. Throws if they can't be read. */
  explicit Pack(const std::vector<Place>& worlds, std::function<void(float)> progress = {});
  ~Pack();
  const std::vector<PackUnit>& units() const { return units_; }
  /** Where landmarks are drawn in place of the map's own buildings: those aren't read in. Said before anything's asked for. */
  void leaveOutAt(Sites sites) { sites_ = std::move(sites); }
  /** Where you are: what's asked for is read, and handed back, nearest first. */
  void around(float x, float z);
  /** Ask for a unit's meshes (they come back through take()). */
  void request(int unit);
  /** Don't, after all (you've gone from there): whether it hadn't been read yet. */
  bool cancel(int unit);
  bool take(LoadedUnit& out);
  /** A unit loaded: its meshes kept with it (from `l`, for a unit whose meshes are read as it's loaded); on the
   * main thread, as it's uploaded. And let go again when it's freed. */
  void adopt(LoadedUnit& l);
  void forget(int unit);
  /** These will be loaded (the start, from a server): what they need sent for, on threads of its own. */
  void warm(std::vector<int> units);
  /** Load a unit now, on this thread (the start). */
  LoadedUnit loadNow(int unit);
  /** The web game's floor (decks included) at (x, z), or NaN off the tiles (or off the sectors held). */
  float floorAt(float x, float z) const;
  /** Where the worlds' ground is, and that as the script's told it (channel.h runsOf). */
  const Land& land() const { return land_; }
  const std::vector<int>& landRuns() const { return landRuns_; }
  float tileSize() const { return tileSize_; }
  /** The distant ground's own heights, all of it, with what's made where there's none (kept from the start: once only). */
  DistantHeights takeDistantHeights() { return std::move(heights_); }
  /** The distant ground's height at (x, z), where no world has a tile; NaN where one has, or there's none. */
  float distantAt(float x, float z) const;
  /** Whether there's a tile at (x, z) whose floor isn't held yet. */
  bool groundToCome(float x, float z) const {
    const int tx = int(std::floor(x / tileSize_)) - tx0_, tz = int(std::floor(z / tileSize_)) - tz0_;
    if (tx < 0 || tz < 0 || tx >= tw_ || tz >= th_) return false;
    const size_t c = size_t(tz) * tw_ + tx;
    return tiled_[c] && tileIndex_[c] < 0;
  }
  /** Whether the world is in sectors (sectors.json): its floor then comes and goes with them (addFloor, dropFloor). */
  bool sectored() const { return sectored_; }
  /** Which of the joined worlds has the tile at (x, z), or -1. */
  int worldAt(float x, float z) const {
    const int tx = int(std::floor(x / tileSize_)), tz = int(std::floor(z / tileSize_));
    if (lowOf_.empty() || tx < tx0_ || tz < tz0_ || tx >= tx0_ + tw_ || tz >= tz0_ + th_) return -1;
    return lowOf_[size_t(tz - tz0_) * tw_ + (tx - tx0_)];
  }
  /** A sector's tiles' floor (each floorSamples² u16, in the order given), held; or let go. */
  void addFloor(const std::vector<std::pair<int, int>>& tiles, const std::vector<uint16_t>& heights);
  void dropFloor(const std::vector<std::pair<int, int>>& tiles);
  std::string error() const;

 private:
  LoadedUnit load(int unit);
  /** The distant ground's own heights, all of it, read now. */
  DistantHeights distantHeights();
  /** Ground past the tiles where no world has any (distant.h groundPast), each square a unit that's always there. */
  void makeGround();
  void partHorizon();
  LoadedUnit loadMade(int unit, const MadeGround& ground) const;
  std::unordered_map<int, MadeGround> made_;  // by its unit
  DistantHeights heights_;
  /** A unit's meshes: those kept, or (a newer pack's) read from pack-meta.bin. */
  std::vector<PackMesh> meshesOf(int unit);
  /** A unit's blocks sent for, all together (`now`, or after whatever's wanted sooner). */
  void sendFor(const std::vector<PackMesh>& meshes, int unit, bool now);
  void run();
  struct Source {
    Place at;
    std::vector<std::unique_ptr<MapFile>> parts;
    std::vector<uint64_t> partAt;
    std::unique_ptr<MapFile> meta;  // pack-meta.bin (a newer pack's)
    size_t firstTile = 0;       // where its tiles start in the map's list of them
  };
  static size_t partOf(const Source& from, uint64_t at);
  /** Distant land (mesh `m` of the world `source`, `position` its points) kept below the other worlds' ground. */
  void sinkBackdrop(const PackMesh& m, int source, std::vector<float>& position) const;
  std::unordered_map<int, std::vector<DistantPiece>> distant_;  // by the unit it came with
  std::vector<bool> tiled_;     // whether there's a tile, held or not (by the grid below)
  std::vector<int> landRuns_;
  Land land_;  // where the worlds' ground is: past it every one's distant ground is let down to the sea
  void open(const Place& at, std::vector<std::pair<int, int>>& tiles, const std::function<void(float)>& progress);
  std::vector<uint8_t> inflate(const PackBlock& b, int source);

  std::vector<PackUnit> units_;
  Sites sites_;
  // the floor
  float floorStep_ = 2, tileSize_ = 256, hScale_ = 1, hOffset_ = 0;
  int floorSamples_ = 0, tx0_ = 0, tz0_ = 0, tw_ = 0, th_ = 0;
  std::vector<int> tileIndex_;  // (tz - tz0) * tw + (tx - tx0) -> tile, or -1
  std::vector<uint16_t> floor_;
  // joined worlds: which is each tile's (by the grid above, or -1), its place in lows_, and the lowest ground of its
  // 64 m squares, 4 by 4 (floor-low.bin: ports/floorlow.mjs)
  std::vector<int> lowAt_;
  std::vector<int8_t> lowOf_;
  std::vector<uint16_t> lows_;
 public:
  /** Bytes of the 2 m floor held. */
  size_t floorBytes() const { return floor_.capacity() * 2; }
 private:
  std::vector<int> freeFloor_;  // slots in floor_ let go, to be used again
  bool sectored_ = false;
  // the loader
  // pack.bin, in parts (pack.bin, pack.1.bin, ...) each under 4 GB: an SD card's FAT32 holds no bigger file.
  // Each part's first byte's place in the whole; a block never spans two.
  std::vector<Source> sources_;
  mutable std::mutex lock_;
  std::condition_variable wake_;
  std::unordered_set<int> todo_;
  std::vector<LoadedUnit> done_;
  size_t queuedBytes_ = 0;
  float aroundX_ = 0, aroundZ_ = 0;
  float awayFrom(int unit) const {
    const auto& u = units_[size_t(unit)];
    const float x = u.x - aroundX_, z = u.z - aroundZ_;
    return x * x + z * z;
  }
  std::string error_;
  std::atomic<bool> stop_{false};
  std::vector<Worker> threads_;
};
