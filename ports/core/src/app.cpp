#include "app.h"
#include "blocks.h"
#include "lighter.h"
#include "cover.h"

#include "waste.h"
#include "dress.h"
#include "gl.h"
#include "files.h"
#include "mapfiles.h"
#include "json.hpp"
#include "mixer.h"
#include "pace.h"

#include <algorithm>
#include <iterator>
#include <cctype>
#include <cstdlib>
#include <exception>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <sstream>
#include <stdexcept>

#include <glm/gtc/matrix_transform.hpp>

namespace {

// as the web game streams its chunks (src/world/chunks.ts): freed past range x 1.3 + 150 m
// a unit read in is let go this far past its range (times it, and more): the Switch keeps less (its memory)
#ifdef ARDUDWY_CONSOLE
constexpr float FREE_FACTOR = 1.15f;
#else
constexpr float FREE_FACTOR = 1.3f;
#endif
constexpr float FREE_MARGIN = 150;
constexpr float STREAM_MARGIN = 256;
// metres round you whose sectors of the map are held (as the web game's: what's drawn, 3.5 km, and a margin; the
// Switch's nearer, for its memory: its world's buildings, solids and roads to 2 km)
#ifdef ARDUDWY_CONSOLE
constexpr float SECTOR_RADIUS = 2000;
#else
constexpr float SECTOR_RADIUS = 4000;
#endif
constexpr float NEAR_YOU = 600;       // metres: what's round you, timed as it's read in after a jump
constexpr float BIG = 20000;          // metres across: the backdrop, pushed back in depth

std::string readText(const std::string& path) { return mapfiles::read(path); }

// the fog as the shader has it (world/fog.ts's fogAmount), for leaving out what it hides entirely
float fogAmount(const Frame& f, float d, float eyeY, float atY) {
  const float a = std::max(eyeY - f.seaLevel, 0.0f) / f.fogHeight, b = std::max(atY - f.seaLevel, 0.0f) / f.fogHeight;
  const float mean = std::fabs(b - a) < 1e-3f ? std::exp(-a) : (std::exp(-a) - std::exp(-b)) / (b - a);
  return 1 - std::exp(-f.fogBeta * d * mean);
}

}  // namespace

App::App(const AppConfig& cfg) {
  // the splash's bar and its line, as the start gets on (the lines are the web game's, from the bundle)
  const auto began = std::chrono::steady_clock::now();
  const int lineStart = int(std::chrono::duration_cast<std::chrono::milliseconds>(began.time_since_epoch()).count() % 1000);
  auto stage = [&](float f) {
    if (!cfg.progress || !script_) return;
    const float secs = std::chrono::duration<float>(std::chrono::steady_clock::now() - began).count();
    cfg.progress(f, script_->loadingLine(secs, lineStart, cfg.lang));
  };
  // (where the time goes, starting: minutes of it on a console)
  double marked = 0;
  auto mark = [&](const char* what) {
    const double now = std::chrono::duration<double>(std::chrono::steady_clock::now() - began).count();
    std::printf("start: %5.1f s  %s (to %.1f)\n", now - marked, what, now);
    marked = now;
  };
  script_ = std::make_unique<Script>(cfg.logicSource, [this](float x, float z) { return floorAt(x, z); }, cfg.saveDir, cfg.region);
  script_->starting(true);
  script_->drawnTop = [this](float x, float z, float low, float high) { return underfoot_.topAt(x, z, low, high); };
  if (cfg.tailor) script_->tailor = std::make_unique<Tailor>(cfg.logicSource);
  // your settings, God Mode and language, as you left them
  const std::string storedLang = script_->loadSettings();
  const std::string lang = cfg.langGiven ? cfg.lang : storedLang;
  mark("the rules read");
  stage(0.02f);
  worlds_ = {{cfg.worldDir}};
  // (joined.json: the worlds beside this one, each its folder from here and how far it's moved)
  nlohmann::json counties = nlohmann::json::array();
  if (const auto joins = nlohmann::json::parse(readText(cfg.worldDir + "joined.json"), nullptr, false); joins.is_array())
    for (const auto& j : joins) {
      const std::string dir = cfg.worldDir + j.at("dir").get<std::string>();
      if (mapfiles::there(dir + "pack.json")) {
        // (an island: said so, or as it was at first, by the box of sea round it)
        worlds_.push_back({dir, j.at("x").get<float>(), j.at("z").get<float>(), j.value("backdrop", true), j.value("island", false) || j.contains("sea")});
        if (j.contains("region")) counties.push_back({{"region", j["region"]}, {"x", j["x"]}, {"z", j["z"]}});
      } else
        std::printf("joined: %s isn't here\n", dir.c_str());
    }
  script_->setJoins(counties.dump());
  if (mapfiles::remote(cfg.worldDir)) {
    // everything the start reads whole, sent for together (one after another, most of the time went on waiting for each)
    std::vector<std::string> all;
    for (const char* name : {"pack.json", "floor-low.bin", "sectors.json", "places.json", "airfield.json", "water.json", "railway-built.json", "map.json", "map.bin", "map-shapes.json"})
      for (const auto& w : worlds_) all.push_back(w.dir + name);
    mapfiles::soon(all, true);
  }
  pack_ = std::make_unique<Pack>(worlds_, [&](float part) { stage(0.02f + part * 0.20f); });
  mark("the pack");
  if (const auto sites = nlohmann::json::parse(script_->text("LANDMARK_SITES"), nullptr, false); sites.is_array()) pack_->leaveOutAt(sites.get<Sites>());
  if (pack_->land().given()) script_->setLand(pack_->landRuns(), pack_->tileSize());
  stage(0.22f);
  // the look comes from the web game's own code, through the bundle
  seaLevel_ = float(script_->look("SEA_LEVEL"));
  Look look;
  look.sea = uint32_t(script_->look("SEA_COLOUR"));
  setLook(look);
  // where a new game starts: as asked (--at), else the region's
  float regionX = cfg.startX, regionZ = cfg.startZ;
  if (std::isnan(regionX) || std::isnan(regionZ)) script_->regionStart(regionX, regionZ);
  // a world in sectors: those round the start held (their floor, solids, decks, roads and buildings); else the
  // whole map's, read now
  worldDir_ = cfg.worldDir;
  const auto profile = nlohmann::json::parse(script_->text("RAIL_PROFILE"), nullptr, false);
  if (profile.is_array()) for (const auto& p : profile)
    railProfile_.emplace_back(p.at(0).get<float>(),p.at(2).get<float>(),p.at(1).get<float>());
  const auto none = nlohmann::json::parse(script_->text("NOT_STRUCTURES"), nullptr, false);
  if (none.is_array()) for (const auto& r : none) notStructures_.emplace_back(r.at("x0"), r.at("z0"), r.at("x1"), r.at("z1"));
  const auto under = nlohmann::json::parse(script_->text("UNDERPASSES"), nullptr, false);
  if (under.is_array()) for (const auto& u : under) {
    const auto &a = u.at("from"), &b = u.at("to");  // (x, z, and the road's height there)
    Underpass p{{a.at(0), a.at(2), a.at(1)}, {b.at(0), b.at(2), b.at(1)}, u.at("half"), u.at("headroom"), {}};
    for (const auto& w : u.at("ways")) {
      const auto& c = w.at("points");
      p.ways.push_back({{c.at(0), c.at(1)}, {c.at(c.size() - 2), c.at(c.size() - 1)}, w.at("width")});
    }
    underpasses_.push_back(std::move(p));
  }
  const auto underLights = nlohmann::json::parse(script_->text("UNDER_LIGHTS"), nullptr, false);
  if (underLights.is_array()) for (const auto& u : underLights) underLights_.push_back(u.get<std::array<float, 12>>());
  sectored_ = pack_->sectored();
  if (sectored_) {
    // (named as src/world/joined.ts names them: a square an earlier world has too, with this world's number after)
    for (size_t k = 0; k < worlds_.size(); k++) {
      const auto own = nlohmann::json::parse(readText(worlds_[k].dir + "sectors.json"));
      const float size = own.at("size").get<float>();
      for (const auto& c : own.at("list")) {
        const int a = c[0].get<int>(), b = c[1].get<int>();
        std::string key = std::to_string(a + int(std::lround(worlds_[k].x / size))) + "_" + std::to_string(b + int(std::lround(worlds_[k].z / size)));
        if (sectorFrom_.count(key)) key += "_" + std::to_string(k);
        sectorFrom_[key] = {int(k), std::to_string(a) + "_" + std::to_string(b)};
      }
    }
    std::printf("sectors: %d in the world\n", script_->setSectors(joinedText("sectors"), SECTOR_RADIUS));
    holdSectors(regionX, regionZ, true);
#ifdef ARDUDWY_LOOKS
    if (mapfiles::remote(cfg.worldDir)) {  // (the photographs, after the ground, and before they're looked at)
      bool eryri = false;
      int textures = 1;
      float distance = 1;
      Script::FarReach reach;
      script_->nativeVideo(eryri, textures, distance, fpsLimit_, reach);
      mapfiles::soon(Looks::files(cfg.worldDir, eryri));
      mapfiles::soon(Skins::files(cfg.worldDir, script_->text("SKIN_TABLE")));
    }
#endif
    mark("the ground, roads and buildings round you");
    stage(0.48f);
  } else {
    // every deck stood on, exactly (an older bake has none: the floor grid alone, as before)
    const std::string decks = readText(cfg.worldDir + "decks.json");
    if (!decks.empty()) script_->setDecks(decks);
  }
  const std::string places = joinedText("places");
  script_->createPlayer(regionX, regionZ, places, lang);
  // the places, for naming on the large map
  {
    const nlohmann::json pj = nlohmann::json::parse(places, nullptr, false);
    if (pj.is_object() && pj.contains("streets") && pj["streets"].is_array())
      for (const auto& p : pj["streets"])
        if (p.is_object() && p.contains("name") && p.contains("x") && p.contains("z"))
          streets_.push_back({p.value("name", std::string()), "street", p.value("x", 0.0f), p.value("z", 0.0f)});
    if (pj.is_object() && pj.contains("places") && pj["places"].is_array())
      for (const auto& p : pj["places"])
        if (p.is_object() && p.contains("name") && p.contains("x") && p.contains("z"))
          places_.push_back({p.value("name", std::string()), p.value("kind", std::string()), p.value("x", 0.0f), p.value("z", 0.0f)});
  }
  if (!std::isnan(cfg.startYaw)) script_->face(cfg.startYaw);
  script_->createSky();
  script_->createMenu(
      "Contains OS data © Crown copyright and database right; LiDAR from Natural Resources Wales (Open Government Licence); "
      "map data © OpenStreetMap contributors (ODbL).\nContains Ordnance Survey data © Crown copyright and database right 2026.", cfg.installedWorlds);
  if (cfg.straightIn) script_->menuCommand("skipTitle");
  menu_ = script_->menuView();
  // the people: the web game's walkers, near you
  mark("you, the sky and the menu");
  stage(0.55f);
  // everything solid, so you (and everyone) walk round walls and buildings, not through them
  if (!sectored_) {
    const auto t1 = std::chrono::steady_clock::now();
    const std::string bytes = readText(cfg.worldDir + "solids.bin");
    // finer buckets than the web game's 256 m: each collision test then looks at far fewer footprints
    const int n = script_->setSolids(std::vector<uint8_t>(bytes.begin(), bytes.end()), 32);
    std::printf("solids: %d in %.1f s\n", n, std::chrono::duration<double>(std::chrono::steady_clock::now() - t1).count());
  }
  stage(0.7f);
  // Llanbedr airfield, for its aircraft (read before the town, which makes them)
  if (const std::string af = joinedText("airfield"); !af.empty()) std::printf("airfield: %d runways\n", script_->setAirfield(af));
  // the lakes and the reservoir (where cars stop; the reservoir's private land), read before the town
  if (const std::string wj = joinedText("water"); !wj.empty()) std::printf("water: %d bodies\n", script_->setWater(wj));
  // the people and the traffic: the web game's own, near you
  // the buildings first: the town puts packets inside them (and names the pubs)
  if (!sectored_)
    if (const std::string bj = readText(cfg.worldDir + "buildings.json"); !bj.empty()) std::printf("buildings: %d\n", script_->setBuildings(bj));
  // (in sectors, the town's roads are the held sectors' already: "null")
  mark("the airfield and the water");
  script_->createTown(sectored_ ? std::string("null") : readText(cfg.worldDir + "roads-public.json"));
  for (const Script::Shape& sh : script_->townShapes()) {
    townShapes_.emplace_back();
    townShapes_.back().upload(fromArrays(sh.arrays, sh.hex, sh.glow));
    townShapes_.back().twoSided = sh.twoSided;
    townShapes_.back().surface = {sh.roughness, sh.metalness, sh.detailKind};
  }
  town_.resize(townShapes_.size());
  mark("the town");
  stage(0.85f);
  // the buildings: their doors, and the rooms behind them
  // the trains, on the railway the bake cut to the built world
  if (const std::string rail = readText(cfg.worldDir + "railway-built.json"); !rail.empty()) std::printf("railway: %d stations\n", script_->createTrains(rail));
  // (and each region's joined to it: only the first's was read, and there was no line anywhere in Leicestershire)
  for (size_t k = 1; k < worlds_.size(); k++)
    if (const std::string rail = readText(worlds_[k].dir + "railway-built.json"); !rail.empty())
      std::printf("railway: %d stations more\n", script_->joinRailway(rail, worlds_[k].x, worlds_[k].z));
  mark("the railways");
  // carry on where you left off (and read the world round there, not round the start)
  float startX = regionX, startZ = regionZ;
  if (script_->loadGame(startX, startZ)) std::printf("save: carrying on at %.0f, %.0f\n", startX, startZ);
  // arriving from another region: how (travel.json, written by the one you left), taken up once
  saveDir_ = cfg.saveDir;
  {
    const std::string path = cfg.saveDir + "travel.json";
    const std::string text = readText(path);
    if (!text.empty()) {
      removeFile(path);
      if (script_->arrive(text)) {
        std::printf("travel: arrived from another region\n");
        fade_ = 1;  // (in from black: you were faded out leaving the other)
        if (cfg.flight.scene > 0) crossing_ = cfg.flight, crossing_.black = 0;  // (or down out of the clouds, flown in one go)
      }
    }
  }
  if (mapfiles::remote(cfg.worldDir)) {  // (the scenery round there, coming in while everything else is made ready)
    bool eryri = false;
    int textures = 1;
    float distance = 1;
    Script::FarReach reach;
    script_->nativeVideo(eryri, textures, distance, fpsLimit_, reach);
    pack_->warm(startUnits(startX, startZ, distance));
  }
  if (sectored_) holdSectors(startX, startZ, true);
  // (left to itself, the script's heap was gone through whole each time it grew by half, as squares of the map came in:
  // 180 ms, and nothing found to clear. What's let go of is freed as it goes; this is only for what goes round in circles)
#ifdef ARDUDWY_CONSOLE
  script_->cleanUpAt(size_t(1) << 30);  // (as much as it can spare)
#else
  script_->cleanUpAt(size_t(2) << 30);
#endif
  if (cfg.startMinutes >= 0) script_->setTime(cfg.startMinutes);

  mark("your save, and round there");
  renderer_ = std::make_unique<Renderer>(script_->text("FOG_GLSL"), script_->text("WATER_GLSL") + "\n" + script_->text("CLOSE_DETAIL_GLSL") + "\n" + script_->text("GRASS_LIGHT_GLSL") + "\n" + script_->text("FOLIAGE_GLSL") + "\n" + script_->text("SURFACE_GLSL") + "\n" + script_->text("FIRE_GLSL"), script_->text("FALLEN_GLSL") + "\n" + script_->text("WASTE_GLSL") + "\n" + script_->text("FIRE_GLSL") + "\n" + script_->text("TURF_GLSL"), script_->text("UNDER_GLSL"));
#ifdef ARDUDWY_LOOKS
  mark("the shaders");
  // what the surfaces are made of (the web game's photos and details), where this build draws them
  looks_ = std::make_unique<Looks>(cfg.worldDir);
  skinsDir_ = worlds_[0].dir;  // (the first of the joined worlds baked with them: one from before draws plain)
  for (const auto& w : worlds_)
    if (mapfiles::there(w.dir + "textures/skins/plastered_wall/color.jpg")) {
      skinsDir_ = w.dir;
      break;
    }
#ifdef ARDUDWY_CONSOLE
  constexpr int side = 256;
#else
  constexpr int side = 512;
#endif
  skins_ = std::make_unique<Skins>(skinsDir_, script_->text("SKIN_TABLE"), side);
  looks_->setSkins(skins_.get());
  renderer_->setLooks(looks_.get());
#endif
  {
    mark("the photographs");
    // the trees and bushes in leaf (src/world/foliage.ts)
    const Script::Foliage f = script_->foliage();
    if (f.shapes.size() == size_t(Plants::KINDS) * Plants::STRENGTHS) {
      for (int k = 0; k < Plants::KINDS * Plants::STRENGTHS; k++) {
        Mesh& m = plants_.shapes[k / Plants::STRENGTHS][k % Plants::STRENGTHS];
        m.upload(fromArrays(f.shapes[size_t(k)], 0xffffff));
        m.twoSided = true;
        m.surface = {0.9f, 0, 0};
      }
      for (size_t k = 0; k < f.reach.size() && k < 3; k++) plants_.reach[k] = f.reach[k];
      for (size_t k = 0; k < f.greens.size() && k < size_t(Plants::KINDS); k++) plants_.greens[k] = f.greens[k];
      plants_.paint(f.leaves, f.size);
    }
    renderer_->setLeaves(plants_.leaves);
  }
  applyVideo();  // Restore streaming distance before choosing the initial units.
  mark("the leaves");
  stage(0.89f);
  sea_.upload(seaMesh(45000, seaLevel_));
#ifdef ARDUDWY_CONSOLE
  renderer_->setGoods(Pictures({{cfg.goodsFile, 2}}).next());
#else
  renderer_->setGoods(Pictures({{cfg.goodsFile, 1}}).next());
#endif
  text_ = std::make_unique<Text>(cfg.fontFile);
  script_->wooded = [this](float x, float z, bool bare) { return (map_ && map_->wooded(x,z,bare)) || (bare && !grassy(x, z)); };
  script_->field = [this](float x, float z) { return field(x, z); };
  map_ = std::make_unique<MapView>(worlds_, [this](float x, float z) { return pack_->worldAt(x, z); }, pack_->land(), pack_->takeDistantHeights(), seaLevel_, script_->text("WASTED_MAP_GLSL"));

  mark("the map");
  // what's always there (the coarse ground everywhere, the backdrop, water) and the chunks round the
  // start, read before play so you never stand in an empty world
  const auto t0 = std::chrono::steady_clock::now();
  units_.resize(pack_->units().size());
  for (size_t k = 0; k < units_.size(); k++) {
    const PackUnit& pu = pack_->units()[k];
    if (byDistance(pu)) {
      // (by its usual range: the ground's levels go 5 km and more, the buildings' plain blocks 3.5, trees and roads over 1)
      const auto kind = pu.kind == PackUnit::Horizon ? Reach::Horizon : pu.kind == PackUnit::StandIn ? (pu.range == 3500 ? Reach::Blocks : Reach::Ground) : pu.range >= 1200 ? Reach::Wide : Reach::Near;
      distances_.push_back({pu.x, pu.z, pu.range, int(k), kind});
    } else {
      units_[k].shown = true;  // (what's always there, and an older pack's stand-ins, until a chunk over one is shown)
      fixedUnits_.push_back(int(k));
    }
  }
  const std::vector<int> initial = startUnits(startX, startZ, renderDistance_);
  for (int k : initial) if (byDistance(pack_->units()[size_t(k)])) activeUnits_.push_back(k);
  auto lastProgress = t0;
  // (from a server: all sent for, and taken as they come)
  const bool remote = mapfiles::remote(cfg.worldDir);
  if (remote) {
    pack_->around(startX, startZ);
    for (int k : initial) units_[size_t(k)].state = Unit::Loading, pack_->request(k);
  }
  for (size_t k = 0; k < initial.size(); k++) {
    LoadedUnit l;
    if (!remote) l = pack_->loadNow(initial[k]);
    else
      while (!pack_->take(l)) {
        if (const std::string e = pack_->error(); !e.empty()) throw std::runtime_error(e);
        std::this_thread::sleep_for(std::chrono::milliseconds(2));
        if (std::chrono::steady_clock::now() - lastProgress > std::chrono::milliseconds(100)) {
          stage(0.90f + 0.09f * float(k) / float(initial.size()));
          lastProgress = std::chrono::steady_clock::now();
        }
      }
    upload(l);
    if (std::chrono::steady_clock::now() - lastProgress > std::chrono::milliseconds(100)) {
      stage(0.90f + 0.09f * float(k) / float(initial.size()));
      lastProgress = std::chrono::steady_clock::now();
    }
  }
#ifdef ARDUDWY_CONSOLE
  apart_ = true;
#endif
  if (const char* say = std::getenv("ARDUDWY_APART")) apart_ = *say == '1';  // (to see one against the other)
  waterWindow_ = {int(script_->look("WATER_WINDOW_SIZE")), float(script_->look("WATER_WINDOW_STEP"))};
  wasteWindow_ = {int(script_->look("WASTE_WINDOW_SIZE")), float(script_->look("WASTE_WINDOW_STEP"))};
  askText_ = cfg.askText;
  playVoices_ = cfg.playVoices;
  pendingCommands_ = cfg.commands;
  if (!cfg.serverUrl.empty() && net::able()) mail_ = std::make_unique<Mail>(cfg.serverUrl, cfg.serverKey);
  script_->starting(false);
  stage(1.f);
  mark("the world round you");
  std::printf("world: read in %.1f s\n", std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count());
}

App::~App() {
  try {
    rules_.finish();
  } catch (...) {  // (it's over either way)
  }
  mapfiles::letGo();  // (nothing more's waited for: the loaders end)
  if (sectorReader_.joinable()) sectorReader_.join();
  // what's on the GPU, let go (the Switch goes to another region, or another game, in the same program)
  for (Unit& u : units_)
    for (Drawn& d : u.drawn) {
      d.instanced.free();
      d.mesh.free();
      d.farInstanced.free();
      d.farMesh.free();
      if (d.grove) d.grove->free();
    }
  plants_.free();
  for (auto& [id, m] : movers_) m.free();
  for (auto& [id, m] : moverShapes_) m.free();
  for (Instanced& m : town_) m.free();
  for (Mesh& m : townShapes_) m.free();
  sea_.free();
  // leaving: saved, as the web game is on leaving the page; but not while an error is unwinding (the game's
  // state may be half-way through a step: the last good save, two seconds old at most, stands), and a
  // destructor must never throw
  if (!script_ || std::uncaught_exceptions() > 0) return;
  try {
    script_->saveGame();
  } catch (...) {
  }
}

std::vector<int> App::startUnits(float x, float z, float distance) const {
  std::vector<int> out;
  for (size_t k = 0; k < pack_->units().size(); k++) {
    const PackUnit& u = pack_->units()[k];
    const bool start = byDistance(u) && std::hypot(u.x - x, u.z - z) <= u.range * (u.kind == PackUnit::Horizon ? 1 : distance);
    if (byDistance(u) && !start) continue;
    // Keep the full landscape and nearby streets. Let the nearest-first
    // worker bring in distant chunks once their fallback is on screen.
    if (start && u.kind == PackUnit::Chunk && u.standIn >= 0 && std::hypot(u.x - x, u.z - z) > 850) continue;
    out.push_back(int(k));
  }
  return out;
}

bool App::byDistance(const PackUnit& u) {
  // (the chunks, and a newer pack's stand-ins: each tile's 8 m and 16 m ground, which have a range)
  return u.kind == PackUnit::Chunk || u.kind == PackUnit::Horizon || (u.kind == PackUnit::StandIn && u.range > 0);
}

void App::applyVideo() {
  bool want = false;
  int textures = 1;
  float distance = 1.f;
  Script::FarReach reach;
  script_->nativeVideo(want, textures, distance, fpsLimit_, reach);
  renderer_->useClouds(reach.clouds);
  const bool further = reach.wide != farReach_.wide || reach.blocks != farReach_.blocks;
  farReach_ = reach;
  if (distance != renderDistance_ || further) {
    renderDistance_ = distance;
    haveCandidates_ = false;  // Rebuild the search area even when standing still.
  }
#ifdef ARDUDWY_LOOKS
  if (want == eryriOn_ && (!want || textures == eryriTextures_)) return;
  std::string why;
  auto classic = [&](const std::string& reason) {
    renderer_->useEryri(false, why);
    renderer_->setLooks(looks_.get());
    eryriSkins_.reset();
    eryriLooks_.reset();  // (its scans' graphics memory given back)
    eryriOn_ = false;
    if (!reason.empty()) {
      std::printf("ERYRI couldn't start: %s\n", reason.c_str());
      script_->nativeEryriFailed(reason);
    }
  };
  if (!want) return classic("");
  // (chosen as you play from a server: its photographs come first, then it's drawn: a few seconds, or half a minute)
  if (!units_.empty() && !mapfiles::here(Looks::files(worldDir_, true))) {
    videoWaits_ = true;
    return;
  }
  videoWaits_ = false;
  if (!eryriLooks_ || textures != eryriTextures_) {
    const auto t0 = std::chrono::steady_clock::now();
    eryriLooks_.reset();  // (the other size's freed before this one's read)
    auto scans = std::make_unique<Looks>(worldDir_, textures);
    if (!scans->failed().empty()) return classic(scans->failed());
    eryriSkins_ = textures < 2 ? std::make_unique<Skins>(skinsDir_, script_->text("SKIN_TABLE"), 1024) : nullptr;  // (else Classic's 512)
    scans->setSkins(eryriSkins_ && eryriSkins_->colour ? eryriSkins_.get() : skins_.get());
    eryriLooks_ = std::move(scans);
    eryriTextures_ = textures;
    std::printf("eryri: the scans (1/%d) read in %.1f s\n", textures, std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count());
  }
  if (!renderer_->useEryri(true, why)) return classic(why);
  renderer_->setLooks(eryriLooks_.get());
  eryriOn_ = true;
#endif
}

std::string App::joinedText(const std::string& kind) {
  std::vector<Script::Joined> others;
  for (size_t k = 1; k < worlds_.size(); k++) others.push_back({worlds_[k].x, worlds_[k].z, readText(worlds_[k].dir + kind + ".json"), worlds_[k].island});
  return script_->joined(kind, readText(worlds_[0].dir + kind + ".json"), others);
}

/** A sector's files from a server, sent for together. */
static void sendForSector(const std::string& dir) {
  if (!mapfiles::remote(dir)) return;
  std::vector<std::string> all;
  for (const char* name : {"sector.json", "floor.bin", "under.bin", "solids.bin", "decks.json", "roads-public.json", "buildings.json"}) all.push_back(dir + name);
  mapfiles::soon(all, true);
}

App::SectorData App::readSector(std::string dir, Pack::Place at) {
  SectorData data;
  data.at = at;
  sendForSector(dir);
  const auto sj = nlohmann::json::parse(readText(dir + "sector.json"));
  for (const auto& t : sj.at("tiles")) data.tiles.emplace_back(t.at(0).get<int>(), t.at(1).get<int>());
  auto binary = [&](const char* name, auto& dest) {
    const std::string bytes = readText(dir + name);
    if ((bytes.empty() && !mapfiles::there(dir + name)) || bytes.size() % sizeof(dest[0])) throw std::runtime_error("Invalid sector file " + dir + name);
    dest.resize(bytes.size() / sizeof(dest[0]));
    if (!bytes.empty()) std::memcpy(dest.data(), bytes.data(), bytes.size());
  };
  for (auto& [tx, tz] : data.tiles) tx += int(std::lround(at.x / 256)), tz += int(std::lround(at.z / 256));
  binary("floor.bin", data.heights);
  // (the ground under the bridges, where the floor has their decks: ports/core/js/underDecks.ts. The decks themselves
  // are decks.json's, for whoever's up on them)
  if (std::istringstream file(readText(dir + "under.bin")); !file.str().empty()) {
    uint32_t n = 0;
    file.read(reinterpret_cast<char*>(&n), sizeof n);
    if (file && n <= data.heights.size()) {
      std::vector<uint32_t> point(n);
      std::vector<uint16_t> to(n);
      file.read(reinterpret_cast<char*>(point.data()), std::streamsize(n * sizeof(uint32_t)));
      file.read(reinterpret_cast<char*>(to.data()), std::streamsize(n * sizeof(uint16_t)));
      if (file)
        for (uint32_t k = 0; k < n; k++)
          if (point[k] < data.heights.size()) {
            data.heights[point[k]] = to[k];
            const auto& tile = data.tiles[point[k] / (data.heights.size() / data.tiles.size())];
            if (data.bridged.empty() || data.bridged.back() != tile) data.bridged.push_back(tile);
          }
      uint32_t m = 0;
      file.read(reinterpret_cast<char*>(&m), sizeof m);
      if (file && m < 100000) {
        std::vector<float> xz(size_t(m) * 2);
        file.read(reinterpret_cast<char*>(xz.data()), std::streamsize(xz.size() * sizeof(float)));
        if (file)
          for (uint32_t k = 0; k < m; k++) data.piers.push_back({xz[k * 2] + at.x, xz[k * 2 + 1] + at.z});
      }
    }
  }
  binary("solids.bin", data.solids);
  data.decks = readText(dir + "decks.json");
  data.roads = readText(dir + "roads-public.json");
  data.buildings = readText(dir + "buildings.json");
  return data;
}

void App::adoptSector(const std::string& key, SectorData data) {
  pack_->addFloor(data.tiles, data.heights);
  bridged_.insert(data.bridged.begin(), data.bridged.end());
  for (const glm::vec2& p : data.piers) piersInRoads_.insert({int(std::floor(p.x * 2)), int(std::floor(p.y * 2))});
  sectorTiles_[key] = std::move(data.tiles);
  script_->addSector(key, data.solids, data.decks, data.roads, data.buildings, data.at.x, data.at.z);
}

std::pair<std::string, Pack::Place> App::placeOfSector(const std::string& key) const {
  const auto from = sectorFrom_.find(key);
  if (from == sectorFrom_.end()) return {worldDir_ + "sectors/" + key + "/", worlds_[0]};
  const Pack::Place& at = worlds_[size_t(from->second.first)];
  return {at.dir + "sectors/" + from->second.second + "/", at};
}

App::SectorData App::sectorAt(const std::string& key) {
  const auto [dir, at] = placeOfSector(key);
  return readSector(dir, at);
}

// One read in flight. The worker owns its bytes and never touches QuickJS
// or the live floor. A cancelled read is discarded when it finishes.
void App::pumpSector() {
  if (sectorRead_.valid()) {
    if (sectorRead_.wait_for(std::chrono::seconds(0)) != std::future_status::ready) return;
    auto data = sectorRead_.get();
    if (!readingKey_.empty()) adoptSector(readingKey_, std::move(data));
    readingKey_.clear();
  }
  if (!waitingSectors_.empty()) {
    readingKey_ = waitingSectors_.front();
    waitingSectors_.erase(waitingSectors_.begin());
    sendForSector(placeOfSector(readingKey_).first);
    if (!waitingSectors_.empty()) sendForSector(placeOfSector(waitingSectors_.front()).first);  // (and the next: no more, or the one you're in comes no sooner than all of them)
    auto read = std::make_shared<std::packaged_task<SectorData()>>([this, key = readingKey_] { return sectorAt(key); });
    sectorRead_ = read->get_future();
    if (sectorReader_.joinable()) sectorReader_.join();  // (done: its answer's been had)
    sectorReader_ = Worker(Work::Read, [read] { (*read)(); });
  }
}

void App::holdSectors(float x, float z, bool now) {
  const auto tRead = std::chrono::steady_clock::now();
  const nlohmann::json j = nlohmann::json::parse(script_->sectorUpdate(x, z), nullptr, false);
  if (!j.is_object()) return;
  bool changed = false;
  for (const auto& k : j.value("drop", nlohmann::json::array())) {
    const std::string key = k.get<std::string>();
    if (readingKey_ == key) readingKey_.clear();
    waitingSectors_.erase(std::remove(waitingSectors_.begin(), waitingSectors_.end(), key), waitingSectors_.end());
    if (!sectorTiles_.count(key)) continue;
    script_->dropSector(key);
    pack_->dropFloor(sectorTiles_[key]);
    sectorTiles_.erase(key);
    changed = true;
  }
  if (now)
    for (const auto& k : j.value("fetch", nlohmann::json::array())) sendForSector(placeOfSector(k.get<std::string>()).first);
  for (const auto& k : j.value("fetch", nlohmann::json::array())) {
    const std::string key = k.get<std::string>();
    if (!now) {
      waitingSectors_.push_back(key);
      continue;
    }
    adoptSector(key, sectorAt(key));
    changed = true;
  }
  if (changed) std::printf("sectors: read in %.0f ms\n", std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - tRead).count());
  // (a sector read is indexed a slice a frame, by stream: sectorWork; at the start, all at once)
  if (now) relayerIfReady(0);
}

std::string App::memoryReport() const {
  char out[160];
  std::snprintf(out, sizeof out, "script heap %.0f MB, GPU buffers %.0f MB, floor %.0f MB, %zu sectors", double(script_->heapBytes()) / 1048576.0,
                double(gpuBytes) / 1048576.0, double(pack_->floorBytes()) / 1048576.0, sectorTiles_.size());
  // the scenery on the graphics card, by how far off it's seen from: what's always there, then nearest first
  static const char* const KINDS[] = {"always", "near", "wide", "blocks", "ground", "horizon"};
  size_t bytes[6] = {}, held[6] = {};
  const auto count = [&](size_t k, int kind) {
    const Unit& u = units_[k];
    if (u.state != Unit::In && u.drawn.empty()) return;
    held[kind]++;
    for (const Drawn& d : u.drawn) bytes[kind] += d.mesh.bytes + d.farMesh.bytes + d.instanced.bytes + d.farInstanced.bytes;
  };
  for (const int k : fixedUnits_) count(size_t(k), 0);
  for (const Reach& r : distances_) count(size_t(r.id), 1 + int(r.kind));
  std::string scenery;
  for (int k = 0; k < 6; k++) scenery += std::string(k ? ", " : "") + KINDS[k] + " " + std::to_string(bytes[k] >> 20) + " MB in " + std::to_string(held[k]);
  size_t town = 0, moving = 0;
  for (const Mesh& m : townShapes_) town += m.bytes;
  for (const auto& [id, m] : moverShapes_) moving += m.bytes;
  scenery += ", far ground " + std::to_string(groundPages().bytes() >> 20) + " MB; the town's shapes " + std::to_string(town >> 20) + " MB in " + std::to_string(townShapes_.size()) + ", movers' " +
             std::to_string(moving >> 20) + " MB in " + std::to_string(moverShapes_.size());
  return std::string(out) + "; " + script_->heapReport() + "; scenery: " + scenery + "; " + std::to_string(units_.size() * (sizeof(PackUnit) + sizeof(Unit) + sizeof(Reach)) >> 20) + " MB of lists";
}

void App::relayerIfReady(double ms) {
  if (!script_->sectorWork(ms)) return;
  const auto t0 = std::chrono::steady_clock::now();
  // (finer buckets than the web game's 256 m: each collision test then looks at far fewer footprints)
  script_->relayerSectors(32);
  std::printf("sectors: %zu held, merged in %.0f ms\n", sectorTiles_.size(), std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count());
}

// Same shoulder and approach transitions as src/world/railBed.ts for existing packs.
float App::cutBed(float x, float z, float terrain) const {
  if (railProfile_.empty() || z < railProfile_.front().z || z > railProfile_.back().z) return terrain;
  for (size_t i=1; i<railProfile_.size(); ++i) {
    const auto& a = railProfile_[i-1];
    const auto& b = railProfile_[i];
    if (z > b.z) continue;
    const auto p = glm::mix(a,b,(z-a.z)/(b.z-a.z));
    const float weight = std::min({1.f,(11-std::abs(x-p.x))/4,(z-railProfile_.front().z)/25,(railProfile_.back().z-z)/25});
    if (weight > 0) return terrain + weight * std::min(0.f,p.y-terrain);
    break;
  }
  return terrain;
}

float App::floorAt(float x, float z) const {
  const float h = pack_->floorAt(x, z);
  if (!std::isnan(h)) return cutBed(x, z, h);
  const float far = pack_->distantAt(x, z);  // (past the tiles)
  return std::isnan(far) ? seaLevel_ : far;
}

/** What a mesh of the map counts as in the log of the graphics chip's time, by its name. */
static Draws drawsOf(const std::string& name) {
  static constexpr std::pair<const char*, Draws> KINDS[] = {
      {"tile", Draws::Ground}, {"backdrop", Draws::Ground}, {"roads:", Draws::Roads}, {"buildings:far:", Draws::FarBuildings},
      {"buildings", Draws::Buildings}, {"structure", Draws::Buildings}, {"vegetation:trees", Draws::Trees}, {"vegetation:", Draws::Plants}};
  for (const auto& [start, kind] : KINDS)
    if (name.rfind(start, 0) == 0) return kind;
  return Draws::Rest;
}

/** What becomes of a mesh of the world's where a bomb's been (src/world/devastation.ts wasteKind, the same). */
static int wasteKind(const std::string& name) {
  const auto is = [&](const char* start) { return name.rfind(start, 0) == 0; };
  if (is("vegetation:trees") || is("grove")) return 2;
  if (is("buildings") || is("structure") || is("barriers") || is("walls") || is("vegetation") ||
      is("landmark") || is("clockTower") || is("maidOfHarlech"))
    return 1;
  return is("tile") || is("backdrop") || is("roads") ? 3 : 0;
}

int App::lookOf(const PackMesh& pm) const {
  // (found once per mesh, by its name, then kept)
  // (the distant ground's baked as plain paint: now you can walk on it, it's ground like any other)
  if (pm.lookId == -2) pm.lookId = looks_ ? looks_->index(pm.name.rfind("backdrop", 0) == 0 ? "ground" : pm.look) : -1;
  return pm.lookId;
}

bool App::grassy(float x, float z) const {
  const auto tile = grassy_.find({int(std::floor(x / 256)), int(std::floor(z / 256))});
  if (tile == grassy_.end()) return true;  // (not known yet)
  const int i = std::clamp(int((x - 256 * std::floor(x / 256)) / 2 + 0.5f), 0, 128), j = std::clamp(int((z - 256 * std::floor(z / 256)) / 2 + 0.5f), 0, 128);
  return tile->second[size_t(j) * 129 + i];
}

int App::field(float x, float z) const {
  const auto tile = fields_.find({int(std::floor(x / 256)), int(std::floor(z / 256))});
  if (tile == fields_.end()) return -1;
  const int i = std::clamp(int((x - 256 * std::floor(x / 256)) / 2 + 0.5f), 0, 128), j = std::clamp(int((z - 256 * std::floor(z / 256)) / 2 + 0.5f), 0, 128);
  return tile->second[size_t(j) * 129 + i];
}

void App::upload(LoadedUnit& l) {
  pack_->adopt(l);  // (its meshes, read with it, kept with it while it's loaded)
  Unit& u = units_[size_t(l.unit)];
  const PackUnit& pu = pack_->units()[size_t(l.unit)];
  u.drawn.resize(pu.meshes.size());
  for (size_t k = 0; k < pu.meshes.size(); k++) {
    // Legacy bridge batches store each slab or pier as 12 consecutive
    // triangles. Collapse only narrow vertical boxes inside a clear span.
    const auto& mesh = pu.meshes[k];
    if (mesh.name.rfind("structure", 0) == 0) {
      // (treetops the map took for a castle: with nothing in it, it's never drawn, nor lit)
      const float x = (mesh.lo.x + mesh.hi.x) / 2, z = (mesh.lo.z + mesh.hi.z) / 2;
      for (const glm::vec4& r : notStructures_)
        if (x >= r.x && x <= r.z && z >= r.y && z <= r.w) l.geometry[k] = {};
    }
    auto& vertices = l.geometry[k].v;
    for (const Underpass& p : underpasses_) {
      const glm::vec3 lo = glm::min(p.from, p.to) - 20.f, hi = glm::max(p.from, p.to) + 20.f;
      if (mesh.hi.x < lo.x || mesh.lo.x > hi.x || mesh.hi.z < lo.z || mesh.lo.z > hi.z) continue;
      const glm::vec3 at(mesh.matrix[3]);
      if (mesh.name.rfind("tile:", 0) == 0) openMouths(l.geometry[k], at, p);
      else if (mesh.name.rfind("roads:", 0) == 0) {
        const bool street = mesh.name.rfind("roads:street", 0) == 0;
        dropWays(l.geometry[k], at, p, street);
        layOver(l.geometry[k], at, p, street);
      }
    }
    if (mesh.lod && !railProfile_.empty() && mesh.hi.z >= railProfile_.front().z && mesh.lo.z <= railProfile_.back().z) {
      for (size_t i=1; i<railProfile_.size(); ++i) {
        if (mesh.hi.x < std::min(railProfile_[i-1].x,railProfile_[i].x)-11 ||
            mesh.lo.x > std::max(railProfile_[i-1].x,railProfile_[i].x)+11) continue;
        for (auto& v : vertices)
          v.y = cutBed(v.x+mesh.matrix[3].x,v.z+mesh.matrix[3].z,v.y);
        break;
      }
    }
    if (mesh.name == "bridges" && !mesh.indices && vertices.size() % 36 == 0) {
      // (a pier stood in a road that passes under: left out, as bridges.ts leaves them now)
      if (!piersInRoads_.empty())
        for (size_t i = 0; i < vertices.size(); i += 36) {
          glm::vec3 lo(vertices[i].x, vertices[i].y, vertices[i].z), hi = lo;
          for (size_t j = i + 1; j < i + 36; ++j) {
            const glm::vec3 p(vertices[j].x, vertices[j].y, vertices[j].z);
            lo = glm::min(lo, p), hi = glm::max(hi, p);
          }
          if (hi.x - lo.x > 1.6f || hi.z - lo.z > 1.6f || hi.y - lo.y < 1.4f) continue;
          const glm::vec3 mid = (lo + hi) * 0.5f + glm::vec3(mesh.matrix[3]);
          const int x = int(std::floor(mid.x * 2)), z = int(std::floor(mid.z * 2));
          bool in = false;
          for (int a = -1; a <= 1; a++)
            for (int b = -1; b <= 1; b++) in |= piersInRoads_.count({x + a, z + b}) > 0;
          if (in) std::fill(vertices.begin() + long(i) + 1, vertices.begin() + long(i) + 36, vertices[i]);
        }
      const auto cuts = nlohmann::json::parse(script_->text("RAIL_CUTTINGS"), nullptr, false);
      if (cuts.is_array()) for (const auto& cut : cuts) {
        const float x = cut.at("x"), z = cut.at("z"), w = cut.at("halfWidth"), h = cut.at("halfLength");
        for (size_t i = 0; i < vertices.size(); i += 36) {
          const auto& a = vertices[i];
          if (std::abs(a.x - x) > w || std::abs(a.z - z) > h) continue;
          glm::vec3 lo(a.x, a.y, a.z), hi = lo;
          for (size_t j = i + 1; j < i + 36; ++j) {
            const auto& v = vertices[j];
            const glm::vec3 p(v.x, v.y, v.z);
            lo = glm::min(lo, p);
            hi = glm::max(hi, p);
          }
          if (hi.x-lo.x < 3 && hi.z-lo.z < 3 && hi.y-lo.y > 1.4f)
            std::fill(vertices.begin()+i+1, vertices.begin()+i+36, a);
        }
      }
      if (!bridged_.empty())
        thinSlabs(vertices, glm::vec3(mesh.matrix[3]), [this](float x, float z) { const float h = pack_->floorAt(x, z); return std::isnan(h) ? h : cutBed(x, z, h); });
    }
    // (what's grass and what's gravel, sand or a yard, by the colours of the ground at its finest: grass grew in them all)
    if (mesh.name.rfind("tile:", 0) == 0 && vertices.size() >= 129 * 129) {
      const glm::vec3 at(mesh.matrix[3]);
      const float x0 = std::floor((mesh.lo.x + mesh.hi.x) / 512) * 256, z0 = std::floor((mesh.lo.z + mesh.hi.z) / 512) * 256;
      std::vector<bool> green(129 * 129, true), fields(129 * 129, false);
      for (const auto& v : vertices) {
        const int i = int(std::lround((v.x + at.x - x0) / 2)), j = int(std::lround((v.z + at.z - z0) / 2));
        if (i < 0 || j < 0 || i >= 129 || j >= 129) continue;
        green[size_t(j) * 129 + i] = v.b < 0.62f * v.g;
        fields[size_t(j) * 129 + i] = isField(v.r, v.g, v.b);
      }
      if (grassy_.size() > 900) grassy_.clear(), fields_.clear();  // (a long way gone)
      grassy_[{int(x0 / 256), int(z0 / 256)}] = std::move(green);
      fields_[{int(x0 / 256), int(z0 / 256)}] = std::move(fields);
    }
    // (what you walk on, kept to stand on as it's drawn: the roads, the paths, the streets' pavements)
    if (mesh.name.rfind("roads:", 0) == 0) {
      const glm::vec3 at(mesh.matrix[3]);
      // (its tile's, or one beside it: a pavement runs a little over the edge)
      bool near = false;
      for (int a = -1; a <= 1; a++)
        for (int b = -1; b <= 1; b++) near |= bridged_.count({int(std::floor(at.x / 256)) + a, int(std::floor(at.z / 256)) + b}) > 0;
      if (near)
        layUnderBridges(l.geometry[k], at, [this](float x, float z) { const float h = pack_->floorAt(x, z); return std::isnan(h) ? h : cutBed(x, z, h); }, mesh.name.rfind("roads:street", 0) == 0);
      std::vector<glm::vec3> points;
      points.reserve(vertices.size());
      for (const auto& v : vertices) points.push_back(glm::vec3(mesh.matrix * glm::vec4(v.x, v.y, v.z, 1)));
      underfoot_.add(l.unit, std::move(points), l.geometry[k].i);
    }
    const bool bushes = mesh.name.rfind("vegetation:bushes", 0) == 0;
    if (plants_.ready() && mesh.name.rfind("vegetation:", 0) == 0) tintPlants(plants_, l.instances[k], l.tints[k], bushes, mesh.matrix[3].x, mesh.matrix[3].z);
    // the ground far off, in small pieces: many to a buffer, drawn together
    const bool afar = mesh.name.rfind("tile:", 0) == 0 && l.geometry[k].v.size() < 4096 && l.instances[k].empty() && !mesh.twoSided && mesh.hi.x - mesh.lo.x <= BIG &&
                      glm::mat3(mesh.matrix) == glm::mat3(1);
    if (!afar || !groundPages().add(u.drawn[k].mesh, l.geometry[k], glm::vec3(mesh.matrix[3]), lookOf(mesh))) u.drawn[k].mesh.upload(l.geometry[k]);
    u.drawn[k].mesh.twoSided = pu.meshes[k].twoSided;
    if (!l.instances[k].empty()) u.drawn[k].instanced.upload(u.drawn[k].mesh, l.instances[k], l.tints[k]);
    if (k < l.far.size() && !l.far[k].empty()) {
      u.drawn[k].farMesh.upload(l.far[k]);
      u.drawn[k].farInstanced.upload(u.drawn[k].farMesh, l.instances[k], l.tints[k]);
    }
    if (plants_.ready() && !l.instances[k].empty() && mesh.name.rfind("vegetation:", 0) == 0)
      u.drawn[k].grove = std::make_unique<Grove>(std::move(l.instances[k]), std::move(l.tints[k]), bushes, mesh.matrix[3].x, mesh.matrix[3].z);
  }
  u.state = Unit::In;
}

void App::stream(float x, float z, float dt) {
  // what this frame may spend on it, after what the last one took without it
  const Loading may = loading(dt, busy_ - float(sectorMs_ + uploadMs_) / 1000, fpsLimit(), view_.flying, missingNear_ > 0);
  const auto tSectors = std::chrono::steady_clock::now();
  // a world in sectors: those round you held, looked at twice a second
  if (sectored_ && (sinceSectors_ += dt) >= 0.5f) {
    sinceSectors_ = 0;
    holdSectors(x, z, false);
    if (videoWaits_) applyVideo();
  }
  if (sectored_) pumpSector();
  // a few milliseconds a frame indexing the sectors read
  if (sectored_) relayerIfReady(std::max(may.ms * 0.4, view_.flying || detailPressure_ > 0.25f ? 2.0 : SECTOR_WORK_MS));
  sectorMs_ = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - tSectors).count();
  // what the loader has read since
  pack_->around(x, z);
  LoadedUnit l;
  const auto t0 = std::chrono::steady_clock::now();
  const double budget = std::max(1.0, may.ms - sectorMs_);
  // Always advance the queue, but do not start another upload after an
  // expensive first unit. Preserve catch-up throughput after teleporting.
  for (int n = 0; n < may.pieces; ++n) {
    if (n && std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count() >= budget) break;
    if (!pack_->take(l)) break;
    upload(l);
    uploads_++;
  }
  uploadMs_ = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
  if (const std::string e = pack_->error(); !e.empty()) throw std::runtime_error("world: " + e);
  // A change to render distance invalidates the candidate list above this fast path.
  // Sector work, the loader, and the view frustum still run each frame.
  if (haveCandidates_ && !uploads_ && streamedX_ == x && streamedZ_ == z && streamedLod_ == flightLod_) return;
  streamedLod_ = flightLod_;
  streamedX_ = x;
  streamedZ_ = z;
  const auto& units = pack_->units();
  for (int k : hiddenStandIns_) units_[size_t(k)].shown = true;
  hiddenStandIns_.clear();
  if (!haveCandidates_ || std::hypot(x - candidatesX_, z - candidatesZ_) >= STREAM_MARGIN) {
    candidatesX_ = x;
    candidatesZ_ = z;
    haveCandidates_ = true;
    candidates_.clear();
    // Include active units across a jump so they can be released or cancelled.
    auto active = activeUnits_.begin();
    for (const Reach& r : distances_) {
      const bool held = active != activeUnits_.end() && *active == r.id;
      if (held) ++active;
      const float dx = r.x - x, dz = r.z - z, limit = reachOf(r) + STREAM_MARGIN + 1;
      if (held || dx * dx + dz * dz <= limit * limit) candidates_.push_back(r);
    }
  }
  activeUnits_.clear();
  int missing = 0, missingNear = 0;  // units in range not read in yet, and those of them round you
  for (const Reach& pu : candidates_) {
    const int ki = pu.id;
    const size_t k = size_t(ki);
    Unit& u = units_[k];
    const float dx = pu.x - x, dz = pu.z - z, d2 = dx * dx + dz * dz;
    float range = reachOf(pu);
    const float release = range * FREE_FACTOR + FREE_MARGIN;
    // Only shorten the range of detail with a coarser terrain replacement.
    // Keep the original eviction radius to avoid churn while banking.
    if (flightLod_ > 0 && units[k].kind == PackUnit::Chunk && units[k].standIn >= 0 && range > NEAR_YOU)
      range = glm::mix(range, std::max(NEAR_YOU, range * 0.62f), flightLod_);
    if (d2 <= range * range) {
      if (u.state == Unit::Out) {
        u.state = Unit::Loading;
        pack_->request(int(k));
      }
      u.shown = u.state == Unit::In;
      if (!u.shown) missing++, missingNear += d2 <= NEAR_YOU * NEAR_YOU;
    } else {
      u.shown = false;
      if (u.state == Unit::In && d2 > release * release) {
        for (Drawn& dr : u.drawn) {
          dr.instanced.free();
          dr.mesh.free();
          dr.farInstanced.free();
          dr.farMesh.free();
          if (dr.grove) dr.grove->free();
        }
        u.drawn.clear();
        underfoot_.remove(int(k));
        pack_->forget(int(k));
        u.state = Unit::Out;
      } else if (u.state == Unit::Loading && d2 > release * release && pack_->cancel(int(k)))
        u.state = Unit::Out;
    }
    if (u.state != Unit::Out || u.shown) activeUnits_.push_back(ki);
  }
  missing_ = missing;
  missingNear_ = missingNear;
  // how long the world took to come in after a jump, to the log
  if (jumped_ == std::chrono::steady_clock::time_point{} && missing > 200) jumped_ = std::chrono::steady_clock::now(), nearIn_ = false;
  if (jumped_ != std::chrono::steady_clock::time_point{}) {
    const double s = std::chrono::duration<double>(std::chrono::steady_clock::now() - jumped_).count();
    if (!nearIn_ && missingNear == 0) nearIn_ = true, std::printf("streamed: all within %.0f m in %.1f s\n", NEAR_YOU, s);
    if (missing == 0) std::printf("streamed: all in range in %.1f s\n", s), jumped_ = {};
  }
  // a tile's coarser ground shows wherever its finer doesn't: a unit read in and in range hides what it stands over,
  // and what that stands over (a chunk read before its tile's 8 m ground hides the 16 m under it too)
  for (int ki : activeUnits_) {
    const PackUnit& pu = units[size_t(ki)];
    if (pu.standIn < 0 || !units_[size_t(ki)].shown) continue;
    for (int s = pu.standIn; s >= 0; s = units[size_t(s)].standIn)
      if (units_[size_t(s)].shown) {
        units_[size_t(s)].shown = false;
        hiddenStandIns_.push_back(s);
      }
  }
}

/**
 * Whether the game stands still for the ground under you, not read yet: over a web server's connection (or a slow disk)
 * it takes seconds after a jump, and you'd be down at the sea's level under it all meanwhile. After a jump it waits for
 * what's round you to be seen too, a while. Flying, there's nothing to stand on: it never waits.
 */
bool App::waitForGround(float dt) {
  if (!stepped_) return stepped_ = true, false;  // (nobody's anywhere yet)
  const bool bare = sectored_ && pack_->groundToCome(view_.x, view_.z);
  if (jumpedFor_ >= 0) {
    if (!bare) jumpedFor_ += dt;
    if (!bare && (missingNear_ == 0 || jumpedFor_ > 5)) jumpedFor_ = -1;
  }
  const bool wait = (bare && (!view_.flying || jumpedFor_ >= 0)) || (jumpedFor_ > 0 && !bare);
  waiting_ = wait ? waiting_ + dt : 0;
  return wait;
}

namespace {
using Clock = std::chrono::steady_clock;
double ms(Clock::time_point a, Clock::time_point b) { return std::chrono::duration<double, std::milli>(b - a).count(); }
}  // namespace

App::Turn App::turnFor(const PadInput& in, float dt, bool steps, bool live, bool scene, bool away) {
  Turn t;
  t.in = in;
  t.dt = dt;
  t.steps = steps;
  t.live = live;
  t.scene = scene;
  t.away = away;
  t.menuOpen = menu_.open;
  t.bigMap = bigOpen_;
  t.sounds = bool(playVoices_);
  if (steps) {
    t.leaving = !travelGoing_.empty();
    hudDt_ = dt;
    if ((t.saves = (saveAge_ += dt) > 2)) saveAge_ = 0;
    if ((t.wantsBoards = (boardsAge_ += dt) > 1)) boardsAge_ = 0;
    if ((t.wantsMarks = (marksAge_ += dt) > 0.25f)) {
      if (bigOpen_ && (t.wantsShops = (shopsAge_ += marksAge_) > 3)) shopsAge_ = 0;  // (some of them may have been blown up)
      marksAge_ = 0;
    }
  }
  t.hudDt = hudDt_;
  t.online = mail_ != nullptr;
  if (mail_) t.heard = mail_->answered(t.reply);
  t.tellsMenu = menu_.open && (live || (mail_ && (t.heard || !toldMenu_)));
  if (t.tellsMenu && mail_) toldMenu_ = true;
  return t;
}

void App::turnOn(Turn& t) {
  const float dt = std::min(t.dt, 0.1f);
  const auto f0 = Clock::now();
  auto f1 = f0, f2 = f0, f3 = f0;
  if (t.steps) {
    t.view = script_->step(t.in, dt);
    // flown past this region's edge: what you carry, left for the next
    if (!t.leaving) t.travel = script_->travelPending();
    f1 = Clock::now();
    t.sky = script_->tickSky(dt);
    if (t.saves) script_->saveGame();
    if (t.wantsBoards) {
      t.boards = script_->boards(t.view.x, t.view.z);
      t.shopSigns = script_->shopSigns(t.view.x, t.view.z);
    }
    if (t.wantsMarks) {
      t.marks = t.bigMap ? script_->mapMarks() : script_->mapMarks(t.view.x, t.view.z);
      t.way = script_->mapWay();
    }
    if (t.wantsShops) t.shopMarks = script_->shopMarks();
    f2 = Clock::now();
    t.town = script_->stepTown(t.view.x, t.view.z, dt, t.sky.minutes, t.view.camX, t.view.camZ, t.sky.lampsOn);
    f3 = Clock::now();
  }
  // what's sounding now (with the game stood still behind the menu, only the menu's own)
  if (t.sounds) t.voices = script_->soundFrame(dt, t.menuOpen && !t.live, t.away);
  t.soundMs = ms(f3, Clock::now());
  if (t.online) {
    if (t.heard) script_->othersSaid(t.reply.status, t.reply.body);
    t.word = script_->toOthers(t.dt);
    t.lines = script_->newLines();
  }
  // (shut, if that's been the end of you; and the title says how the server stands)
  if (t.tellsMenu) t.menu = script_->menuView();
  t.stepMs = ms(f0, f1), t.otherMs = ms(f1, f2) + ms(f3, Clock::now()), t.townMs = ms(f2, f3);
}

void App::turnShown(Turn& t, const View& from) {
  const auto f0 = Clock::now();
  if (t.scene) {
    t.room = script_->roomLight(from.camX, from.camY, from.camZ);
    t.cuts = script_->groundCut(t.cut);
  }
  script_->moversFrame(t.added, t.draws, from.camX, from.camZ, &t.gone, &t.skins, t.turf);
  t.crowd = script_->throngFrame();
  t.people = script_->crowd;
  if (t.scene) t.hud = script_->hud(t.hudDt);
  t.cleanUpAt = script_->cleanUpDueAt();
  t.shownMs = ms(f0, Clock::now());
}

void App::hear(Turn& t) {
  const float dt = t.dt;
  if (t.tellsMenu && menu_.open) menu_ = std::move(t.menu);
  if (t.steps) {
    const std::string was = view_.place;
    const bool began = view_.x != 0 || view_.z != 0;
    const glm::vec2 stood(view_.x, view_.z);
    view_ = std::move(t.view);
    if (began && std::hypot(view_.x - stood.x, view_.z - stood.y) > 150) jumpedFor_ = 0;  // (somewhere else altogether, in one step)
    // flown past this region's edge: what you carry left for the next (travel.json), where you're going said for a
    // moment, then the host starts it (travelTo)
    if (travelGoing_.empty()) {
      if (!t.travel.empty()) {
        const nlohmann::json j = nlohmann::json::parse(t.travel, nullptr, false);
        if (j.is_object() && j.contains("to")) {
          std::ofstream(filePath(saveDir_ + "travel.json"), std::ios::binary) << t.travel;
          travelGoing_ = j["to"].get<std::string>();
          travelClock_ = 0;
        }
      }
    } else {
      // leaving: the fade to black, the flight between over the clouds, then the host starts the other region
      crossing_ = script_->crossingFrame(travelClock_ += dt, float(screenW_));
      // (as soon as you're up over the clouds: the flight goes on over the other region's loading, main.cpp)
      if ((crossing_.go || crossing_.scene >= 1) && travelTo_.empty()) travelTo_ = travelGoing_;
    }
    // arriving: in from black over a second and a half
    fade_ = std::max(0.0f, fade_ - dt / 1.5f);
    if (view_.place != was) std::printf("%s\n", view_.place.c_str());
    sky_ = t.sky;
    if (sky_.lightning) lightning_ = 0.12f;
    lightning_ = std::max(0.0f, lightning_ - dt);
    // the command console: from the menu, a line on the Switch's keyboard, run by the web game's commands
    if (script_->wantsConsole() && askText_) {
      const std::string line = askText_("Chat or /help for commands");
      if (!line.empty()) submitLine(line);
    }
    if (!pendingCommands_.empty() && worldReady()) {
      for (const auto& c : pendingCommands_) runConsole(c);
      pendingCommands_.clear();
    }
    for (auto& l : chatLog_) l.age += dt;
    caretBlink_ += dt;
    if (t.wantsBoards) boards_ = std::move(t.boards), shopSigns_ = std::move(t.shopSigns);
    if (t.wantsMarks) marks_ = std::move(t.marks), way_ = std::move(t.way);
    if (t.wantsShops) shopMarks_ = std::move(t.shopMarks);
    const auto tu = Clock::now();
    for (size_t k = 0; k < t.town.size() && k < town_.size(); k++) town_[k].place(townShapes_[k], t.town[k].matrices, t.town[k].colours);
    const double sending = ms(tu, Clock::now());
    townMs_ += t.townMs + sending;
    townUploadMs_ += sending;
    if (++townFrames_ == 1800) {
      std::printf("town: %.2f ms a frame (of it, uploading the instances %.2f ms)\n", townMs_ / townFrames_, townUploadMs_ / townFrames_);
      townMs_ = 0;
      townUploadMs_ = 0;
      townFrames_ = 0;
    }
  }
  if (t.sounds) {
    playVoices_(t.voices.data(), t.voices.size() / kVoiceNumbers);
    soundMs_ += t.soundMs;
    if (++soundFrames_ == 1800) {
      std::printf("sound: %.2f ms a frame\n", soundMs_ / soundFrames_);
      soundMs_ = 0;
      soundFrames_ = 0;
    }
  }
  if (t.online) {
    if (!t.word.empty()) mail_->send(std::move(t.word));
    for (const auto& [text, colour] : t.lines) say(text, rgb(colour));
  }
}

void App::takeMovers(Turn& t) {
  const auto t0 = Clock::now();
  renderer_->setTurf(t.turf);
  moversAdded_ = int(t.added.size());
  // shapes no longer in the scene: freed on the GPU
  for (int id : t.gone) {
    lightened_.erase(id);
    if (auto it = movers_.find(id); it != movers_.end()) {
      it->second.free();
      movers_.erase(it);
    }
    if (auto it = moverShapes_.find(id); it != moverShapes_.end()) {
      if (auto b = bodies_.find(id); b != bodies_.end()) {
        if (it->second.pose >= 0) poses_.give(it->second.pose, b->second);
        bodies_.erase(b);
      }
      it->second.free();
      moverShapes_.erase(it);
    }
  }
  for (auto& a : t.added) {
    Geometry shape = fromArrays(a.shape.arrays, a.shape.hex, a.shape.glow);
    dress(shape, a.name, a.shape.hex);  // (a branch's track, a joined region's platforms)
#ifdef ARDUDWY_CONSOLE
    // you, and whoever else is made as finely: as fine as the people about (a second time, it's a part that changes its form
    // as they move, a skirt: that's sent as it comes)
    if (const Fineness fine = shape.i.size() > 9000 && !lightened_.erase(a.id) && !moverShapes_[a.id].ready() ? finenessOf(a.name) : Fineness()) {
      if (!goodBones(a.bone, a.share, shape.v.size())) a.bone.clear(), a.share.clear();
      const auto t = Clock::now();
      const size_t was = shape.i.size() / 3;
      lighten(shape, a.bone, a.share, fine);
      lightened_.insert(a.id);
      std::printf("lighter: %s, %zu triangles to %zu, %.0f ms\n", a.name.c_str(), was, shape.i.size() / 3, std::chrono::duration<double, std::milli>(Clock::now() - t).count());
    }
#endif
    // (one that's changed its form, a skirt in a stride: into the buffers it has, which its copies draw from)
    if (moverShapes_[a.id].refill(shape)) continue;
    moverShapes_[a.id].upload(shape);
    moverShapes_[a.id].twoSided = a.shape.twoSided;
    moverShapes_[a.id].worldLook = looks_ && !a.look.empty() ? looks_->index(a.look) : -1;
    moverShapes_[a.id].surface = {a.shape.roughness, a.shape.metalness, a.shape.detailKind};
    if (goodBones(a.bone, a.share, shape.v.size())) {
      moverShapes_[a.id].bend(a.bone, a.share);
      bodies_.try_emplace(a.id, 0);
    }
  }
  const auto formed = Clock::now();
  // the bodies that have moved, bent to how they stand now
  for (const auto& s : t.skins)
    if (auto it = bodies_.find(s.id); it != bodies_.end()) {
      Mesh& body = moverShapes_[s.id];
      if (body.pose < 0) body.pose = poses_.take(it->second = int(s.matrices.size() / 16));
      if (int(s.matrices.size() / 16) == it->second) poses_.set(body.pose, s.matrices);
    }
  throng_.poses = &poses_;
  throng_.take(t.crowd);
  moversFormMs_ = ms(t0, formed);
  moversBendMs_ = ms(formed, Clock::now());
  moversBent_ = int(t.skins.size());
}

void App::frame(const PadInput& input, float dt, int width, int height) {
  const auto f0 = Clock::now();
  // what the rules worked out while the last frame was drawn
  if (due_) {
    due_ = false;
    rules_.finish();
    std::swap(told_, coming_);
    hear(told_);
    takeMovers(told_);
  }
  const PadInput idle{};
  const PadInput& pad = bigOpen_ && !menu_.open && mapSearch(input, width, height) ? idle : input;
  // a keyboard's keys, pressed and held, as the menu's and the large map's moves (the rules see them as
  // they are, for what you're doing): the arrows and W A S D
  bool kUp = false, kDown = false, kLeft = false, kRight = false;
  for (const auto& k : pad.keysPressed) {
    kUp |= k == "lookUp" || k == "forward";
    kDown |= k == "lookDown" || k == "back";
    kLeft |= k == "lookLeft" || k == "left";
    kRight |= k == "lookRight" || k == "right";
  }
  float heldX = 0, heldY = 0;
  const bool picking = bigOpen_ && mapKey_.at >= 0;  // (the arrows are the key's)
  for (const auto& k : pad.keysHeld) {
    if (picking && k.rfind("look", 0) == 0) continue;
    if (k == "left" || k == "lookLeft") heldX -= 1;
    if (k == "right" || k == "lookRight") heldX += 1;
    if (k == "forward" || k == "lookUp") heldY -= 1;
    if (k == "back" || k == "lookDown") heldY += 1;
  }
  heldX = std::clamp(heldX, -1.0f, 1.0f);
  heldY = std::clamp(heldY, -1.0f, 1.0f);
  // Esc on a keyboard, as the web game's: back a page in the menu (+ on a controller shuts it), and puts away
  // a conversation, the bar, the garage's offer or the timetable rather than opening the menu over them
  const bool esc = std::find(pad.keysPressed.begin(), pad.keysPressed.end(), "escape") != pad.keysPressed.end();
  // Trigger pressure drives continuous UI motion. Require release before returning to gameplay.
  const bool uiOpen = menu_.open || bigOpen_;
  uiRT_ = (uiOpen || uiRT_) && input.throttle > 0.12f;
  uiLT_ = (uiOpen || uiLT_) && input.brake > 0.12f;
  const auto pressure = [](float v) { return std::clamp((v - 0.12f) / 0.88f, 0.f, 1.f); };
  const float travel = (pressure(pad.throttle) - pressure(pad.brake)) * std::clamp(dt, 0.f, 0.1f);
  const bool escBack = esc && menu_.open && !menu_.h1;
  const bool escDialog = esc && !menu_.open && (view_.talkPick >= 0 || !view_.panel.empty());
  // the menu with a mouse: the button under the pointer is highlighted when it moves over it, a click presses
  // it (on a slider, sets it where it's clicked), and the wheel moves up and down the page
  if (menu_.open) {
    const MenuHit* hit = nullptr;
    for (const auto& h : menuHits_)
      if (pad.pointerX >= h.x && pad.pointerX <= h.x + h.w && pad.pointerY >= h.y && pad.pointerY <= h.y + h.h) hit = &h;
    const float wheel = pad.menuWheel + pad.wheel;
    if (menu_.portrait > 0)
      menu_.portraitZoom = script_->turnPreview(travel, pad.lookX, pad.lookY, std::clamp(dt, 0.f, 0.1f));
    else if (menuLimit_ > 0) menuScroll_ += travel * 560.f;
    const bool moved = !wheel && (pad.pointerX != pointerX_ || pad.pointerY != pointerY_);
    if (wheel && menuLimit_ > 0) menuScroll_ -= wheel * 50.f;
    else if (wheel) {
      // (all of the page showing already: there's nothing to scroll, so it moves the highlight, a row a click)
      if (wheel * menuClicks_ < 0) menuClicks_ = 0;
      menuClicks_ += wheel;
      const int rows = std::clamp(int(menuClicks_), -1, 1);
      menuClicks_ = rows ? 0 : menuClicks_;
      const int to = rows > 0 ? focusAbove_ : rows < 0 ? focusBelow_ : -1;
      if (to >= 0) {
        script_->menuCommand("focus:" + std::to_string(to));
        menu_ = script_->menuView();
      }
    }
    if (hit && (moved || pad.click)) script_->menuCommand("focus:" + std::to_string(hit->focus));
    if (hit && pad.click) {
      if (hit->slider && hit->trackW > 0)
        script_->menuCommand("slide:" + std::to_string(std::clamp((pad.pointerX - hit->trackX) / hit->trackW, 0.0f, 1.0f)));
      else script_->menuCommand("choose");
    }
    if (hit && (moved || pad.click)) menu_ = script_->menuView();
    if (pad.click) applyVideo();
  }
  pointerX_ = pad.pointerX;
  pointerY_ = pad.pointerY;
  keyboard_ = pad.keyboard;
  // the menu: + opens and shuts it; while it's open the game stands still (but for on a server)
  const bool mUp = pad.up || kUp, mDown = pad.down || kDown, mLeft = pad.left || kLeft, mRight = pad.right || kRight;
  const char* cmd = escBack ? "back" : pad.plus && !escDialog ? "toggle" : !menu_.open ? nullptr : pad.b ? "back" : pad.a ? "choose" : mUp ? "up" : mDown ? "down" : mLeft ? "left" : mRight ? "right" : nullptr;
  if (cmd) {
    const int target = !std::strcmp(cmd, "up") ? focusAbove_ : !std::strcmp(cmd, "down") ? focusBelow_ : -1;
    if (target < 0 && (!std::strcmp(cmd, "up") || !std::strcmp(cmd, "down")) &&
        std::none_of(menu_.items.begin(), menu_.items.end(), [](const auto& i) { return !i.done && !i.plain() && !i.disabled; }))
      menuScroll_ += mUp ? -50.f : 50.f;
    else if (target >= 0) script_->menuCommand("focus:" + std::to_string(target));
    else script_->menuCommand(cmd);
    revealFocus_ = true;
    menu_ = script_->menuView();
    applyVideo();  // (the renderer, if it's just been changed)
  }
  if (!menu_.open) scrollPage_.clear();
  // the large map (D-pad up, as the web pad's): the left stick moves it, the D-pad's left and right zoom,
  // A brings it back to you, X takes you to its middle, B or D-pad up closes it; the game goes on
  PadInput in = pad;
  if (uiRT_) in.throttle = 0;
  if (uiLT_) in.brake = 0;
  if (escDialog) {
    in.plus = false;
    in.b = true;  // (B puts each of them away)
  }
  if (pad.cornerMap) cornerShown_ = !cornerShown_;
  // the mouse wheel off the large map: the rules' scroll (the weapon in the wheel's slot)
  if (pad.wheel && !bigOpen_ && !menu_.open) in.keysPressed.push_back(pad.wheel > 0 ? "wheelUp" : "wheelDown");
  if (!menu_.open) {
    if (!bigOpen_ && (pad.up || pad.mapKey) && view_.talkPick < 0) {
      bigOpen_ = true;
      mapKey_ = script_->mapKey();
      if (pad.mapKey && mapKey_.at < 0) script_->mapKeyDo("toggle");
      keyChanged();
      bigPanned_ = false;
      in.up = false;
      in.throttle = in.brake = 0;
    } else if (bigOpen_) {
      const bool overKey = mapKey_.open && pad.pointerX >= keyX_ && pad.pointerX <= keyX_ + keyW_ && pad.pointerY >= keyY_ && pad.pointerY <= keyY_ + keyRow_ * float(mapKey_.rows.size() + 1);
      const bool taken = mapKeyInput(pad);  // (the key's: the D-pad, A, B and RB while a kind's picked out in it)
      if (!taken && (pad.b || pad.up)) bigOpen_ = false;
      const float bigMax = std::max(12000.0f, map_->extent(bigMapHeight_ / std::max(1.0f, bigMapWidth_)));  // (out to the whole world, as the web map: the six counties' 100 km and more)
      if (!taken && pad.left) bigRange_ = std::min(bigMax, bigRange_ * 1.25f);
      if (!taken && pad.right) bigRange_ = std::max(200.0f, bigRange_ * 0.8f);
      const float zoom = pad.zoom + pad.wheel + travel * 8.f;
      if (zoom) bigRange_ = std::clamp(bigRange_ * std::pow(0.8f, zoom), 200.0f, bigMax);
      if (!taken && pad.a) bigPanned_ = false;
      // the mouse: drag the map round (the ground follows the pointer)
      if (pad.drag && !overKey && pad.pointerX >= 0 && dragFromX_ >= 0) {
        const float perPixel = bigRange_ / std::max(1.0f, bigMapWidth_);
        const glm::vec2 from = bigCentre();
        bigPanned_ = true;
        bigX_ = from.x - (pad.pointerX - dragFromX_) * perPixel;
        bigZ_ = from.y - (pad.pointerY - dragFromY_) * perPixel;
      }
      dragFromX_ = pad.drag ? pad.pointerX : -1;
      dragFromY_ = pad.drag ? pad.pointerY : -1;
      const float dz = 0.15f;
      const float panX = std::clamp(pad.moveX + heldX, -1.0f, 1.0f), panY = std::clamp(pad.moveY + heldY, -1.0f, 1.0f);  // (the stick, or W A S D / the arrows)
      if (std::fabs(panX) > dz || std::fabs(panY) > dz) {
        const glm::vec2 from = bigCentre();
        bigPanned_ = true;
        bigX_ = from.x + panX * dt * bigRange_ * 0.6f;
        bigZ_ = from.y + panY * dt * bigRange_ * 0.6f;
      }
      // a right-click on the map: a waypoint there, or cleared if it's on it; Y (E) the same at the map's middle
      // (src/ui/waypoint.ts, as the web game's)
      const float perPx = bigRange_ / std::max(1.0f, bigMapWidth_);
      const float mcx = bigCentre().x, mcz = bigCentre().y;
      if (pad.rightClick && !overKey && pad.pointerX >= bigMapX0_ && pad.pointerX <= bigMapX0_ + bigMapWidth_ && pad.pointerY >= bigMapY0_ && pad.pointerY <= bigMapY0_ + bigMapHeight_)
        script_->waypointAt(mcx + (pad.pointerX - (bigMapX0_ + bigMapWidth_ / 2)) * perPx, mcz + (pad.pointerY - (bigMapY0_ + bigMapHeight_ / 2)) * perPx, bigRange_ / 40);
      else if (pad.use)  // (Y; E presses it)
        script_->waypointAt(mcx, mcz, bigRange_ / 40);
      // a double-click on the map: you, at the spot under the pointer (the web game's)
      if (pad.doubleClick && !overKey && pad.pointerX >= bigMapX0_ && pad.pointerX <= bigMapX0_ + bigMapWidth_ && pad.pointerY >= bigMapY0_ && pad.pointerY <= bigMapY0_ + bigMapHeight_) {
        const float perPixel = bigRange_ / std::max(1.0f, bigMapWidth_);
        script_->teleport(mcx + (pad.pointerX - (bigMapX0_ + bigMapWidth_ / 2)) * perPixel, mcz + (pad.pointerY - (bigMapY0_ + bigMapHeight_ / 2)) * perPixel);
        bigOpen_ = false;
      } else if (pad.x) {
        script_->teleport(mcx, mcz);
        bigOpen_ = false;
      }
      in = PadInput{};  // the map has the controller
      in.lookX = pad.lookX;
      in.lookY = pad.lookY;
    }
  }
  // on a server it goes on behind the menu, with nothing pressed: you're still there to be hurt, to fall and to roll on
  const bool live = menu_.open && script_->carriesOn();
  if (live) {
    in = PadInput{};
    in.keyboard = pad.keyboard;
  }
  for (const auto& c : castlesToLight_) script_->castleAt(c.x, c.y, c.z, c.w);
  castlesToLight_.clear();
  const bool steps = (!menu_.open || live) && !waitForGround(dt);
  const bool shows = !(menu_.open && (menu_.atTitle || menu_.portrait > 0));  // (the world itself, not the title or the fitting room)
  // On a core of its own the rules work out the next frame while this one's drawn, from what they said last (which is there
  // once they've done one like it here).
  const bool apart = apart_ && steps && shows && told_.scene;
  Turn turn = turnFor(in, dt, steps, live, shows, pad.away);
  if (!apart) {
    told_ = std::move(turn);
    turnOn(told_);
    hear(told_);
  }
  // the title: the game stood still, and the camera flying round where it'll start, on a fine evening (view_ and the
  // sky are the game's own again with its first step)
  const bool title = menu_.open && menu_.atTitle;
  if (title) {
    if (titleAge_ < 0) titleSky_ = script_->titleSky();
    titleAge_ = titleAge_ < 0 ? 0 : titleAge_ + std::min(dt, 0.1f);
    const std::string place = view_.place;
    float eyeAt[3], lookAt[3];
    script_->titleView(titleAge_, eyeAt, lookAt);
    view_ = View{};
    view_.place = place;
    view_.x = view_.camX = eyeAt[0];
    view_.y = view_.camY = eyeAt[1];
    view_.z = view_.camZ = eyeAt[2];
    view_.lookX = lookAt[0];
    view_.lookY = lookAt[1];
    view_.lookZ = lookAt[2];
    sky_ = titleSky_;
  } else titleAge_ = -1;
  // Altitude above local terrain, not sea level. Ease changes over ridges.
  const float clearance = view_.camY - floorAt(view_.camX, view_.camZ);
  // Ignore menu edits and isolated stalls. Recover more slowly than we
  // back off, keeping near detail and the normal cache eviction radius.
  if (!menu_.open && dt > 0 && dt < 0.1f) {
    detailPressure_ = fpsLimit() ? thinned(detailPressure_, dt, busy_, 1.f / float(fpsLimit())) : thinned(detailPressure_, dt, 0, frameBudget_);
  }
  if (farReach_.everything) detailPressure_ = 0;  // (everything in view, whatever the frame rate)
  const float altitude = view_.flying && !farReach_.everything ? glm::smoothstep(25.f, 180.f, clearance) : 0.f;
  const float wanted = std::max(altitude, 0.65f * glm::smoothstep(0.12f, 1.f, detailPressure_));
  flightLod_ = glm::mix(flightLod_, wanted, 1.f - std::exp(-3.f * dt));
  if (std::abs(flightLod_ - wanted) < 0.001f) flightLod_ = wanted;
  const auto fs = Clock::now();
  stream(view_.x, view_.z, dt);
  const double streamMs = ms(fs, Clock::now());
  // (all that the rules look at is changed above here, and only looked at below: the ground, the roads, the fields)
  if (apart) {
    coming_ = std::move(turn);
    due_ = true;
    rules_.begin([this] {
      turnOn(coming_);
      turnShown(coming_, coming_.view);
    });
  } else {
    turnShown(told_, view_);
    takeMovers(told_);
  }
  const auto f3 = Clock::now();

  Frame f;
  glm::vec3 eye(view_.camX, view_.camY, view_.camZ);
  // an earthquake: the camera shakes, as the web game's
  float roll = view_.roll;
  auto jitter = [] { return float(std::rand()) / float(RAND_MAX) - 0.5f; };
  const glm::vec3 groundShake = menu_.open && !live ? glm::vec3(0) : glm::vec3(jitter(), jitter() * 0.7f, jitter()) * sky_.groundQuake;
  if (sky_.quake > 0 && (!menu_.open || live)) {  // (nothing shakes with the game stood still)
    eye.x += jitter() * sky_.quake;
    eye.y += jitter() * sky_.quake;
    roll += jitter() * sky_.quake * 0.05f;
  }
  // what you've taken: the view sways (a roll, a breathing field of view), as the web game's camera
  const glm::mat4 proj = glm::perspective(glm::radians(60.0f * view_.fovScale), float(width) / float(std::max(height, 1)), view_.nearPlane, 30000.0f);
  const glm::vec3 look(view_.lookX, view_.lookY, view_.lookZ);
  // (the rules' own up when they give one: the aircraft's chase camera, never along the view in a loop)
  const glm::vec3 given(view_.upX, view_.upY, view_.upZ);
  const glm::vec4 sky = glm::length(given) > 0.5f ? glm::vec4(glm::normalize(given), 0) : glm::vec4(0, 1, 0, 0);
  const glm::vec3 up = glm::vec3(glm::rotate(glm::mat4(1), roll, glm::normalize(look - eye)) * sky);
  f.viewProj = proj * glm::lookAt(eye, look, up);
  f.viewProjRel = proj * glm::lookAt(glm::vec3(0), look - eye, up);  // (the meshes are drawn camera-relative)
  viewProj_ = f.viewProj;
  f.eye = eye;
  // the light, from the web game's sky: the sun where the clock puts it, the weather's haze
  f.sunDir = glm::normalize(glm::vec3(sky_.sunX, std::max(sky_.sunY, 0.05f), sky_.sunZ));
  // lightning lights everything, a moment (the web game's exposure, 3.5 times)
  const float bolt = lightning_ > 0 && !menu_.open ? 3.5f : 1.0f;  // (a flash caught as the menu opened stays out)
  f.solar = glm::vec3(sky_.sunX, sky_.sunY, sky_.sunZ);
  f.cover = sky_.cover;
  f.mist = glm::smoothstep(0.00014f, 0.0012f, sky_.fog) * std::exp(-std::max(eye.y - seaLevel_, 0.0f) / 150.f);
  f.flash = bolt;
  f.sun = sky_.sunStrength * bolt;
  f.ambient = std::min(1.0f, sky_.ambient * bolt);
  f.night = sky_.night;
  f.treeFalls = view_.treeFalls;
  f.paneHits = view_.paneHits;
  f.fallen = view_.fallen;
  f.waste = view_.waste;
  f.lamps = sky_.lampsOn;
  float nearest = 600;  // (from further off than this there's no seeing in)
  for (const auto& u : underLights_) {
    const float d = glm::distance(glm::vec2(eye.x, eye.z), glm::vec2(u[0] + u[4] * u[6] / 2, u[1] + u[5] * u[6] / 2)) - u[6] / 2;
    if (d < nearest) nearest = d, f.under = u;
  }
  if (f.lamps && view_.headlights) {
    f.beam = glm::vec4(view_.x, view_.y, view_.z, 55.f);
    f.forward = glm::vec3(-std::sin(view_.beamYaw), std::sin(view_.beamPitch), -std::cos(view_.beamYaw));
  }
  const glm::vec3 day = glm::mix(rgb(0xa9c4dc), rgb(0x9aa3ab), std::min(1.0f, sky_.rain + sky_.fog * 1500));
  f.sky = glm::mix(day, rgb(0x0b1424), sky_.night);
  f.fogBeta = sky_.fogBeta;
  f.fogHeight = std::max(sky_.fogHeight, 1.0f);
  f.seaLevel = seaLevel_;
  f.time = float(std::chrono::duration<double>(std::chrono::steady_clock::now() - started_).count());
  // the ground round the camera, for the water's depth (waterLook.ts groundWindow and windowStale, the same
  // numbers): filled again once the camera's a quarter of it from its middle
  {
    const int n = waterWindow_.first;
    const float step = waterWindow_.second;
    if (n > 0 && step > 0 && (!groundFilled_ || std::max(std::abs(eye.x - groundAt_.x), std::abs(eye.z - groundAt_.y)) > n * step / 4)) {
      const float x0 = std::floor(eye.x / step) * step - n / 2 * step, z0 = std::floor(eye.z / step) * step - n / 2 * step;
      std::vector<float> h(size_t(n) * size_t(n));
      for (int j = 0; j < n; j++)
        for (int i = 0; i < n; i++) {
          const float g = pack_->floorAt(x0 + (i + 0.5f) * step, z0 + (j + 0.5f) * step);
          h[size_t(j) * size_t(n) + size_t(i)] = std::isnan(g) ? -10000.0f : g;  // (off the map: the open sea, deep)
        }
      renderer_->setGround(h, n, x0, z0, step);
      groundAt_ = glm::vec2(eye.x, eye.z);
      groundFilled_ = true;
    }
  }
  // and closer in, once a bomb's been, for the rubble to lie on (wasteLook.ts drawWaste, the web game's)
  if (!f.waste.empty()) {
    const int n = wasteWindow_.first;
    const float step = wasteWindow_.second;
    if (n > 0 && step > 0 && (!wasteFilled_ || std::max(std::abs(eye.x - wasteAt_.x), std::abs(eye.z - wasteAt_.y)) > n * step / 4)) {
      const float x0 = std::floor(eye.x / step) * step - n / 2 * step, z0 = std::floor(eye.z / step) * step - n / 2 * step;
      std::vector<float> h(size_t(n) * size_t(n));
      for (int j = 0; j < n; j++)
        for (int i = 0; i < n; i++) {
          const float g = pack_->floorAt(x0 + (i + 0.5f) * step, z0 + (j + 0.5f) * step);
          h[size_t(j) * size_t(n) + size_t(i)] = std::isnan(g) ? -10000.0f : g;
        }
      renderer_->setGround(h, n, x0, z0, step, true);
      wasteAt_ = glm::vec2(eye.x, eye.z);
      wasteFilled_ = true;
    }
  }
  // Scale only the 3D scene. Text, markers and the map always use the
  // drawable resolution, including when moving between displays.
  const float scale = title ? std::min(1.f, 720.f / float(std::max(height, 1))) : view_.sceneScale > 0 ? view_.sceneScale : 1.f;  // (the title's is out of focus)
  const int rw = std::max(1, int(std::round(width * scale))), rh = std::max(1, int(std::round(height * scale)));
  const bool preview = menu_.open && menu_.portrait > 0;
  if (preview) {
    // A fixed, well-lit fitting room. Never move the player or stream a
    // different part of the world just to look at their clothes.
    const float aspect = float(width) / std::max(1, height);
    const float z = menu_.portraitZoom;
    const float y = z <= 1 ? 0.92f + 0.25f*z : 1.17f + 0.48f*std::min(1.f,z-1);
    const float distance = z <= 1 ? 3.96f - 1.43f*z : 2.53f - 1.48f*(z-1);
    f.eye = glm::vec3(0, y, -distance / std::min(1.f, aspect));
    auto lens = glm::perspective(glm::radians(30.f), aspect, 0.02f, 12.f);
    lens[2][0] = 0.46f;
    f.viewProjRel = lens * glm::lookAt(glm::vec3(0), glm::vec3(0,0,1), glm::vec3(0,1,0));
    f.sky = glm::vec3(0.052f,0.073f,0.096f);
    f.sunDir = glm::normalize(glm::vec3(2,3,-4));
    f.sun = 2.1f;
    f.ambient = 1.5f;
    f.night = f.fogBeta = 0;
    f.lamps = false;
  }
  std::vector<float> room = preview || title ? std::vector<float>() : told_.room;
  const bool inRoom = !room.empty();
  const bool inClouds = !preview && !inRoom && renderer_->marchClouds(f, rw, rh);
  const bool filtered = !preview && (title || view_.filtered() || scale < 1 || inRoom || inClouds);
  renderer_->setRoom(std::move(room));
  drawnAt_ = {rw, rh};
  gpu_.now(Draws::Rest, 0);
  if (filtered) post_.begin(rw, rh);
  renderer_->begin(f, preview ? width : rw, preview ? height : rh);
  {
    // indoors: the ground not drawn in the room (a hill behind a house on a steep plot came up through it)
    renderer_->setCut(!preview && !title && told_.cuts, told_.cut);
  }

  if (!preview) {
  // up in a surge; shaded as water (the lakes are too, by their baked look)
  renderer_->draw(sea_, glm::translate(glm::mat4(1), glm::vec3(eye.x, sky_.floodRise, eye.z)), false, 0, looks_ ? looks_->index("water") : -1);
  const auto& units = pack_->units();
  // what's there from the start and what's near (the stream's), in the pack's order: never every unit of the map
  drawOrder_.clear();
  {
    // (in steps, so it isn't for ever sorting them again)
    const float want = std::clamp(renderDistance_, 0.5f, 1.5f) * (1 - 0.55f * detailPressure_) * (1 - 0.5f * flightLod_);
    if (std::abs(want - leafScale_) > 0.2f) leafScale_ = want;
  }
  int sorts = missingNear_ > 0 ? 12 : 3;
  renderer_->setShake(groundShake);
  std::merge(fixedUnits_.begin(), fixedUnits_.end(), activeUnits_.begin(), activeUnits_.end(), std::back_inserter(drawOrder_));
  for (int ki : drawOrder_) {
    const size_t k = size_t(ki);
    const Unit& u = units_[k];
    if (!u.shown || u.state != Unit::In) continue;
    const PackUnit& pu = units[k];
    for (size_t m = 0; m < u.drawn.size(); m++) {
      const PackMesh& pm = pu.meshes[m];
      const Drawn& dr = u.drawn[m];
      if (pm.hidden || !dr.mesh.ready()) continue;
      // the web game's rules for when it's drawn: a terrain level by distance, window trims when near
      if (pm.lod) {
        const float d = glm::distance(eye, pm.lodCentre);
        if (d < pm.lodFrom || d >= pm.lodTo) continue;
      }
      if (pm.near && std::hypot(pm.nearX - view_.x, pm.nearZ - view_.z) >= pm.nearRange * renderDistance_ * (1.f - 0.32f * flightLod_)) continue;
      const bool big = pm.hi.x - pm.lo.x > BIG;
      // lost in the fog (at its nearest and highest point): not drawn; so in fog whole valleys go, while the
      // hills standing out of it stay
      if (!renderer_->visible(pm.lo, pm.hi, 30000)) continue;
      {
        const float dx = std::max({pm.lo.x - eye.x, 0.0f, eye.x - pm.hi.x}), dz = std::max({pm.lo.z - eye.z, 0.0f, eye.z - pm.hi.z});
        const float dy = std::max({pm.lo.y - eye.y, 0.0f, eye.y - pm.hi.y});
        if (fogAmount(f, std::sqrt(dx * dx + dy * dy + dz * dz), eye.y, pm.hi.y) > 0.997f) continue;
#ifdef ARDUDWY_CONSOLE
        // (a whole railway's narrower than one point of the screen by then: 98,000 triangles of rails nobody can see)
        if (dx * dx + dz * dz > 3000.f * 3000.f && (pm.name.rfind("railway", 0) == 0 || pm.name.rfind("platforms", 0) == 0)) continue;
#endif
      }
      renderer_->cutGround(pm.name.rfind("tile", 0) == 0);
      gpu_.now(drawsOf(pm.name), renderer_->triangles);
      renderer_->setFallen(!f.fallen.empty() && pm.name.rfind("buildings", 0) == 0);
      const int waste = f.waste.empty() ? 0 : wasteKind(pm.name);
      renderer_->setWaste(waste);
      renderer_->seeInside(waste == 1 && halfDown(f.waste, pm.lo, pm.hi));
      if (pm.name.rfind("structure", 0) == 0) {
        // a castle: floodlit after dark (main.ts world.floodlit), its lamps placed the first time it's seen
        const float cx = (pm.lo.x + pm.hi.x) / 2, cz = (pm.lo.z + pm.hi.z) / 2;
        if (pm.name[9] == ':' && castlesSeen_.insert({int(pm.lo.x), int(pm.lo.z)}).second) castlesToLight_.emplace_back(pm.lo.x, pm.lo.z, pm.hi.x, pm.hi.z);
        renderer_->setFlood(cx, cz, floorAt(cx, cz), sky_.lampsOn ? std::min(1.f, 0.4f + sky_.night) : 0.f);
      } else renderer_->setFlood(0, 0, 0, 0);
      if (dr.instanced.count) {
        // trees past 300 m (their chunk's nearest edge): the cheap shape
        const float dx = std::max({pm.lo.x - eye.x, 0.0f, eye.x - pm.hi.x}), dz = std::max({pm.lo.z - eye.z, 0.0f, eye.z - pm.hi.z});
        bool trees = false;
        if (!f.treeFalls.empty() && pm.name.rfind("vegetation:trees", 0) == 0) {
          for (size_t i = 0; i + 3 < f.treeFalls.size() && f.treeFalls[i+3] > 0; i += 4) {
            const float x = f.treeFalls[i], z = f.treeFalls[i+1];
            if (x >= pm.lo.x - 1 && x <= pm.hi.x + 1 && z >= pm.lo.z - 1 && z <= pm.hi.z + 1) { trees = true; break; }
          }
        }
        if (dr.grove && eryriOn_) {
          // (a tile or two sorted a frame: all of them at once is a hitch)
          if (sorts > 0 && dr.grove->sort(plants_, eye.x - pm.matrix[3].x, eye.z - pm.matrix[3].z, leafScale_)) sorts--;
          for (int kind = 0; kind < Plants::KINDS; kind++)
            for (int s = 0; s < Plants::STRENGTHS; s++)
              if (dr.grove->batch(kind, s).count) renderer_->draw(dr.grove->batch(kind, s), pm.matrix, 1, false, -1, trees);
        } else if (dr.farInstanced.count && std::hypot(dx, dz) > (300 - 170 * flightLod_) * renderDistance_) renderer_->draw(dr.farInstanced, pm.matrix, 1, false, lookOf(pm), trees);
        else renderer_->draw(dr.instanced, pm.matrix, 1, false, lookOf(pm), trees);
      }
      else {
        // far ground coarser, as BOTW's: the grid drawn no finer than about a 75th of how far off its
        // nearest edge is (every 2nd, 4th or 8th point); the backdrop (100 m apart, no skirt, so one level
        // throughout, and only seen past the tiles) every 2nd (any coarser and it bulges up through the valleys)
        int lod = 0;
        if (!dr.mesh.lods.empty()) {
          if (big || dr.mesh.gridStep >= 50) {
            // (where the sea between two worlds has cut a coast in it, that's a great deal finer: from 5 km off, every point)
            const bool coast = dr.mesh.lods[0].second * 7 > dr.mesh.lods.back().first * 2;
            lod = coast && std::hypot(std::max({pm.lo.x - eye.x, 0.0f, eye.x - pm.hi.x}), std::max({pm.lo.z - eye.z, 0.0f, eye.z - pm.hi.z})) > 5000 ? 0 : 1;
          }
          else {
            const float dx = std::max({pm.lo.x - eye.x, 0.0f, eye.x - pm.hi.x}), dz = std::max({pm.lo.z - eye.z, 0.0f, eye.z - pm.hi.z});
            const float want = std::hypot(dx, dz) / ((75 - 25 * flightLod_) * renderDistance_) / std::max(dr.mesh.gridStep, 0.01f);
            lod = std::min(int(dr.mesh.lods.size()), want >= 8 ? 3 : want >= 4 ? 2 : want >= 2 ? 1 : 0);
          }
        }
        if (dr.mesh.page >= 0) groundPages().queue(dr.mesh, lod);
        else if (const size_t level = size_t(lod); level < dr.mesh.blocks.size() && !dr.mesh.blocks[level].empty() && glm::mat3(pm.matrix) == glm::mat3(1)) {
          // the ground in blocks: of a big piece, only what's in view and not lost in the haze (a bomb digs under it)
          const glm::vec3 at(pm.matrix[3]), dug(0, f.waste.empty() ? 0 : 150, 0);
          pickBlocks(dr.mesh.blocks[level], [&](const Block& b) {
            const glm::vec3 lo = b.lo + at - dug, hi = b.hi + at;
            if (!renderer_->visible(lo, hi, 30000)) return false;
            const glm::vec3 off = glm::max(glm::max(lo - eye, eye - hi), glm::vec3(0));
            return fogAmount(f, glm::length(off), eye.y, hi.y) <= 0.997f;
          }, inView_);
          if (!inView_.empty()) renderer_->draw(dr.mesh, pm.matrix, big, lod, lookOf(pm), &inView_);
        }
        else renderer_->draw(dr.mesh, pm.matrix, big, lod, lookOf(pm));
      }
    }
  }
  renderer_->setFlood(0, 0, 0, 0);
  renderer_->setFallen(false);
  renderer_->seeInside(false);
  renderer_->cutGround(true);
  renderer_->setWaste(3);
  gpu_.now(Draws::Ground, renderer_->triangles);
  renderer_->drawGround();
  gpu_.now(Draws::Town, renderer_->triangles);
  renderer_->setWaste(0);
  renderer_->setShake(glm::vec3(0));
  renderer_->cutGround(false);  // (nothing after the world's units is ground)
  const auto seen = [this](const glm::vec3& lo, const glm::vec3& hi) { return renderer_->visible(lo, hi, 1e9f); };
  for (size_t k = 0; k < town_.size(); k++) {
    if (town_[k].placed.empty()) continue;
    town_[k].sendSeen(townShapes_[k], seen);
    if (town_[k].count) renderer_->draw(town_[k]);
  }
  gpu_.now(Draws::Sky, renderer_->triangles);
  renderer_->drawSky();
  } else renderer_->cutGround(false);
  const auto f4 = Clock::now();
  gpu_.now(Draws::Movers, renderer_->triangles);
  // you and your car, as the web game builds them
  {
    renderer_->setPoses(poses_.send());
    moversListed_ = int(told_.draws.size());
    moversDrawn_ = moversSent_ = 0;
    moversDrawn_ += throng_.draw(*renderer_, told_.people);
    // the solid ones first, then the see-through (flames, smoke) over them
    for (int pass = 0; pass < 2; pass++) {
      if (pass) gpu_.now(Draws::Glow, renderer_->triangles);
      for (auto& d : told_.draws) {
        if ((d.alpha < 1) != (pass == 1)) continue;
        auto shape = moverShapes_.find(d.id);
        if (shape == moverShapes_.end() || !shape->second.ready()) continue;
        if (shape->second.surface.z == 10) {  // (the lamps' pools: lit on the ground, not drawn)
          renderer_->setLamps(d.matrices, eye.x, eye.z);
          continue;
        }
        Instanced& inst = movers_[d.id];
        inst.place(shape->second, d.matrices, d.colours);
        // (behind you, or to the side: neither sent nor drawn)
        if (!renderer_->visible(inst.lo, inst.hi, 1e9f)) continue;
        moversDrawn_++;
        moversSent_ += inst.sendSeen(shape->second, [this](const glm::vec3& lo, const glm::vec3& hi) { return renderer_->visible(lo, hi, 1e9f); });
        if (!inst.count) continue;
        renderer_->draw(inst, glm::mat4(1), d.alpha, d.unlit, shape->second.worldLook);
      }
    }
  }
  const auto f5 = Clock::now();
  gpu_.now(Draws::Over, renderer_->triangles);
  perf_.draws += renderer_->draws;
  perf_.triangles += renderer_->triangles;
  if (inClouds) renderer_->cloudsOver(post_.depth());
  if (inRoom) {
    const glm::mat4 back = glm::inverse(f.viewProjRel);
    post_.shadeRoom(&back[0][0]);
  }
  // the station boards and the shops' signs, while the scene's depth is there to hide them behind what's in front
  if (!preview) drawBoards(width, height);
  if (filtered && title) post_.endSoft(width, height);
  else if (filtered) post_.end(view_.colour, view_.offset, view_.blur * scale, width, height);
  if (!preview && !title) hud(width, height);
  if (!preview && bigOpen_) drawBigMap(width, height);
  if (title && menu_.logo && !preview) drawTitle(width, height);
  else if (menu_.open) drawMenu(width, height);
  gpu_.over(renderer_->triangles);
  const auto f6 = Clock::now();
  busy_ = float(ms(f0, f6) / 1000);
  perf_.busy += ms(f0, f6);
  // a frame that took long enough to be seen: logged with where the time went (ARDUDWY_HITCHES; always, the worst of them
  // on a console, where nobody can ask for it)
#ifdef ARDUDWY_CONSOLE
  constexpr double WORST = 120;
#else
  constexpr double WORST = 0;
#endif
  if (static const double over = std::getenv("ARDUDWY_HITCHES") ? 10 : WORST; over > 0) {
    const size_t due = told_.cleanUpAt;
    if (ms(f0, f6) > over || due != cleanUpDueAt_)
      std::printf("hitch: %.1f ms  script %.1f other %.1f town %.1f world %.1f (sectors %.1f, uploads %d, %.1f ms) movers %.1f (script %.1f, %d new %.1f, %d bodies %.1f, %d drawn of %d, %d sent) hud %.1f%s\n", ms(f0, f6),
                  told_.stepMs, told_.otherMs, told_.townMs, streamMs + ms(f3, f4), sectorMs_, uploads_, uploadMs_, ms(f4, f5) + told_.shownMs, told_.shownMs, moversAdded_, moversFormMs_, moversBent_, moversBendMs_, moversDrawn_, moversListed_, moversSent_, ms(f5, f6),
                  due != cleanUpDueAt_ ? (" CLEAN-UP, next at " + std::to_string(due >> 20) + " MB").c_str() : "");
    cleanUpDueAt_ = due;
  }
  uploads_ = 0;
  uploadMs_ = 0;
  perf_.step += told_.stepMs;
  perf_.other += told_.otherMs;
  perf_.town += told_.townMs;
  perf_.world += streamMs + ms(f3, f4);
  perf_.movers += ms(f4, f5) + told_.shownMs;
  perf_.waited += rules_.waited() * 1000;
  rules_.forget();
  perf_.hud += ms(f5, f6);
  perf_.frame += dt * 1000;
  perf_.n++;
  perfAge_ += dt;
  if (perfAge_ >= 0.5f && perf_.n > 0) {
    const double n = perf_.n;
    char line[320];
    std::snprintf(line, sizeof line, "%.0f fps  %.1f ms\n%.2fM triangles  %ld draws\nscript %.1f  town %.1f  other %.1f\nworld %.1f  movers %.1f  hud %.1f ms",
                  1000.0 / std::max(1e-3, perf_.frame / n), perf_.frame / n, perf_.triangles / n / 1e6, long(perf_.draws / n), perf_.step / n, perf_.town / n, perf_.other / n, perf_.world / n,
                  perf_.movers / n, perf_.hud / n);
    perfText_ = line;
    // (on a core of their own: how long this one waited for them, and how long it took itself but for that)
    if (apart_) {
      std::snprintf(line, sizeof line, "\napart: waited %.1f of %.1f ms", perf_.waited / n, perf_.busy / n);
      perfText_ += line;
    }
    static int logged = 0;
    // (a line of its own, in the log only)
    if (logged % 10 == 9)
      if (const std::string chip = gpu_.said(); !chip.empty()) std::printf("%s, at %dx%d\n", chip.c_str(), drawnAt_.x, drawnAt_.y);
    if (++logged % 10 == 0) std::printf("perf: %s%s%s%s\n", perfText_.c_str(), inRoom ? "  indoors" : "", bigOpen_ ? "  map" : "", missing_ ? ("  still to come " + std::to_string(missing_) + " (" + std::to_string(missingNear_) + " near)").c_str() : "");  // every five seconds, to the card's log
#ifdef ARDUDWY_CONSOLE
    if (logged % 60 == 30) std::printf("memory: %s\n", memoryReport().c_str());  // (what there's least of on one)
#endif
    perf_ = Perf{};
    perfAge_ = 0;
  }
  if (fade_ > 0) {
    text_->begin(width, height);
    if (crossing_.scene <= 0) text_->rect(0, 0, float(width), float(height), glm::vec3(0), fade_);
    text_->end();
    if (crossing_.scene > 0 && travelGoing_.empty()) {
      crossing_.scene = fade_;
      driftCrossing(crossing_, 1 / 60.0f, float(width));
      drawCrossing(*text_, crossing_, width, height, uiScale_);
    }
  }
  if (!travelGoing_.empty()) drawCrossing(*text_, crossing_, width, height, uiScale_);
  if (!title) drawPerf(width, height);
  // a map from a server: said when it's not answering (it's asked again till it does), or when ERYRI's photographs are on their way
  serverAway_ = mapfiles::progress().trouble ? serverAway_ + dt : 0;
  if (waiting_ > 0.3f) {
    text_->begin(width, height);
    if (jumpedFor_ >= 0) text_->rect(0, 0, float(width), float(height), glm::vec3(0.02f), 1);
    writeOutlined("Loading…", width / 2.f, height * 0.5f, 20 * uiScale_ * float(height) / 720, glm::vec3(1), 0.5f);
    text_->end();
  }
  if (serverAway_ > 3 || videoWaits_) {
    text_->begin(width, height);
    writeOutlined(serverAway_ > 3 ? "The map's server isn't answering: trying again…" : "Downloading ERYRI's textures…", width / 2.f, height * 0.12f, 15 * uiScale_ * float(height) / 720, glm::vec3(1), 0.5f);
    text_->end();
  }
}

std::string App::keymap() { return script_->keymap(); }

void App::benchView(float x, float z, float yaw, const std::string& time, const std::string& weather) {
  script_->teleport(x, z);
  script_->face(yaw);
  script_->command("time " + time);
  script_->command("weather " + weather);
}

void App::hud(int width, int height) {
  screenH_ = height;
  screenW_ = width;
  const HudView& h = told_.hud;
  // the corner map, top right; under it where you are, the date, the time and the weather, as the web game's
  if (uiScale_ != h.scale) {
    uiScale_ = h.scale;
    revealFocus_ = true;
  }
  const float s = height / 720.0f * uiScale_;
  const float mapSize = 150 * s;
  if (sky_.whiteout > 0) {
    // a bomb's flash: all there is to see
    text_->begin(width, height);
    text_->rect(0, 0, float(width), float(height), glm::vec3(1), std::min(1.0f, sky_.whiteout));
    text_->end();
  }
  map_->waste = view_.waste;
  if (cornerShown_) map_->draw(width, height, 8 * s, 56 * s, mapSize, view_.x, view_.z, view_.yaw);
  text_->begin(width, height);
  if (cornerShown_ && map_->ready()) {
    drawWay(view_.x, view_.z, 400, width - 8 * s - mapSize, 56 * s, mapSize, mapSize, true);
    drawMarks(view_.x, view_.z, 400, width - 8 * s - mapSize, 56 * s, mapSize, mapSize, true, false);
  }
  drawStatus(h, width, s);
  debugInfo_ = h.debugInfo;
  if (!h.speed.empty() && !bigOpen_ && !menu_.open) {
    const float k = std::min(s,width / 342.f), x = width*0.5f, y = height-78*k;
    text_->rect(x-165*k,y-51*k,330*k,102*k,glm::vec3(0.04f,0.07f,0.11f),0.86f);
    const float c = std::cos(h.roll), r = std::sin(h.roll), horizon = std::clamp(h.pitch*77,-42.f,42.f);
    auto stripe = [&](float offset, float half, float weight, glm::vec3 colour) {
      const float cx = x + offset*r*k, cy = y + offset*c*k;
      text_->line(cx-half*c*k,cy+half*r*k,cx+half*c*k,cy-half*r*k,weight*k,colour);
    };
    for (int i=-41; i<=41; i+=2) {
      const float half = std::sqrt(float(42*42-i*i));
      stripe(float(i),half,2.1f,i<horizon ? glm::vec3(.22f,.46f,.67f) : glm::vec3(.53f,.33f,.18f));
    }
    for (int i=-2; i<=2; ++i) {
      const float offset = horizon + i*13.44f;
      if (std::abs(offset) < 42) stripe(offset,std::min(i ? 10.f : 42.f,std::sqrt(42*42-offset*offset)),1.6f,glm::vec3(1));
    }
    const glm::vec3 gold(1,.83f,.3f);
    for (int side : {-1,1}) text_->line(x+side*6*k,y,x+side*26*k,y,3*k,gold);
    text_->rect(x-2*k,y-2*k,4*k,4*k,gold);
    text_->write(h.flightMode,x-104*k,y-37*k,12*k,gold,.5f);
    text_->write(h.speed,x-104*k,y-16*k,13*k,glm::vec3(1),.5f);
    text_->write(h.altitude,x+104*k,y-16*k,13*k,glm::vec3(1),.5f);
    text_->write(h.heading,x-104*k,y+6*k,13*k,glm::vec3(1),.5f);
    text_->write(h.climb,x+104*k,y+6*k,13*k,glm::vec3(1),.5f);
    text_->write(h.flightGear,x-104*k,y+30*k,12*k,glm::vec3(1),.5f);
    text_->write(h.flightStatus,x+104*k,y+30*k,12*k,h.flightAlert ? glm::vec3(1,.53f,.39f) : glm::vec3(.55f,.87f,.76f),.5f);
  }
  const bool instruments = !view_.flightMarks.empty();
  if (instruments && !bigOpen_ && !menu_.open) {
    // ERYRI's instruments, as the web game draws them (src/ui/flightCanvas.ts), first to last
    const float k = std::min(s, width / 296.f), x = width * 0.5f, y = height - 102 * k;
    const auto& m = view_.flightMarks;
    for (size_t i = 0; i + 7 < m.size(); i += 8) {
      const float *a = &m[i], ax = x + a[1] * k, ay = y + a[2] * k;
      const int n = int(a[6]);
      const glm::vec3 colour = glm::vec3(n >> 16 & 255, n >> 8 & 255, n & 255) / 255.f;  // (as it's seen: not for the lights)
      if (a[0] == 0) text_->line(ax, ay, x + a[3] * k, y + a[4] * k, a[5] * k, colour, a[7]);
      else if (a[0] == 1) text_->rect(ax, ay, a[3] * k, a[4] * k, colour, a[7]);
      else if (a[0] == 3) text_->disc(ax, ay, a[3] * k, colour, a[7]);
      else if (size_t(a[4]) < view_.flightWords.size()) text_->write(view_.flightWords[size_t(a[4])], ax, ay + a[3] * 0.36f * k, a[3] * k, colour, a[5], a[7]);
    }
  }
  // the others' names, over their heads
  if (!bigOpen_ && !menu_.open)
    for (const auto& n : view_.names) {
      const glm::vec4 p = viewProj_ * glm::vec4(n.x, n.y, n.z, 1);
      if (p.w <= 0.1f) continue;  // (behind you)
      writeOutlined(n.text, (p.x / p.w * 0.5f + 0.5f) * width, (0.5f - p.y / p.w * 0.5f) * height, std::clamp(16 - p.w * 0.02f, 11.f, 16.f) * s, rgb(0xffb3f0), 0.5f);
    }
  // the crosshair (src/ui/sights.ts): strokes about the middle of the screen, or about a place in the world; a dark
  // edge under them all, then each in its colour
  if (!bigOpen_ && !menu_.open && view_.wheel.empty()) {
    static const glm::vec3 inks[] = {glm::vec3(1), glm::vec3(1, 0.83f, 0.3f), glm::vec3(1, 0.29f, 0.24f)};
    for (int pass = 0; pass < 2; pass++)
      for (size_t i = 0; i + 9 <= view_.sight.size(); i += 9) {
        const float* k = &view_.sight[i];
        float cx = width / 2.0f, cy = height / 2.0f;
        if (k[3] > 0.5f) {
          const glm::vec4 p = viewProj_ * glm::vec4(k[0], k[1], k[2], 1);
          if (p.w <= 0.1f) continue;  // (behind you)
          cx = (p.x / p.w * 0.5f + 0.5f) * width;
          cy = (0.5f - p.y / p.w * 0.5f) * height;
        }
        const glm::vec3 ink = inks[std::clamp(int(k[8]), 0, 2)];
        text_->line(cx + k[4] * s, cy + k[5] * s, cx + k[6] * s, cy + k[7] * s, (pass ? 2.0f : 4.5f) * s, pass ? ink : glm::vec3(0), pass ? 1.0f : 0.55f);
      }
  }
  // aiming a rifle: the scope's dark ring closes in (row by row, outside a circle), with its cross
  if (view_.scope > 0.01f) {
    const float r0 = height * 0.32f, r1 = height * 0.48f, cx = width / 2.0f, cy = height / 2.0f;
    for (int y = 0; y < height; y += 4) {
      const float dy = std::fabs(y + 2 - cy);
      const float half = dy < r0 ? std::sqrt(r0 * r0 - dy * dy) : 0;
      const float a = view_.scope * std::min(0.92f, 0.55f + 0.37f * std::max(0.0f, (dy - r0) / (r1 - r0)));
      text_->rect(0, float(y), cx - half, 4, glm::vec3(0), dy < r0 ? view_.scope * 0.55f : a);
      text_->rect(cx + half, float(y), width - cx - half, 4, glm::vec3(0), dy < r0 ? view_.scope * 0.55f : a);
    }
    if (view_.scope > 0.5f) {
      text_->rect(cx - r0, cy - 0.5f, 2 * r0, 1, glm::vec3(0), 0.8f);
      text_->rect(cx - 0.5f, cy - r0, 1, 2 * r0, glm::vec3(0), 0.8f);
    }
  }
  // the weapon wheel: a slot round the middle each, the one pointed at lit gold, what's in hand in the middle
  if (!view_.wheel.empty()) {
    const float R = 150 * s, bw = 150 * s, bh = 62 * s, cx = width / 2.0f, cy = height / 2.0f;
    const int n = int(view_.wheel.size());
    for (int i = 0; i < n; i++) {
      const auto& sl = view_.wheel[size_t(i)];
      const float a = -1.5708f + i * 6.2832f / n;
      const float bx = cx + std::cos(a) * R - bw / 2, by = cy + std::sin(a) * R - bh / 2;
      const bool on = i == view_.wheelHover && !sl.empty;
      text_->rect(bx, by, bw, bh, on ? glm::vec3(0.9f, 0.75f, 0.27f) : glm::vec3(0.08f, 0.09f, 0.11f), sl.empty ? 0.45f : 0.85f);
      const glm::vec3 ink = sl.empty ? glm::vec3(0.6f) : on ? glm::vec3(0.07f) : glm::vec3(1);
      text_->write(std::to_string(i + 1) + " " + sl.label, bx + bw / 2, by + 20 * s, 13 * s, ink, 0.5f);
      text_->write(sl.weapon, bx + bw / 2, by + 40 * s, 15 * s, ink, 0.5f);
      if (!sl.more.empty()) text_->write(sl.more, bx + bw / 2, by + 56 * s, 11 * s, ink, 0.5f);
    }
    text_->rect(cx - 60 * s, cy - 18 * s, 120 * s, 36 * s, glm::vec3(0.04f), 0.85f);
    text_->write(view_.wheelCurrent, cx, cy + 5 * s, 13 * s, glm::vec3(1), 0.5f);
  }
  if (!menu_.open && !bigOpen_) drawPlayers(h, width, s);
  drawChat(width, height, s);
  // a panel of text (the timetable), bottom centre, as the web game's dialogue box
  if (!view_.panel.empty()) {
    std::vector<std::string> lines;
    std::string cur;
    for (char c : view_.panel) {
      if (c == '\n') {
        lines.push_back(cur);
        cur.clear();
      } else
        cur += c;
    }
    lines.push_back(cur);
    const float fs = 16 * s, line = 22 * s;
    float w = 0;
    for (const auto& l : lines) w = std::max(w, text_->width(l, fs));
    w = std::min(w + 32 * s, width * 0.94f);
    const float h = 24 * s + line * float(lines.size());
    const float bx = (width - w) / 2, by = height - h - 60 * s;
    text_->rect(bx, by, w, h, glm::vec3(0.06f, 0.07f, 0.08f), 0.88f);
    for (size_t k = 0; k < lines.size(); k++) text_->write(lines[k], bx + 16 * s, by + 12 * s + fs + line * float(k), fs, glm::vec3(1));
  }
  // someone talking to you: their words, then your choices (the highlighted one lit), bottom centre
  if (view_.talkPick >= 0) {
    const float fs = 17 * s, line = 24 * s, w = std::min(760 * s, width * 0.9f);
    const float h = 20 * s + line * float(2 + view_.talkChoices.size());
    const float bx = (width - w) / 2, by = height - h - 60 * s;
    text_->rect(bx, by, w, h, glm::vec3(0.06f, 0.07f, 0.08f), 0.85f);
    float ty = by + 14 * s + fs;
    text_->write("\"" + view_.talkSay + "\"", bx + 16 * s, ty, fs, glm::vec3(1));
    ty += line * 1.5f;
    for (size_t k = 0; k < view_.talkChoices.size(); k++) {
      const bool on = int(k) == view_.talkPick;
      if (on) text_->rect(bx + 10 * s, ty - fs, w - 20 * s, line, glm::vec3(1), 0.12f);
      text_->write(std::to_string(k + 1) + ". " + view_.talkChoices[k], bx + 22 * s, ty, fs, on ? glm::vec3(1) : glm::vec3(0.8f));
      ty += line;
    }
  }
  // gone down: the screen greys, the word, and what did it
  if (!h.word.empty()) {
    text_->rect(0, 0, float(width), float(height), glm::vec3(0.15f), 0.55f);
    text_->write(h.word, width / 2.0f, height * 0.45f, 64 * s, glm::vec3(0.85f, 0.1f, 0.12f), 0.5f);
    text_->write(h.cause, width / 2.0f, height * 0.45f + 44 * s, 22 * s, glm::vec3(1), 0.5f);
  }
  const float x = width - 14 * s;
  float y = (map_->ready() ? 56 * s + mapSize + 24 * s : 40 * s);
  const std::string lines[] = {view_.place, h.waypoint, view_.vehicle, sky_.date, sky_.time + " · " + sky_.weather, sky_.moon, view_.drink};
  for (const auto& line : lines) {
    if (line.empty()) continue;
    text_->write(line, x, y, 22 * s, glm::vec3(1), 1);
    y += 28 * s;
  }
  // driving: the speed, bottom right; and what you can do here, bottom centre
  if (!view_.dialStrokes.empty()) {
    // the speedometer, as the web game draws it (src/ui/speedoCanvas.ts), fuel and nitrous round its rim
    const glm::vec2 mid(width - 100 * s, height - 100 * s);
    auto rgb = [](float c) { const int n = int(c); return glm::vec3(n >> 16 & 255, n >> 8 & 255, n & 255) / 255.f; };
    text_->disc(mid.x, mid.y, 84 * s, glm::vec3(0.03f, 0.043f, 0.055f), 0.62f);
    const auto& k = view_.dialStrokes;
    for (size_t i = 0; i + 6 < k.size(); i += 7)
      text_->line(mid.x + k[i] * s, mid.y + k[i + 1] * s, mid.x + k[i + 2] * s, mid.y + k[i + 3] * s, k[i + 4] * s, rgb(k[i + 5]), k[i + 6]);
    const auto& l = view_.dialLabels;
    for (size_t i = 0; i + 4 < l.size(); i += 5)
      text_->write(l[i] == -1 ? "mph" : l[i] == -2 ? "R" : std::to_string(int(l[i])), mid.x + l[i + 1] * s, mid.y + (l[i + 2] + l[i + 3] * 0.36f) * s, l[i + 3] * s, rgb(l[i + 4]), 0.5f);
  } else if (view_.driving) text_->write(std::to_string(int(std::round(view_.mph))) + " mph", x, height - 30 * s, 28 * s, glm::vec3(1), 1);
  // in a vehicle, the nitrous bar over the speed: blue, glowing orange while it burns (as the web game's)
  if (view_.nitroTank >= 0 && view_.dialStrokes.empty() && !instruments) {
    const float bw = 170 * s, bh = 9 * s, bx = x - bw, by = height - 66 * s;
    const glm::vec3 fill = view_.nitroOn ? glm::vec3(1.0f, 0.55f, 0.1f) : glm::vec3(0.35f, 0.7f, 1.0f);
    text_->write("NITROUS", x, by - 6 * s, 14 * s, view_.nitroOn ? fill : glm::vec3(0.85f), 1);
    text_->rect(bx - 2 * s, by - 2 * s, bw + 4 * s, bh + 4 * s, glm::vec3(0.05f), 0.7f);
    text_->rect(bx, by, bw * std::clamp(view_.nitroTank, 0.0f, 1.0f), bh, fill, 1);
  }
  // (flying, over the instruments, not on them)
  if (!view_.hint.empty() && !menu_.open) text_->write(view_.hint, width / 2.0f, height - (instruments ? 192 * std::min(s, width / 296.f) + 16 * s : h.speed.empty() ? 30 * s : 129 * std::min(s, width / 342.f) + 16 * s), 20 * s, glm::vec3(1), 0.5f);
  text_->end();
}

/** The bar across the top, as the web game's (src/ui/statusOverlay.ts): what's on it is src/ui/status.ts's. */
void App::drawStatus(const HudView& h, int width, float s) {
  const float fs = 13.5f * s, small = 12 * s, bh = 30 * s, bw = 92 * s, gap = 16 * s, pad = 13 * s, high = 14 * s, near = 7 * s;
  const glm::vec3 quiet(0.68f, 0.73f, 0.77f);
  const std::string star = "\u2605";
  const float starW = 15 * s;
  float total = pad * 2 + starW * h.maxWanted + gap + text_->width(h.cash, fs) + gap + text_->width(h.held, fs);
  for (const auto& b : h.bars) total += text_->width(b.label, small) + near + bw + gap;
  if (!h.ammo.empty()) total += near + text_->width(h.ammo, fs);
  float x = (width - total) / 2;
  const float y = 8 * s, mid = y + bh / 2, line = mid + fs * 0.36f;
  text_->rect(x, y, total, bh, glm::vec3(0.04f, 0.055f, 0.07f), 0.66f);
  statusTop_ = {x, y + bh};
  x += pad;
  for (const auto& b : h.bars) {
    text_->write(b.label, x, mid + small * 0.36f, small, quiet);
    x += text_->width(b.label, small) + near;
    const float top = mid - high / 2, beat = b.alarm ? 0.5f + 0.5f * std::sin(caretBlink_ * 9) : 0;
    if (b.alarm) text_->rect(x - 2 * s, top - 2 * s, bw + 4 * s, high + 4 * s, glm::vec3(1, 0.35f, 0.31f), 0.85f * beat);
    text_->rect(x, top, bw, high, glm::mix(glm::vec3(0.19f, 0.21f, 0.23f), glm::vec3(0.5f, 0.15f, 0.13f), beat), 1);
    text_->rect(x, top, bw * std::clamp(b.trail, 0.f, 1.f), high, glm::vec3(0.8f), 1);
    const float full = bw * std::clamp(b.share, 0.f, 1.f);
    text_->rect(x, top, full, high, rgb(b.colour), 1);
    text_->rect(x, top, full, high * 0.45f, glm::vec3(1), 0.16f);
    text_->write(b.text, x + bw / 2, mid + 4 * s, 11 * s, glm::vec3(1), 0.5f);
    x += bw + gap;
  }
  for (int k = 0; k < h.maxWanted; k++) {
    const bool lit = k < h.wanted;
    text_->write(star, x + (k + 0.5f) * starW, mid + 5.6f * s, 16 * s, !lit ? glm::vec3(1) : h.violent ? glm::vec3(1, 0.31f, 0.27f) : glm::vec3(0.35f, 0.64f, 1), 0.5f, lit ? 1.f : 0.22f);
  }
  x += starW * h.maxWanted + gap;
  text_->write(h.cash, x, line, fs, glm::vec3(0.61f, 0.89f, 0.64f));
  x += text_->width(h.cash, fs) + gap;
  text_->write(h.held, x, line, fs, glm::vec3(1));
  if (!h.ammo.empty()) text_->write(h.ammo, x + text_->width(h.held, fs) + near, line, fs, quiet);
}

/** Everyone on the server, while the key's held (src/ui/playerList.ts; the web game's is src/ui/othersOverlay.ts). */
void App::drawPlayers(const HudView& h, int width, float s) {
  if (h.title.empty()) return;
  const float fs = 15 * s, small = 12 * s, row = 25 * s, pad = 18 * s, gap = 26 * s;
  std::vector<float> w(h.head.size(), 0);
  for (size_t i = 0; i < w.size(); i++) {
    w[i] = text_->width(h.head[i], small);
    for (const auto& p : h.players)
      if (i < p.cells.size()) w[i] = std::max(w[i], text_->width(p.cells[i], fs) + (i || p.note.empty() ? 0 : text_->width(p.note, 11 * s) + 24 * s));
  }
  float inner = text_->width(h.title, 17 * s), cols = 0;
  for (size_t i = 0; i < w.size(); i++) cols += w[i] + (i ? gap : 0);
  inner = std::max({inner, cols, w.empty() ? 0.f : 420 * s});
  if (!w.empty()) w[0] += inner - cols;
  const float bw = inner + 2 * pad, bh = 2 * pad + 17 * s + (h.players.empty() ? 0 : 12 * s + row * float(h.players.size() + 1)), x0 = (width - bw) / 2;
  float y = 84 * s;
  text_->rect(x0, y, bw, bh, glm::vec3(0.04f, 0.055f, 0.07f), 0.82f);
  y += pad + 14 * s;
  text_->write(h.title, x0 + pad, y, 17 * s);
  y += 12 * s;
  auto put = [&](const std::vector<std::string>& cells, float size, glm::vec3 name, glm::vec3 rest) {
    y += row;
    float x = x0 + pad;
    for (size_t i = 0; i < cells.size() && i < w.size(); i++) {
      if (i) text_->write(cells[i], x + w[i], y, size, rest, 1);
      else text_->write(cells[i], x, y, size, name);
      x += w[i] + gap;
    }
  };
  if (!h.head.empty()) put(h.head, small, glm::vec3(0.62f, 0.69f, 0.74f), glm::vec3(0.62f, 0.69f, 0.74f));
  for (const auto& p : h.players) {
    put(p.cells, fs, rgb(p.you ? 0xffe25c : 0xffb3f0), p.you ? rgb(0xffe25c) : glm::vec3(1));
    if (p.note.empty() || p.cells.empty()) continue;
    const float nx = x0 + pad + text_->width(p.cells[0], fs) + 9 * s;
    text_->rect(nx, y - 12 * s, text_->width(p.note, 11 * s) + 14 * s, 16 * s, glm::vec3(0.784f, 0.063f, 0.18f), 0.7f);
    text_->write(p.note, nx + 7 * s, y, 11 * s);
  }
}

void App::drawMenu(int width, int height) {
  // as the web game's menu (src/ui/menu.ts): the game seen behind a card; a title with a red
  // rule under it; buttons in one or two columns, the highlighted one lit with a red edge; Done last
  const float s = height / 720.0f * uiScale_;
  const glm::vec3 white(0.93f, 0.95f, 0.96f), red(0.784f, 0.063f, 0.18f), muted(0.62f, 0.69f, 0.74f);
  text_->begin(width, height);
  if (!menu_.portrait) text_->rect(0, 0, float(width), float(height), glm::vec3(0.02f, 0.03f, 0.04f), menu_.atTitle ? 0.2f : 0.12f);  // (the game's in plain sight behind it: on a server it's still going on)
  const float cw = menu_.portrait ? std::min(454 * s, width * 0.46f) : std::min(720 * s, width * 0.94f);
  const float x0 = menu_.portrait ? width * 0.96f - cw : (width - cw) / 2, pad = 26 * s;
  const float bh = 44 * s, gap = 6 * s;
  // lay the items out first, to size the card
  struct Box { float x, y, w, h; const MenuView::Item* item; std::string line{}; };
  std::vector<Box> boxes;
  menuHits_.clear();
  // each button's place among the buttons (the notes between them aren't buttons): what "focus:N" names
  std::vector<std::pair<const MenuView::Item*, int>> places;
  {
    int n = 0;
    for (const auto& it : menu_.items)
      if (!it.plain() && !it.disabled) places.push_back({&it, n++});
  }
  auto placeOf = [&places](const MenuView::Item* it) {
    for (const auto& p : places)
      if (p.first == it) return p.second;
    return -1;
  };
  const float inner = cw - pad * 2, colW = menu_.grid ? (inner - 12 * s) / 2 : std::min(inner, 360 * s);
  const float colX = menu_.grid ? x0 + pad : x0 + (cw - colW) / 2;
  float y = 0;
  int col = 0;
  const MenuView::Item* done = nullptr;
  for (const auto& it : menu_.items) {
    if (it.done) {
      done = &it;
      continue;
    }
    const bool full = !menu_.grid || it.wide || it.kind == "note";
    if (full && col == 1) {
      y += bh + gap;
      col = 0;
    }
    if (it.kind == "note") {
      const float w = menu_.grid ? inner : colW;
      std::istringstream paragraphs(it.text);
      std::string paragraph;
      while (std::getline(paragraphs, paragraph)) {
        std::istringstream words(paragraph);
        std::string word, line;
        auto emit = [&] {
          boxes.push_back({colX, y, w, 20 * s, &it, line});
          y += 20 * s;
          line.clear();
        };
        while (words >> word) {
          if (!line.empty() && text_->width(line + " " + word, 13 * s) > w - 4 * s) emit();
          if (!line.empty()) line += " ";
          line += word;
        }
        emit();
      }
      y += gap;
      continue;
    }
    const float h = it.kind == "row" ? 26 * s : bh;
    if (full) {
      boxes.push_back({menu_.grid ? colX : colX, y, menu_.grid ? inner : colW, h, &it});
      y += h + gap;
    } else {
      boxes.push_back({colX + col * (colW + 12 * s), y, colW, h, &it});
      if (col == 1) y += h + gap;
      col ^= 1;
    }
  }
  if (col == 1) y += bh + gap;
  const float titleH = (menu_.h1 ? 30 : 21) * s + 26 * s;
  // taller than the screen: the card fills it and the items scroll, keeping the highlighted one in view
  const float fullH = pad + titleH + y + (done ? bh + 14 * s : 0) + pad * 0.8f;
  const float over = menu_.atTitle ? 10 * s : std::max(10 * s, statusTop_.y + 8 * s);  // (under the bar across the top)
  const float cardH = std::min(fullH, height - over - 10 * s);
  const float y0 = std::max(over, (height - cardH) / 2);
  const float view = cardH - (fullH - y);  // the room the items have
  if (scrollPage_ != menu_.title) {
    scrollPage_ = menu_.title;
    menuScroll_ = 0;
    menuColumn_ = 0;
    revealFocus_ = true;
  }
  // Build vertical neighbours from the actual rows, including off-screen
  // controls. Keep the preferred column through full-width rows.
  std::vector<std::pair<int, int>> rows;
  int selected = -1;
  float lastY = -1;
  const float limit = std::max(0.f, y - view);
  menuLimit_ = limit;
  float scroll = std::clamp(menuScroll_ * s, 0.f, limit);
  for (const Box& b : boxes) {
    if (b.item->plain() || b.item->disabled) continue;
    const int id = placeOf(b.item);
    if (lastY != b.y) rows.emplace_back(id, id);
    else rows.back().second = id;
    lastY = b.y;
    if (!b.item->focused) continue;
    selected = int(rows.size()) - 1;
    if (menu_.grid && !b.item->wide) menuColumn_ = b.x > colX ? 1 : 0;
    if (revealFocus_) {
      if (b.y < scroll) scroll = b.y;
      if (b.y + b.h > scroll + view) scroll = b.y + b.h + gap - view;
    }
  }
  if (done) {
    if (done->focused) selected = int(rows.size());
    rows.emplace_back(placeOf(done), placeOf(done));
  }
  focusAbove_ = focusBelow_ = -1;
  if (selected >= 0 && rows.size() > 1) {
    auto neighbour = [&](int dir) {
      const auto& row = rows[(selected + dir + int(rows.size())) % int(rows.size())];
      return menuColumn_ ? row.second : row.first;
    };
    focusAbove_ = neighbour(-1);
    focusBelow_ = neighbour(1);
  }
  revealFocus_ = false;
  scroll = std::clamp(scroll, 0.f, limit);
  menuScroll_ = scroll / s;
  text_->rect(x0, y0, cw, cardH, glm::vec3(0.055f, 0.07f, 0.086f), menu_.atTitle ? 0.9f : 0.42f);
  const float ts = (menu_.h1 ? 30 : 21) * s;
  text_->write(menu_.title, x0 + pad, y0 + pad + ts * 0.8f, ts, white);
  text_->rect(x0 + pad, y0 + pad + ts + 8 * s, 56 * s, 3 * s, red);
  const float top = y0 + pad + titleH;
  if (limit > 0) {
    const float thumb = std::max(18 * s, view * view / y);
    const float track = x0 + cw - 14 * s;
    text_->rect(track, top, 4 * s, view, muted, 0.22f);
    text_->rect(track, top + (view - thumb) * scroll / limit, 4 * s, thumb, white, 0.75f);
  }
  text_->end();
  text_->begin(width, height);
  glEnable(GL_SCISSOR_TEST);
  glScissor(0, int(std::round(height - top - view)), width, int(std::round(view)));
  auto button = [&](const Box& b) {
    const auto& it = *b.item;
    const float by = top + b.y - scroll;
    if (by + b.h <= top || by >= top + view) return;  // scrolled out of the card
    if (it.kind == "note") {
      text_->write(b.line, b.x + 2 * s, by + 15 * s, 13 * s, muted);
      return;
    }
    if (it.kind == "row") {
      // a line of the controls: what it does, its keys, its button (the first line heads the columns)
      const bool head = it.text.empty();
      const float at[] = {0, 0.46f, 0.73f}, room[] = {0.45f, 0.26f, 0.27f};
      const std::string* words[] = {&it.text, &it.keys, &it.pad};
      for (int k = 0; k < 3; k++) {
        const float fit = 13 * s * std::min(1.f, (b.w * room[k] - 6 * s) / std::max(1.f, text_->width(*words[k], 13 * s)));
        text_->write(*words[k], b.x + 2 * s + b.w * at[k], by + 17 * s, fit, head || !k ? muted : white);
      }
      text_->rect(b.x, by + b.h - 1, b.w, 1, glm::vec3(1), 0.07f);
      return;
    }
    text_->rect(b.x, by, b.w, b.h, glm::vec3(1), it.focused ? 0.11f : 0.045f);
    if (it.focused) text_->rect(b.x, by + 8 * s, 3 * s, b.h - 16 * s, red);
    const float shift = it.focused ? 3 * s : 0;
    const float font = 15 * s * std::min(1.f, (b.w - 32 * s - shift) / std::max(1.f, text_->width(it.text, 15 * s)));
    text_->write(it.text, b.x + 16 * s + shift, by + b.h / 2 + font / 3 - (it.at >= 0 ? 4 * s : 0), font, it.disabled ? muted * 0.6f : white);
    if (it.disabled) return;
    const float hitTop = std::max(top, by);
    menuHits_.push_back({b.x, hitTop, b.w, std::min(top + view, by + b.h) - hitTop, placeOf(&it), it.at >= 0, b.x + 14 * s, b.w - 28 * s});
    if (it.at >= 0) {
      const float tx = b.x + 14 * s, tw = b.w - 28 * s;
      text_->rect(tx, by + b.h - 9 * s, tw * it.at, 3 * s, red);
      text_->rect(tx + tw * it.at - 5 * s, by + b.h - 13 * s, 11 * s, 11 * s, glm::vec3(1));
    }
  };
  for (const Box& b : boxes) button(b);
  text_->end();
  glDisable(GL_SCISSOR_TEST);
  text_->begin(width, height);
  if (done) {
    const float by = top + std::min(y, view) + 8 * s;
    text_->rect(x0 + pad, by, inner, bh, red, done->focused ? 0.38f : 0.22f);
    menuHits_.push_back({x0 + pad, by, inner, bh, placeOf(done), false, 0, 0});
    text_->write(done->text, x0 + cw / 2, by + bh / 2 + 5 * s, 15 * s, white, 0.5f);
  }
  text_->end();
}

void App::drawTitle(int width, int height) {
  // the title's own page: the game's name over the scenery, and its buttons down the middle
  const float s = height / 720.0f * uiScale_, mid = width / 2.0f;
  const glm::vec3 white(0.93f, 0.95f, 0.96f), red(0.784f, 0.063f, 0.18f), dark(0.03f, 0.045f, 0.06f);
  text_->begin(width, height);
  // the name, its letters spaced and on their red, as the logo's
  const std::string name = "ANNWN";
  const float big = 92 * s, apart = 10 * s, foot = 142 * s;
  float w = -apart;
  for (char c : name) w += text_->width(std::string(1, c), big) + apart;
  float x = mid - w / 2;
  for (char c : name) {
    const std::string letter(1, c);
    text_->write(letter, x + 4 * s, foot + 4 * s, big, glm::vec3(0), 0, 0.45f);
    for (const auto& o : {glm::vec2(-1, 0), glm::vec2(1, 0), glm::vec2(0, -1), glm::vec2(0, 1), glm::vec2(1, 1)}) text_->write(letter, x + o.x * 2 * s, foot + o.y * 2 * s, big, red);
    text_->write(letter, x, foot, big, glm::vec3(1));
    x += text_->width(letter, big) + apart;
  }
  // the buttons
  menuHits_.clear();
  std::vector<const MenuView::Item*> rows;
  std::string said;
  for (const auto& it : menu_.items)
    if (!it.plain()) rows.push_back(&it);
    else if (!it.text.empty()) said = it.text;
  const float top = 188 * s, room = height - top - 44 * s, gap = 7 * s;
  const float bh = std::min(44 * s, room / std::max<float>(1, float(rows.size())) - gap), bw = std::min(360 * s, width * 0.86f), x0 = mid - bw / 2;
  focusAbove_ = focusBelow_ = -1;
  int live = 0, at = 0;  // (those that can be pressed: what "focus:N" counts)
  for (size_t k = 0; k < rows.size(); k++) {
    const auto& it = *rows[k];
    const float y = top + float(k) * (bh + gap);
    text_->rect(x0, y, bw, bh, it.focused ? red : dark, it.disabled ? 0.34f : it.focused ? 0.82f : 0.62f);
    if (it.focused) text_->rect(x0, y, 4 * s, bh, glm::vec3(1), 0.95f);
    const float font = 17 * s * std::min(1.f, (bw - 24 * s) / std::max(1.f, text_->width(it.text, 17 * s)));
    text_->write(it.text, mid, y + bh / 2 + font * 0.35f, font, it.disabled ? glm::vec3(0.6f, 0.65f, 0.69f) : white, 0.5f, it.disabled ? 0.75f : 1.f);
    if (it.disabled) continue;
    if (it.focused) at = live;
    menuHits_.push_back({x0, y, bw, bh, live++, false, 0, 0});
  }
  if (live > 1) {
    focusAbove_ = (at + live - 1) % live;
    focusBelow_ = (at + 1) % live;
  }
  if (!said.empty()) text_->write(said, mid, top + float(rows.size()) * (bh + gap) + 18 * s, 14 * s, white, 0.5f);
  text_->end();
}

void App::drawMark(const std::string& shape, float x, float y, float r, glm::vec3 c) {
  // the web game's symbols (drawSymbol, minimap.ts), each with a dark edge
  const glm::vec3 dark(0.07f);
  const float o = std::max(1.0f, r * 0.22f);
  // a square on its corner is a short line as wide as it's long
  const auto diamond = [&](float s, glm::vec3 col) { text_->line(x - s / 2, y - s / 2, x + s / 2, y + s / 2, s * 1.4142f, col); };
  if (shape == "square") {
    text_->rect(x - r - o, y - r - o, 2 * (r + o), 2 * (r + o), dark, 0.75f);
    text_->rect(x - r, y - r, 2 * r, 2 * r, c);
  } else if (shape == "diamond") {
    diamond(r * 1.4f + o * 1.4f, dark);
    diamond(r * 1.4f, c);
  } else if (shape == "plane") {
    for (int pass = 0; pass < 2; pass++) {
      const float e = pass ? 0 : o;
      const glm::vec3 col = pass ? c : dark;
      text_->rect(x - r * 1.6f - e, y - r * 0.28f - e, r * 3.2f + 2 * e, r * 0.56f + 2 * e, col);  // the wings
      text_->rect(x - r * 0.28f - e, y - r * 1.4f - e, r * 0.56f + 2 * e, r * 2.8f + 2 * e, col);  // the fuselage
      text_->rect(x - r * 0.8f - e, y + r - e, r * 1.6f + 2 * e, r * 0.4f + 2 * e, col);           // the tail
    }
  } else if (shape == "pint") {
    const float w = r * 1.05f;
    text_->rect(x - w - o, y - r * 1.5f - o, 2 * (w + o), r * 2.9f + 2 * o, dark, 0.85f);
    text_->rect(x - w, y - r * 1.5f, 2 * w, r * 2.9f, rgb(0xe0a020));
    text_->rect(x - w, y - r * 1.5f, 2 * w, r * 0.7f, rgb(0xfff8e0));  // its head
  } else if (shape == "till") {
    // somewhere with money in it: a coin in its trade's colour, a pound sign on it
    text_->disc(x, y, r * 1.4f + o, dark);
    text_->disc(x, y, r * 1.4f, c);
    text_->write("\xc2\xa3", x, y + r * 0.8f, r * 2.3f, dark, 0.5f);
  } else if (shape == "pig") {
    // a police officer: a pink face with a snout, under a blue hat
    text_->disc(x, y + r * 0.2f, r * 1.2f + o, dark);
    text_->disc(x, y + r * 0.2f, r * 1.2f, rgb(0xf2a5b8));
    text_->disc(x, y + r * 0.6f, r * 0.5f, rgb(0xe07a96));
    text_->rect(x - r * 1.25f, y - r * 0.65f, r * 2.5f, r * 0.4f, rgb(0x1c3fb0));
    text_->rect(x - r * 0.8f, y - r * 1.4f, r * 1.6f, r * 0.8f, rgb(0x1c3fb0));
  } else if (shape == "weapon") {
    text_->disc(x, y, r * 1.5f, dark);
    text_->disc(x, y, r * 0.95f, c);
  } else if (shape == "bike") {
    for (int side = -1; side <= 1; side += 2) {
      text_->disc(x + float(side) * r * 0.85f, y + r * 0.3f, r * 0.7f, dark);
      text_->disc(x + float(side) * r * 0.85f, y + r * 0.3f, r * 0.45f, c);
    }
    text_->line(x - r * 0.85f, y + r * 0.3f, x, y - r * 0.5f, std::max(1.0f, r * 0.35f), c);
    text_->line(x, y - r * 0.5f, x + r * 0.85f, y + r * 0.3f, std::max(1.0f, r * 0.35f), c);
  } else {
    text_->disc(x, y, r + o, dark, 0.85f);
    text_->disc(x, y, r, c);
  }
}

void App::drawMarks(float cx, float cz, float range, float x0, float y0, float w, float h, bool round, bool labels, bool sought) {
  // the web game's markers: each a little shape in its colour, named on the large map
  // sized as the web game's (its markers are drawn in CSS pixels on a 220 px corner map): by the screen's height
  const float s = std::max(0.5f, float(screenH_) / 720.0f) * uiScale_ * (round ? 0.75f : 1.0f);
  const float scale = w / range;
  // (the whole map's shops on the large map, then what's about you)
  for (const auto* list : {&shopMarks_, &marks_}) for (const auto& m : *list) {
    if (round && list == &shopMarks_) break;
    // (what's looked for in the key goes over the places' names, so by itself: LOOKED_FOR in src/ui/mapKey.ts)
    if (!round && (m.size >= 7 && m.shape != "search") != sought) continue;
    const float px = x0 + w / 2 + (m.x - cx) * scale, py = y0 + h / 2 + (m.z - cz) * scale;
    if (m.shape == "search") {
      const float radius = m.size * scale;
      auto inside = [&](float x, float y) {
        return round ? std::hypot(x-x0-w/2, y-y0-h/2) <= w/2-2 :
          x >= x0 && x <= x0+w && y >= y0 && y <= y0+h;
      };
      for (int i=0; i<48; ++i) {
        const float a = i * 6.2831853f/48, b = a + 0.085f;
        const float ax=px+radius*std::cos(a), ay=py+radius*std::sin(a);
        const float bx=px+radius*std::cos(b), by=py+radius*std::sin(b);
        if (inside(ax,ay) && inside(bx,by)) text_->line(ax,ay,bx,by,std::max(1.f,2*s),rgb(m.colour));
      }
      continue;
    }
    if (round) {
      if (std::hypot(px - (x0 + w / 2), py - (y0 + h / 2)) > w / 2 - 2) continue;
    } else if (px < x0 || py < y0 || px > x0 + w || py > y0 + h) continue;
    // (zoomed right out on the large map, the small things would bury the towns: only the big symbols, as the
    // web game's)
    if (!round && range > 3000 && m.size < 3.5f && m.shape != "plane") continue;
    const glm::vec3 c = rgb(m.colour);
    const float r = std::max(1.2f, m.size * s * 0.8f);
    if (m.size > 0.5f && m.shape == "footprint") {
      // Dewi: a big bare footprint, as the web game's (a sole, and four toes along its top), each piece
      // outlined in black (not on a square: the toes are lost on one)
      const float f = std::max(6.0f, r * 1.8f); // (larger than the rest: the toes need room to show)
      const float t = std::max(2.0f, f * 0.26f);
      for (int pass = 0; pass < 2; pass++) {
        const float o = pass == 0 ? 1.0f : 0.0f;
        const glm::vec3 col = pass == 0 ? glm::vec3(0) : c;
        text_->rect(px - f * 0.5f - o, py - f * 0.25f - o, f + 2 * o, f * 1.15f + 2 * o, col); // the sole
        for (int k = 0; k < 3; k++) // the toes, a row above it with gaps between, the middle one higher
          text_->rect(px - f * 0.5f + k * (f - t) * 0.5f - o, py - f * 0.25f - t - 3 - (k == 1 ? t * 0.5f : 0.0f) - o, t + 2 * o, t + 2 * o, col);
      }
    } else if (m.size > 0.5f) {
      drawMark(m.shape, px, py, r, c);
    }
    if (labels && !m.label.empty() && round) writeOutlined(m.label, px + r + 3, py + 4, 12 * s, glm::vec3(1), 0);
  }
}

void App::writeOutlined(const std::string& text, float x, float y, float size, glm::vec3 colour, float align) {
  const float o = std::max(1.0f, size * 0.09f);
  for (int dx = -1; dx <= 1; dx++)
    for (int dy = -1; dy <= 1; dy++)
      if (dx || dy) text_->write(text, x + dx * o, y + dy * o, size, glm::vec3(0), align, 0.85f);
  text_->write(text, x, y, size, colour, align);
}

bool App::roomFor(const glm::vec4& b) {
  for (const auto& t : taken_)
    if (b.x < t.z && b.z > t.x && b.y < t.w && b.w > t.y) return false;
  taken_.push_back(b);
  return true;
}

void App::drawPlaceNames(float cx, float cz, float range, float x0, float y0, float w, float h) {
  const float s = std::max(0.5f, float(screenH_) / 720.0f) * uiScale_, scale = w / range;
  taken_.clear();
  const float ax = x0 + w / 2 + (view_.x - cx) * scale, ay = y0 + h / 2 + (view_.z - cz) * scale;
  roomFor(glm::vec4(ax - 9 * s, ay - 10 * s, ax + 9 * s, ay + 10 * s));  // (your arrow kept clear)
  // the towns first, then the villages, then (closer in) the rest: the bigger win any argument over space. As the
  // web game's (src/world/districts.ts placeRank, placeReach, placeStyle): the land's own names (peaks, lakes,
  // rivers, woods) among the hamlets and localities, the farms closest in
  auto rank = [](const MapPlace& p) {
    const std::string& k = p.kind;
    if (k == "town" || k == "city") return 0;
    if (k == "village" || k == "aerodrome") return 1;
    if (k == "hamlet" || k == "peak" || k == "water" || k == "island" || k == "bay") return 2;
    if (k == "farm" || k == "isolated_dwelling") return 4;
    return 3;
  };
  auto reach = [](int k) { return k <= 1 ? 1e30f : k == 2 ? 8000.0f : k == 3 ? 4000.0f : 1500.0f; };
  auto colour = [](const MapPlace& p) {
    const std::string& k = p.kind;
    if (k == "town" || k == "city") return rgb(0xfff4c8);
    if (k == "peak") return rgb(0xf0d9a8);
    if (k == "water" || k == "river" || k == "bay") return rgb(0xa8d4ff);
    if (k == "wood") return rgb(0xbfe3a4);
    return rgb(0xf2f2f2);
  };
  // (only those on this piece of the map: sorting and measuring all six counties' names took 9 ms a frame)
  std::vector<std::pair<int, const MapPlace*>> order;
  for (const auto& p : places_) {
    const float px = x0 + w / 2 + (p.x - cx) * scale, py = y0 + h / 2 + (p.z - cz) * scale;
    if (px < x0 || px > x0 + w || py < y0 - 60 * s || py > y0 + h) continue;
    if (const int k = rank(p); range <= reach(k)) order.emplace_back(k, &p);
  }
  std::stable_sort(order.begin(), order.end(), [](const auto& a, const auto& b) { return a.first < b.first; });
  for (const auto& [k, p] : order) {
    const float px = x0 + w / 2 + (p->x - cx) * scale, py = y0 + h / 2 + (p->z - cz) * scale;
    const float size = (k == 0 ? 19 : k == 1 ? 16 : k == 4 ? 11 : 13) * s;
    const std::string label = (p->kind == "peak" ? std::string("\u25B2 ") : std::string()) + p->name;
    const float tw = text_->width(label, size);
    // over its spot, else (a town or village, on your arrow or a bigger name) just under it, then clear of your
    // arrow's box below (standing on the place itself: the airfield, a village's middle)
    for (const float y : {py, py + size + 6 * s, py + size + 14 * s}) {
      if (y - size < y0 || y + 4 > y0 + h || px - tw / 2 < x0 || px + tw / 2 > x0 + w) continue;
      if (!roomFor(glm::vec4(px - tw / 2 - 2, y - size, px + tw / 2 + 2, y + 4))) {
        if (k >= 2) break;
        continue;
      }
      writeOutlined(label, px, y, size, colour(*p), 0.5f);
      break;
    }
  }
}

void App::driftCrossing(Script::Crossing& c, float dt, float width) {
  // (the clouds' own speeds, from their sizes: src/region/crossing.ts cloudsAt)
  c.since += dt;
  for (size_t i = 0; i + 3 < c.clouds.size(); i += 4) {
    const float r = c.clouds[i + 2], span = width + 2 * r;
    float x = std::fmod(c.clouds[i] + r - c.dir * (80 + (r - 30) / 90 * 380) * dt, span);
    if (x < 0) x += span;
    c.clouds[i] = x - r;
  }
}

void App::drawCrossing(Text& text, const Script::Crossing& crossing, int width, int height, float uiScale) {
  // as the web game's (src/ui/crossingScene.ts): the game fading to black, then dusk over the clouds, your aircraft
  // heading the way you're going, the destination named
  const float w = float(width), h = float(height), s = std::max(1.0f, h / 720.0f) * uiScale;
  text.begin(width, height);
  text.rect(0, 0, w, h, glm::vec3(0), crossing.black);
  const float a = crossing.scene;
  if (a > 0) {
    // the sky, in bands from deep blue overhead to a warm glow low down
    // (the overlay's colours as the web canvas's, sRGB as they are: rgb() is the 3D shading's, made linear)
    auto srgb = [](uint32_t c) { return glm::vec3((c >> 16) & 255, (c >> 8) & 255, c & 255) / 255.0f; };
    const glm::vec3 stops[4] = {srgb(0x0b1530), srgb(0x3a3f6b), srgb(0xd9824a), srgb(0xf3c27a)};
    const float at[4] = {0, 0.55f, 0.75f, 1};
    const int bands = 48;
    for (int b = 0; b < bands; b++) {
      const float f = (b + 0.5f) / bands;
      int k = 0;
      while (k < 2 && f > at[k + 1]) k++;
      const glm::vec3 c = glm::mix(stops[k], stops[k + 1], (f - at[k]) / (at[k + 1] - at[k]));
      text.rect(0, h * b / bands, w, h / bands + 1, c, a);
    }
    // the clouds: each an ellipse as layered panels
    const float t = crossing.since;
    for (size_t i = 0; i + 3 < crossing.clouds.size(); i += 4) {
      const float cx = crossing.clouds[i], cy = crossing.clouds[i + 1] * h, r = crossing.clouds[i + 2], shade = crossing.clouds[i + 3];
      const glm::vec3 c = glm::vec3(235, 225, 230) / 255.0f * shade;
      // (an ellipse 1.6r by 0.45r, as slices across it)
      const int slices = 7;
      for (int k = 0; k < slices; k++) {
        const float v0 = -1 + 2.0f * k / slices, v1 = -1 + 2.0f * (k + 1) / slices, v = (v0 + v1) / 2;
        const float rw = 1.6f * r * std::sqrt(std::max(0.0f, 1 - v * v));
        text.rect(cx - rw, cy + v0 * 0.45f * r, 2 * rw, (v1 - v0) * 0.45f * r + 1, c, a * 0.85f);
      }
    }
    // your aircraft, small, rocking gently, nose the way you're going
    const float d = crossing.dir < 0 ? -1.0f : 1.0f;
    const float px = w / 2, py = h * 0.42f + std::sin(t * 1.3f) * 6 * s;
    const glm::vec3 dark = srgb(0x14161c);
    text.rect(px - 60 * s, py - 6 * s, 120 * s, 12 * s, dark, a);                                  // fuselage
    text.rect(px + d * -7 * s - 5 * s, py - 40 * s, 10 * s, 80 * s, dark, a);                      // the wings
    text.line(px + d * 60 * s, py, px + d * 78 * s, py, 8 * s, dark, a);                           // the nose
    text.line(px - d * 54 * s, py - 4 * s, px - d * 72 * s, py - 28 * s, 8 * s, dark, a);          // the fin
    const float size = 28 * s;
    for (const auto& [ox, oy] : {std::pair{-1.f, 0.f}, {1.f, 0.f}, {0.f, -1.f}, {0.f, 1.f}}) text.write(crossing.text, px + ox * 2 * s, h * 0.2f + oy * 2 * s, size, glm::vec3(0), 0.5f, a);
    text.write(crossing.text, px, h * 0.2f, size, glm::vec3(1), 0.5f, a);
  }
  text.end();
}

void App::drawWay(float cx, float cz, float range, float x0, float y0, float w, float h, bool round) {
  if (!way_.set) return;
  const float s = std::max(0.5f, float(screenH_) / 720.0f) * uiScale_ * (round ? 0.75f : 1.0f), scale = w / range;
  const float mx = x0 + w / 2, my = y0 + h / 2, r = w / 2 - 6 * s;
  auto px = [&](float x) { return mx + (x - cx) * scale; };
  auto py = [&](float z) { return my + (z - cz) * scale; };
  auto inside = [&](float x, float y) { return round ? std::hypot(x - mx, y - my) <= r : x >= x0 && y >= y0 && x <= x0 + w && y <= y0 + h; };
  // the way there, as GTA's: a bright line along the roads (each piece drawn where both its ends are on the map)
  const glm::vec3 route = rgb(0xd04ce8);
  for (int pass = 0; pass < 2; pass++)
    for (size_t i = 2; i + 1 < way_.route.size(); i += 2) {
      const float ax = px(way_.route[i - 2]), ay = py(way_.route[i - 1]), bx = px(way_.route[i]), by = py(way_.route[i + 1]);
      if (!inside(ax, ay) || !inside(bx, by)) continue;
      if (pass == 0) text_->line(ax, ay, bx, by, 6 * s, glm::vec3(0), 0.55f);
      else text_->line(ax, ay, bx, by, 4 * s, route);
    }
  // the flag: where it is, or on the corner map's rim in its direction
  float fx = px(way_.x), fy = py(way_.z);
  if (round && std::hypot(fx - mx, fy - my) > r) {
    const float d = std::hypot(fx - mx, fy - my);
    fx = mx + (fx - mx) / d * r;
    fy = my + (fy - my) / d * r;
  } else if (!round && !inside(fx, fy)) return;
  text_->rect(fx - 1.5f * s, fy - 16 * s, 3 * s, 16 * s, glm::vec3(0));
  text_->rect(fx + 1.5f * s, fy - 16 * s, 10 * s, 7 * s, route);
  text_->rect(fx - 3 * s, fy - 3 * s, 6 * s, 6 * s, route);
}

void App::drawRoadLabels(float cx, float cz, float range, float x0, float y0, float w, float h) {
  const float s = std::max(0.5f, float(screenH_) / 720.0f) * uiScale_;
  const float nameSize = 13 * s, shieldSize = 12 * s;
  // (the shared placing works in the map's own pixels: a square `w` across, so the height's the same scale)
  const float letter = text_->width("abcdefghijklmnopqrstuvwxyz", nameSize) / 26;
  for (const auto& l : script_->mapRoadLabels(cx, cz, range, w, letter)) {
    const float lx = x0 + l.px, ly = y0 + h / 2 + (l.py - w / 2);
    if (!l.shield.empty()) {
      const float tw = text_->width(l.text, shieldSize) + 8 * s, th = shieldSize + 4 * s;
      if (lx - tw / 2 < x0 || ly - th / 2 < y0 || lx + tw / 2 > x0 + w || ly + th / 2 > y0 + h) continue;
      if (!roomFor(glm::vec4(lx - tw / 2, ly - th / 2, lx + tw / 2, ly + th / 2))) continue;
      const bool green = l.shield == "green";
      text_->rect(lx - tw / 2 - 1, ly - th / 2 - 1, tw + 2, th + 2, green ? rgb(0xf4f4f0) : rgb(0x222222));
      text_->rect(lx - tw / 2, ly - th / 2, tw, th, green ? rgb(0x1f6b3a) : rgb(0xf4f4f0));
      text_->write(l.text, lx, ly + shieldSize * 0.35f, shieldSize, green ? rgb(0xffd84a) : rgb(0x111111), 0.5f);
      continue;
    }
    const float tw = text_->width(l.text, nameSize), th = nameSize;
    const float c = std::fabs(std::cos(l.angle)), sn = std::fabs(std::sin(l.angle));
    const float bw = (tw * c + th * sn) / 2, bh = (tw * sn + th * c) / 2;
    if (lx - bw < x0 || ly - bh < y0 || lx + bw > x0 + w || ly + bh > y0 + h) continue;
    if (!roomFor(glm::vec4(lx - bw, ly - bh, lx + bw, ly + bh))) continue;
    const float o = std::max(1.0f, s);
    for (int dx = -1; dx <= 1; dx++)
      for (int dy = -1; dy <= 1; dy++)
        if (dx || dy) text_->write(l.text, lx + dx * o, ly + dy * o, nameSize, glm::vec3(0), 0.5f, 0.75f, l.angle);
    text_->write(l.text, lx, ly, nameSize, rgb(0xfffbe6), 0.5f, 1, l.angle);
  }
}

void App::drawMarkNames(float cx, float cz, float range, float x0, float y0, float w, float h) {
  if (range >= 6000) return;  // (zoomed right out: the symbols alone)
  const float s = std::max(0.5f, float(screenH_) / 720.0f) * uiScale_, scale = w / range;
  for (const auto* list : {&marks_, &shopMarks_}) for (const auto& m : *list) {
    if (m.label.empty() || m.size <= 0.5f) continue;
    const float px = x0 + w / 2 + (m.x - cx) * scale, py = y0 + h / 2 + (m.z - cz) * scale;
    const float r = std::max(1.2f, m.size * s * 0.8f), size = 12 * s;
    // (where it is first: measuring the name of each of the whole map's 21,000 shops took 12 ms a frame)
    if (px + r + 3 > x0 + w || py - size < y0 || py + 4 > y0 + h || px < x0) continue;
    const float tw = text_->width(m.label, size);
    if (px + r + 3 + tw > x0 + w) continue;
    if (!roomFor(glm::vec4(px + r + 2, py - size + 4, px + r + 5 + tw, py + 6))) continue;
    writeOutlined(m.label, px + r + 3, py + 4, size, glm::vec3(1), 0);
  }
}

bool App::mapSearch(const PadInput& pad, int width, int height) {
  const float scale = height / 720.f * uiScale_;
  const float x = (width - pad.pointerX) / scale, y = pad.pointerY / scale - 12;
  const bool click = pad.click && x >= 30 && x < 364 && y >= 0;
  if (pad.findPlace || (click && y < 32)) {
    searchActive_ = true;
    dragFromX_ = -1;
    return true;
  }
  if (!searchActive_) return false;
  auto close = [&]() {
    matches_.clear();
    mapQuery_.clear();
    selectedMatch_ = 0;
    searchActive_ = false;
  };
  if (pad.b) { close(); return true; }
  if (pad.eraseLetter || !pad.searchText.empty()) {
    if (pad.eraseLetter && !mapQuery_.empty()) {
      size_t i = mapQuery_.size() - 1;
      while (i && (mapQuery_[i] & 0xc0) == 0x80) --i;
      mapQuery_.resize(i);
    }
    if (mapQuery_.size() + pad.searchText.size() <= 64) mapQuery_ += pad.searchText;
    matches_.clear();
    selectedMatch_ = 0;
    // (as the web game's foldName: no case, no accents, every apostrophe a plain one)
    auto fold = [](const std::string& name) {
      static const std::string latin =  // U+00C0 to U+00FF
          "AAAAAA\1CEEEEIIII\1NOOOOO\1\1UUUUY\1\1aaaaaa\1ceeeeiiii\1nooooo\1\1uuuuy\1y";
      std::string out;
      for (size_t i = 0; i < name.size(); ++i) {
        const auto c = static_cast<unsigned char>(name[i]);
        const auto next = i + 1 < name.size() ? static_cast<unsigned char>(name[i + 1]) : 0;
        if (c == 0xc3 && next >= 0x80 && latin[next - 0x80] != '\1') { out += char(std::tolower(latin[next - 0x80])); ++i; }
        else if (c == 0xc5 && next >= 0xb4 && next <= 0xb8) { out += next < 0xb6 ? 'w' : 'y'; ++i; }  // ŵ ŷ
        else if (c == 0xe2 && next == 0x80 && i + 2 < name.size() && (name[i + 2] == '\x98' || name[i + 2] == '\x99')) { out += '\''; i += 2; }
        else out += char(c < 0x80 ? std::tolower(c) : c);
      }
      return out;
    };
    const auto query = fold(mapQuery_);
    if (!query.empty()) {
      struct Hit { int rank; float distance; const MapPlace* place; };
      std::vector<Hit> hits;
      for (const auto* list : {&places_, &streets_}) for (const auto& p : *list) {
        const auto name = fold(p.name);
        const auto pos = name.find(query);
        if (pos == std::string::npos) continue;
        const int rank = name == query ? 0 : pos == 0 ? 1 : name[pos-1] == ' ' ? 2 : 3;
        hits.push_back({rank, std::hypot(p.x-view_.x, p.z-view_.z), &p});
      }
      const size_t count = std::min<size_t>(8, hits.size());
      std::partial_sort(hits.begin(), hits.begin()+count, hits.end(), [](const Hit& a, const Hit& b) {
        return a.rank != b.rank ? a.rank < b.rank : a.distance < b.distance;
      });
      for (size_t i=0; i<count; ++i) matches_.push_back(*hits[i].place);
    }
  }
  const int count = int(matches_.size());
  if (count) selectedMatch_ = (selectedMatch_ + count + int(pad.down) - int(pad.up)) % count;
  if (click) selectedMatch_ = int((y-32)/30);
  if ((pad.a || click) && selectedMatch_ >= 0 && selectedMatch_ < count) {
    bigX_ = matches_[selectedMatch_].x;
    bigZ_ = matches_[selectedMatch_].z;
    bigPanned_ = true;
    bigRange_ = 450;
    close();
  } else if (pad.click) close();
  return true;
}

void App::keyChanged() {
  mapKey_ = script_->mapKey();
  marks_ = script_->mapMarks();
  shopMarks_ = script_->shopMarks();
}

bool App::mapKeyInput(const PadInput& pad) {
  // the large map's key (src/ui/mapKey.ts): K or D-pad down opens it; up and down pick a kind of thing, A shows only
  // that, left and right go from one to the next, RB (U) has it on or off, B or K puts it away
  const bool was = mapKey_.at >= 0;
  auto went = [&pad](const char* k) { return std::find(pad.keysPressed.begin(), pad.keysPressed.end(), k) != pad.keysPressed.end(); };
  auto run = [this](const char* command, int row = -1) {
    script_->mapKeyDo(command, row);
    keyChanged();
    return true;
  };
  if (pad.mapKey) return run("toggle");
  if (pad.click && !pad.doubleClick && mapKey_.open && pad.pointerX >= keyX_ && pad.pointerX <= keyX_ + keyW_) {
    const int row = int(std::floor((pad.pointerY - keyY_) / keyRow_)) - 1;
    if (row >= 0 && row < int(mapKey_.rows.size())) return run(pad.pointerX < keyX_ + keyRow_ * 1.3f ? "tick" : "only", row);
  }
  if (!was) return pad.down && run("down");
  // (with no controller, D-pad up is M's: that still closes the map)
  if (went("lookUp") || (pad.up && !pad.keyboard)) return run("up");
  if (went("lookDown") || pad.down) return run("down");
  if (pad.b) return run("close");
  if (pad.a) return run("only");
  if (pad.rb) return run("tick");
  const int dir = int(pad.right || went("lookRight")) - int(pad.left || went("lookLeft"));
  if (!dir) return false;
  float x = view_.x, z = view_.z;
  if (script_->mapKeyNext(dir, x, z)) {
    bigX_ = x;
    bigZ_ = z;
    bigPanned_ = true;
  }
  keyChanged();
  return true;
}

void App::drawMapKey(float x0, float y0, float h, float s) {
  const auto& k = mapKey_;
  keyW_ = 250 * s;
  keyRow_ = std::min(21 * s, (h - 16 * s) / float(k.rows.size() + 1));
  keyX_ = x0 + 8 * s;
  keyY_ = y0 + 8 * s;
  const float u = keyRow_ / 21, size = 13 * u;
  text_->rect(keyX_, keyY_, keyW_, keyRow_ * float(k.rows.size() + 1), rgb(0x102421), 0.93f);
  text_->write(k.title, keyX_ + 10 * u, keyY_ + 15 * u, 14 * u, glm::vec3(1));
  for (size_t i = 0; i < k.rows.size(); ++i) {
    const auto& r = k.rows[i];
    const float y = keyY_ + keyRow_ * float(i + 1), mid = y + keyRow_ / 2;
    if (int(i) == k.at) text_->rect(keyX_, y, keyW_, keyRow_, rgb(0x356a58), 0.98f);
    text_->rect(keyX_ + 9 * u, mid - 5 * u, 10 * u, 10 * u, glm::vec3(1), r.on ? 0.9f : 0.25f);
    if (r.on) text_->rect(keyX_ + 11 * u, mid - 3 * u, 6 * u, 6 * u, rgb(0x1f7a55));
    if (!r.shape.empty()) drawMark(r.shape, keyX_ + 38 * u, mid, 4.6f * u, rgb(r.colour));
    const float left = r.shape.empty() ? 28 * u : 54 * u, room = keyW_ - left - 8 * u;
    text_->write(r.text, keyX_ + left, mid + 4.5f * u, size * std::min(1.f, room / std::max(1.f, text_->width(r.text, size))), glm::vec3(r.on ? 1.f : 0.6f));
  }
}

/** Where the large map looks: at you, or where it's been moved to, kept so that it stays on the map. */
glm::vec2 App::bigCentre() const {
  return map_->keptOn(bigPanned_ ? bigX_ : view_.x, bigPanned_ ? bigZ_ : view_.z, bigRange_, bigRange_ * bigMapHeight_ / std::max(1.0f, bigMapWidth_));
}

void App::drawBigMap(int width, int height) {
  // the large map, as the web game's: most of the screen, north up, with every marker and the places named
  const float s = height / 720.0f * uiScale_, pad = 30 * s;
  const float x0 = pad, y0 = pad + 24 * s, w = width - 2 * pad, h = height - 2 * pad - 24 * s;
  bigMapWidth_ = w;
  bigMapX0_ = x0;
  bigMapY0_ = y0;
  bigMapHeight_ = h;
  const float cx = bigCentre().x, cz = bigCentre().y;
  text_->begin(width, height);
  text_->rect(0, 0, float(width), float(height), glm::vec3(0), 0.6f);
  text_->end();
  map_->drawRect(width, height, x0, y0, w, h, false, cx, cz, bigRange_, view_.x, view_.z, view_.yaw);
  text_->begin(width, height);
  // the symbols, then the places named over them, then the symbols' own names where there's room
  drawWay(cx, cz, bigRange_, x0, y0, w, h, false);
  drawMarks(cx, cz, bigRange_, x0, y0, w, h, false, false, false);
  drawPlaceNames(cx, cz, bigRange_, x0, y0, w, h);
  drawRoadLabels(cx, cz, bigRange_, x0, y0, w, h);
  drawMarkNames(cx, cz, bigRange_, x0, y0, w, h);
  drawMarks(cx, cz, bigRange_, x0, y0, w, h, false, false, true);
  if (bigPanned_) {
    text_->rect(x0 + w / 2 - 8 * s, y0 + h / 2 - 1, 16 * s, 2, glm::vec3(1));
    text_->rect(x0 + w / 2 - 1, y0 + h / 2 - 8 * s, 2, 16 * s, glm::vec3(1));
  }
  if (mapKey_.open) drawMapKey(x0, y0, h, s);
  if (mapKey_.open && !mapKey_.found.empty()) {
    const float tw = text_->width(mapKey_.found, 19 * s);
    text_->rect(x0 + w / 2 - tw / 2 - 10 * s, y0 + h - 36 * s, tw + 20 * s, 28 * s, rgb(0x102421), 0.93f);
    writeOutlined(mapKey_.found, x0 + w / 2, y0 + h - 16 * s, 19 * s, glm::vec3(1), 0.5f);
  }
  const float left = width - 364*s;
  text_->rect(left, 12*s, 334*s, 32*s, rgb(0x102421), .96f);
  auto label = [&](std::string title, float y, float room) {
    const float size = 15*s;
    text_->write(title, left+10*s, y*s, size * std::min(1.f,room*s/std::max(1.f,text_->width(title,size))), glm::vec3(1));
  };
  label(searchActive_ ? mapQuery_ + "|" : "Search places and streets  ( / )", 34, 312);
  if (searchActive_ && !mapQuery_.empty()) {
    for (int i=0; i<std::max(1,int(matches_.size())); ++i) {
      const float y = 44 + i*30;
      text_->rect(left,y*s,334*s,30*s,rgb(i==selectedMatch_ ? 0x356a58 : 0x102421),.96f);
      if (matches_.empty()) { label("No matches", y+20, 312); break; }
      const auto& p = matches_[i];
      label(p.name,y+20,231);
      char distance[32];
      std::snprintf(distance,sizeof(distance),"%.1f km",std::hypot(p.x-view_.x,p.z-view_.z)/1000.);
      text_->write(distance,left+324*s,(y+20)*s,13*s,rgb(0xcee2dc),1.f);
    }
  }
  // (along the foot of the screen, clear of the stats box and the HUD)
  // (the keys and mouse named when they were used last, as the web game's; the controller's buttons otherwise)
  if (mapKey_.at >= 0)
    writeOutlined(keyboard_ ? "Key \xc2\xb7 up / down: pick \xc2\xb7 Space: only these, again for everything \xc2\xb7 left / right: next one \xc2\xb7 U: on or off \xc2\xb7 E: waypoint \xc2\xb7 G: go there \xc2\xb7 K: close the key"
                            : "Key \xc2\xb7 D-pad up / down: pick \xc2\xb7 A: only these, again for everything \xc2\xb7 left / right: next one \xc2\xb7 RB: on or off \xc2\xb7 Y: waypoint \xc2\xb7 X: go there \xc2\xb7 B: close the key",
                  width / 2.0f, height - 10 * s, 15 * s, glm::vec3(1), 0.5f);
  else writeOutlined(keyboard_ ? "Map · drag to move · scroll to zoom · K: key, find shops · double-click to go there · right-click or E: waypoint · Space: back to you · G: go to the middle · M: close"
                          : "Map · drag or left stick: move · LT/RT or D-pad left / right: zoom · D-pad down: key, find shops · Y: waypoint · A: back to you · X: go there · B: close",
                width / 2.0f, height - 10 * s, 15 * s, glm::vec3(1), 0.5f);
  text_->end();
}

void App::drawBoards(int width, int height) {
  // the departure boards on the platforms, as the web game's (a navy board, the station in amber, the next
  // three departures, on time in green, late or replaced in red): 2.4 m by 1.2 m, standing where each is and
  // facing across the line (each face the right way round), in the web board's 512 x 256 units
  (void)width;
  (void)height;
  const glm::vec3 eye(view_.camX, view_.camY, view_.camZ);
  for (const auto& b : boards_) {
    const glm::vec3 at(b.x, b.y, b.z);
    if (glm::length(eye - at) > 80) continue;  // too far off to read
    // its face toward you: the other side when you're behind it (both faces carry the board)
    float f = b.facing;
    if (glm::dot(eye - at, glm::vec3(std::sin(f), 0, std::cos(f))) < 0) f += glm::pi<float>();
    const glm::vec3 right(std::cos(f), 0, -std::sin(f)), down(0, -1, 0);
    const float u = 2.4f / 512;  // metres a unit
    glm::mat4 m(1);
    m[0] = glm::vec4(right * u, 0);
    m[1] = glm::vec4(down * u, 0);
    m[2] = glm::vec4(glm::vec3(std::sin(f), 0, std::cos(f)), 0);
    m[3] = glm::vec4(at - right * 1.2f + glm::vec3(0, 0.6f, 0), 1);  // its top left corner
    text_->beginPlane(viewProj_ * m);
    const glm::vec3 amber = rgb(0xffb000);
    text_->rect(0, 0, 512, 256, rgb(0x0b1a2e), 1);
    text_->write(b.name.substr(0, 24), 16, 40, 30, amber, 0);
    for (size_t i = 0; i < b.rows.size(); i++) {
      const auto& r = b.rows[i];
      text_->write(r.due + " " + r.to.substr(0, 16), 16, 96 + 56 * float(i), 24, amber, 0);
      text_->write(r.status, 16, 122 + 56 * float(i), 24, r.onTime ? rgb(0x7ee07a) : rgb(0xff6b4a), 0);
    }
    if (b.rows.empty()) text_->write("No more trains today", 16, 110, 24, amber, 0);
    text_->end();
  }
  // the shops' names over their doors (src/world/shopFronts.ts): 4 m by 0.5 m, flat on the wall, in the web sign's
  // 1024 x 128 units
  for (const auto& b : shopSigns_) {
    const glm::vec3 at(b.x, b.y, b.z), out(std::sin(b.facing), 0, std::cos(b.facing));
    if (glm::dot(eye - at, out) <= 0) continue;  // (behind it is the shop)
    const glm::vec3 right(std::cos(b.facing), 0, -std::sin(b.facing));
    const float u = 4.0f / 1024;  // metres a unit
    glm::mat4 m(1);
    m[0] = glm::vec4(right * u, 0);
    m[1] = glm::vec4(glm::vec3(0, -u, 0), 0);
    m[2] = glm::vec4(out, 0);
    const float wide = b.width / u;
    m[3] = glm::vec4(at - right * (b.width / 2) + glm::vec3(0, 0.5f, 0), 1);  // its top left corner
    text_->beginPlane(viewProj_ * m);
    text_->rect(0, 0, wide, 128, rgb(b.board), 1);
    text_->rect(0, 108, wide, 20, rgb(b.stripe), 1);
    float size = 72;
    while (size > 16 && text_->width(b.name, size) > wide - 44) size -= 4;
    text_->write(b.name, wide / 2, 56 + size * 0.35f, size, rgb(b.ink), 0.5f);
    text_->end();
  }
}

namespace {
constexpr float CHAT_STAYS = 10;  // seconds a line's left on the screen, the chat closed (ui/console.ts STAYS)
constexpr int CHAT_RECENT = 12;   // and how many rows of them

std::vector<std::string> linesOf(const std::string& text) {
  std::vector<std::string> out(1);
  for (char c : text)
    if (c == '\n') out.emplace_back();
    else out.back() += c;
  return out;
}

/** `text` in rows no wider than `width`: broken at its spaces, or in the middle of a word that's wider than a row by itself. */
std::vector<std::string> wrapped(const Text& font, const std::string& text, float size, float width) {
  std::vector<std::string> rows;
  std::string row;
  size_t at = 0;
  while (at < text.size()) {
    // the next word, and the spaces before it
    size_t end = at;
    while (end < text.size() && text[end] == ' ') end++;
    while (end < text.size() && text[end] != ' ') end++;
    std::string word = text.substr(at, end - at);
    at = end;
    if (font.width(row + word, size) <= width) {
      row += word;
      continue;
    }
    if (!row.empty()) {
      rows.push_back(row);
      row.clear();
      word.erase(0, std::min(word.find_first_not_of(' '), word.size()));
    }
    while (font.width(word, size) > width) {
      size_t n = 0;
      for (;;) {
        size_t next = n + 1;
        while (next < word.size() && (static_cast<unsigned char>(word[next]) & 0xc0) == 0x80) next++;
        if (n && font.width(word.substr(0, next), size) > width) break;
        n = next;
        if (n >= word.size()) break;
      }
      rows.push_back(word.substr(0, n));
      word.erase(0, n);
    }
    row = word;
  }
  if (!row.empty() || rows.empty()) rows.push_back(row);
  return rows;
}
}  // namespace

void App::say(const std::string& text, const glm::vec3& colour) {
  for (const auto& l : linesOf(text)) chatLog_.push_back({l, colour});
  if (chatLog_.size() > 500) chatLog_.erase(chatLog_.begin(), chatLog_.end() - 500);
}

void App::chatTab(bool back) {
  chat.line = script_->chatTab(chat.line, back);
  chat.caret = chat.line.size();
  chatOffers_ = linesOf(script_->chatOffers(chat.line));
}

void App::chatTyped() {
  script_->chatTyping();
  chatOffers_ = linesOf(script_->chatOffers(chat.line));
}

void App::drawChat(int width, int height, float s) {
  // bottom left, as the web game's (ui/console.ts): open, all of it, to scroll back through; closed, the last of it a while
  const float fs = 14 * s, line = 19 * s, left = 10 * s, pad = 8 * s, w = chat.open ? std::min(width * 0.62f, 860 * s) : std::min(width * 0.36f, 620 * s); // (shut, clear of the instruments)
  if (chatWidth_ != w) {
    chatWidth_ = w;
    for (auto& l : chatLog_) l.rows.clear();
  }
  std::vector<std::pair<const std::string*, const ChatLine*>> rows;
  for (auto& l : chatLog_) {
    if (l.rows.empty()) l.rows = wrapped(*text_, l.text, fs, w - 2 * pad);
    if (!chat.open && l.age > CHAT_STAYS) continue;
    for (const auto& r : l.rows) rows.push_back({&r, &l});
  }
  const float entry = chat.open ? 32 * s : 0, foot = height - 10 * s - entry - (chat.open ? 4 * s : 0);
  const int fit = chat.open ? std::max(4, int((foot - height * 0.32f) / line)) : CHAT_RECENT;
  chat.scroll = std::clamp(chat.scroll, 0, std::max(0, int(rows.size()) - fit));
  const int last = int(rows.size()) - (chat.open ? chat.scroll : 0), first = std::max(0, last - fit);
  if (last > first) {
    const float h = line * float(last - first) + 8 * s;
    float shown = chat.open ? 1.0f : 0.0f;  // (going out as the newest of it does)
    for (int k = first; k < last; k++) shown = std::max(shown, std::min(1.0f, CHAT_STAYS - rows[size_t(k)].second->age));
    text_->rect(left, foot - h, w, h, glm::vec3(0), (chat.open ? 0.62f : 0.42f) * shown);
    for (int k = first; k < last; k++) {
      const auto& [text, from] = rows[size_t(k)];
      const float a = chat.open ? 1.0f : std::clamp(CHAT_STAYS - from->age, 0.0f, 1.0f);
      text_->write(*text, left + pad, foot - 4 * s - line * float(last - 1 - k) - 5 * s, fs, from->colour, 0, a);
    }
    if (chat.open && int(rows.size()) > fit) {
      // how far back you are
      const float part = float(fit) / float(rows.size()), bar = h * part, at = (h - bar) * float(first) / float(std::max(1, int(rows.size()) - fit));
      text_->rect(left + w - 4 * s, foot - h + at, 3 * s, bar, glm::vec3(1), 0.45f);
    }
  }
  if (!chat.open) return;
  const float y = height - 10 * s;
  text_->rect(left, y - entry, w, entry, glm::vec3(0), 0.7f);
  if (chat.line.empty()) text_->write("Say something, or / for a command (Tab finishes it)", left + pad, y - 11 * s, fs, glm::vec3(0.6f));
  // (a line longer than the box: slid along to keep the caret in it)
  size_t from = 0;
  while (from < chat.caret && text_->width(chat.line.substr(from, chat.caret - from), fs) > w - 3 * pad) {
    from++;
    while (from < chat.line.size() && (static_cast<unsigned char>(chat.line[from]) & 0xc0) == 0x80) from++;
  }
  size_t to = chat.line.size();
  while (to > from && text_->width(chat.line.substr(from, to - from), fs) > w - 2 * pad) {
    to--;
    while (to > from && (static_cast<unsigned char>(chat.line[to]) & 0xc0) == 0x80) to--;
  }
  text_->write(chat.line.substr(from, to - from), left + pad, y - 11 * s, fs);
  const float caretX = left + pad + text_->width(chat.line.substr(from, chat.caret - from), fs);
  if (std::fmod(caretBlink_, 1.0f) < 0.6f) text_->rect(caretX, y - 25 * s, 1.5f * s, 18 * s, glm::vec3(1), 0.9f);
  // what the word could be finished as, over it, the one Tab has put in lit
  if (chatOffers_.size() > 2 || (chatOffers_.size() == 2 && !chatOffers_[1].empty())) {
    const int at = std::atoi(chatOffers_[0].c_str());
    std::vector<std::string> list(chatOffers_.begin() + 2, chatOffers_.end());
    const std::vector<std::string> note = chatOffers_[1].empty() ? std::vector<std::string>{} : wrapped(*text_, chatOffers_[1], fs, w - 4 * pad);
    float ow = 0;
    for (const auto& l : list) ow = std::max(ow, text_->width(l, fs));
    for (const auto& l : note) ow = std::max(ow, text_->width(l, fs));
    const float h = line * float(list.size() + note.size()) + 8 * s, ox = left + 18 * s, oy = y - entry - 6 * s - h;
    text_->rect(ox, oy, ow + 2 * pad, h, glm::vec3(0.02f), 0.93f);
    float ty = oy + 4 * s + fs;
    for (size_t k = 0; k < list.size(); k++, ty += line) text_->write(list[k], ox + pad, ty, fs, int(k) == at ? rgb(0xffe25c) : glm::vec3(0.8f));
    for (const auto& l : note) text_->write(l, ox + pad, ty, fs, glm::vec3(0.55f)), ty += line;
  }
}

void App::submitLine(const std::string& line) {
  const auto start = line.find_first_not_of(" \t");
  if (start == std::string::npos) return;
  if (line[start] == '/') runConsole(line.substr(start));
  else {
    say("You: " + line.substr(start), glm::vec3(1));
    if (mail_) script_->sayToAll(line.substr(start));
  }
}

/** Word to and from the others' games, whatever this one's doing (you're still there with the menu up). */
void App::runConsole(const std::string& line) {
  const std::string said = script_->command(line);
  std::printf("console: %s\n", line.c_str());
  if (line == "/clear" || line == "clear") return chatLog_.clear();
  say(line, rgb(0x7fd4ff));
  if (!said.empty())
    for (const auto& l : linesOf(said)) say(l, l[0] == '!' ? rgb(0xff8a7a) : glm::vec3(1));  // (! in red: it went wrong)
}

void App::drawPerf(int width, int height) {
  // the stats box, top left, as the web game's: frames a second, frame time, triangles and draws, and the
  // CPU time of each part of the frame (the GPU's shows in the frame time beyond them)
  if (perfText_.empty() || !debugInfo_) return;
  const float s = height / 720.0f * uiScale_, fs = 11 * s, line = 15 * s;
  text_->begin(width, height);
  std::vector<std::string> lines = linesOf(perfText_);
  // and where you are, in the world's metres (x east, y up, z south), every frame
  char at[96];
  std::snprintf(at, sizeof at, "x %.1f  y %.1f  z %.1f", view_.x, view_.y, view_.z);
  lines.push_back(at);
  float w = 0;
  for (const auto& l : lines) w = std::max(w, text_->width(l, fs) + 16 * s);
  // (under the bar across the top, where there's no room beside it)
  const float x = 8 * s, y = x + w > statusTop_.x - 4 * s ? statusTop_.y + 6 * s : 8 * s;
  text_->rect(x, y, w, float(lines.size()) * line + 9 * s, glm::vec3(0.04f, 0.055f, 0.07f), 0.66f);
  for (size_t i = 0; i < lines.size(); i++)
    text_->write(lines[i], x + 8 * s, y + 5 * s + fs + float(i) * line, fs, i == 0 || i + 1 == lines.size() ? glm::vec3(1) : glm::vec3(0.78f));
  text_->end();
}
