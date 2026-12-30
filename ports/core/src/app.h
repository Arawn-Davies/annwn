// The game, for every native port. The world is the web game's own, baked on the computer
// (ports/core/js/bake.ts) and streamed here from the card (pack.*); the rules (walking, the camera, the
// sky, the place names) are the web game's own, run from the logic bundle. This draws them and the HUD.
// A port's shell (ports/sdl/) gives it a GL context, the controller and the time, and calls frame().
#pragma once

#include <map>
#include <set>
#include <chrono>
#include <functional>
#include <future>
#include <memory>
#include <string>
#include <unordered_map>
#include <vector>

#include <glm/glm.hpp>

#include "gputime.h"
#include "apart.h"
#include "geometry.h"
#include "map.h"
#include "pack.h"
#include "plants.h"
#include "postfx.h"
#include "render.h"
#include "body.h"
#include "script.h"
#include "underfoot.h"
#include "underpass.h"
#include "text.h"
#include "throng.h"
#include "threads.h"
#include "together.h"

struct AppConfig {
  std::string worldDir;     // the baked world (pack.json, pack.bin, floor.bin) and places.json, ending in '/'
  std::string logicSource;  // the logic bundle's text
  /** The server to play with others on (its address, ending in '/', and your key), or empty. */
  std::string serverUrl, serverKey;
  std::string installedWorlds;
  /** Make the clothes of the people you pass on a thread of their own (tailor.h). */
  bool tailor = false;
  Script::Crossing flight;  // arriving out of the flight between regions, as the host last drew it (scene 0: not)
  std::string region;       // the region played (its pack's id: the logic's ?region=); empty: the default
  std::string fontFile;     // a TrueType font for the HUD
  std::string goodsFile;    // what the shops' goods are printed with
  std::string lang = "en";
  float startX = NAN, startZ = NAN;  // where a new game starts (not given: the region's)
  float startYaw = NAN;              // facing (radians), if given
  float startMinutes = -1;           // the time of day to start at (-1: mid-morning)
  bool straightIn = false;           // into the game at once, not to the title (pictures, the bench, --at)
  /** Where the game, the settings and God Mode are kept, ending in '/' (empty: nothing kept, as in shots). */
  std::string saveDir;
  bool langGiven = false;
  /** Asks for a line of text (the Switch's own keyboard): what was typed, or empty. */
  std::function<std::string(const std::string& header)> askText;
  /** Console lines run once the game's up (for testing on the desktop: --command). */
  std::vector<std::string> commands;
  /** Told every frame what should be sounding: `count` voices (mixer.h), for the shell's audio. */
  std::function<void(const float* voices, size_t count)> playVoices;            // --lang given: it, not the one kept
  /** Told how far the start has got (0 to 1) and the splash's line, to show it: the shell redraws the splash. */
  std::function<void(float, const std::string&)> progress;
};

class App {
 public:
  explicit App(const AppConfig& cfg);
  ~App();
  void frame(const PadInput& pad, float dt, int width, int height);
  /** The display's refresh rate (Hz): a frame each refresh is on time, however slow the display. */
  /** How many frames a second it's held to (pace.h; the player's setting, and only ERYRI's): nought, no limit. */
  int fpsLimit() const { return eryriOn_ ? fpsLimit_ : 0; }
  /** Whether you're in a world with others: it goes on, and you in it, whatever you're doing. */
  bool carriesOn() { return script_->carriesOn(); }
  void setRefresh(int hz) { frameBudget_ = 1.f / float(std::clamp(hz, 30, 60)); }
  /** Whether the pause menu is up (the desktops leave the mouse free while it is). */
  void submitLine(const std::string& line);
  /** Something said to you, in the chat. */
  void tell(const std::string& text) { say(text, glm::vec3(1)); }
  /** The chat, open: the line being typed and where in it the caret is (bytes), and how many lines it's scrolled back. */
  struct Chat {
    bool open = false;
    std::string line;
    size_t caret = 0;
    int scroll = 0;
  } chat;
  /** Tab in the chat (`back`: with Shift): its line finished, the next that fits each time. */
  void chatTab(bool back);
  /** The chat's line changed some other way: what fits it is worked out again. */
  void chatTyped();
  bool menuOpen() const { return menu_.open; }
  /** The large map's up: the mouse is free on it (its pointer drags it round, its wheel zooms). */
  bool searchingMap() const { return bigOpen_ && searchActive_; }
  bool bigMapOpen() const { return bigOpen_; }
  /** The desktops' keyboard and mouse map, from the rules (JSON). */
  std::string keymap();
  /** Put the view at a reference view (the bench's): there, facing `yaw`, at `time` (HH:MM) in `weather`. */
  void benchView(float x, float z, float yaw, const std::string& time, const std::string& weather);
  const View& view() const { return view_; }
  const Sky& sky() const { return sky_; }
  /** The ground round the start is read before play, so the world is always ready. */
  bool worldReady() const { return true; }
  /** Quit Game was chosen in the menu. */
  bool quit() const { return menu_.quit || !menu_.restart.empty() || !travelTo_.empty(); }
  /** Flown past this region's edge: the region to go to (the host starts it, what you carry left for it in the
   * save folder's travel.json); empty otherwise. */
  const std::string& restart() const { return menu_.restart; }
  const std::string& travelTo() const { return travelTo_; }
  /** The flight between regions as it stands (none: scene 0), its clouds moved on `dt` seconds, and drawn: the host
   * keeps it up while the other region loads, and that one's App comes down out of it (AppConfig's flight). */
  const Script::Crossing& crossing() const { return crossing_; }
  static void driftCrossing(Script::Crossing& c, float dt, float width);
  static void drawCrossing(Text& text, const Script::Crossing& crossing, int width, int height, float uiScale = 1.0f);

 private:
  struct Drawn {
    Mesh mesh;
    Instanced instanced;
    Mesh farMesh;          // trees: a cheap shape for far off
    Instanced farInstanced;
    std::unique_ptr<Grove> grove;  // ERYRI: its trees or its bushes, in leaf near you (plants.h)
  };
  struct Unit {
    enum State { Out, Loading, In } state = Out;
    bool shown = false;
    std::vector<Drawn> drawn;  // one per mesh, in the pack's order
  };
  void upload(LoadedUnit& u);
  void stream(float x, float z, float dt);
  std::vector<glm::vec3> railProfile_;
  /** Where the map has a structure that isn't there (world/notStructures.ts): x and z from, x and z to. */
  std::vector<glm::vec4> notStructures_;
  /** The roads that go under a junction (underpass.h): opened as each tile comes in. */
  std::vector<Underpass> underpasses_;
  /** The light in each (world/underLight.ts underNumbers). */
  std::vector<std::array<float, 12>> underLights_;
  float cutBed(float x, float z, float terrain) const;
  /** The tiles with ground under a bridge: their roads laid on it as they come in (underfoot.h layUnderBridges). */
  std::set<std::pair<int, int>> bridged_;
  /** Where the ground is grassy, by the colours it's drawn in: a square of 2 m to a bit, a tile to an entry. */
  std::map<std::pair<int, int>, std::vector<bool>> grassy_;
  bool grassy(float x, float z) const;
  /** Where it's farmland or meadow (cover.h), the same way: for the sheep. */
  std::map<std::pair<int, int>, std::vector<bool>> fields_;
  /** Whether (x, z) is a field: 1, 0, or -1 where the ground's not in yet at its finest. */
  int field(float x, float z) const;
  std::set<std::pair<int, int>> piersInRoads_;  // (by half metre)
  float floorAt(float x, float z) const;
  /** A world in sectors: hold those round (x, z) (read the new ones, let the far ones go, and the script merges them). */
  void holdSectors(float x, float z, bool now);
  struct SectorData {
    std::vector<std::pair<int, int>> tiles;
    std::vector<uint16_t> heights;
    std::vector<uint8_t> solids;
    std::string decks, roads, buildings;
    Pack::Place at;
    std::vector<std::pair<int, int>> bridged;  // its tiles with ground under a bridge (under.bin)
    std::vector<glm::vec2> piers;                // the bridges' piers that stand in a road, to be left out
  };
  static SectorData readSector(std::string dir, Pack::Place at);
  /** The worlds the map's made of (the folder's own, then joined.json's), and which each sector is from. */
  std::vector<Pack::Place> worlds_;
  std::string skinsDir_;  // whose folder the building scans are read from
  std::unordered_map<std::string, std::pair<int, std::string>> sectorFrom_;  // (its world, and its key there)
  SectorData sectorAt(const std::string& key);
  /** Where a sector's files are, and where its world stands. */
  std::pair<std::string, Pack::Place> placeOfSector(const std::string& key) const;
  /** What's read in before play from (x, z): what's always there, and the scenery round it. */
  std::vector<int> startUnits(float x, float z, float distance) const;
  /** A whole-map file of the map's worlds, as one. */
  std::string joinedText(const std::string& kind);
  void adoptSector(const std::string& key, SectorData data);
  std::future<SectorData> sectorRead_;
  Worker sectorReader_;
  std::vector<std::string> waitingSectors_;
  std::string readingKey_;
  void pumpSector();
  /** Whether a unit is read in and let go by how far you are from it (else it's there from the start). */
  static bool byDistance(const PackUnit& u);
  /** The sectors read indexed for up to `ms` (0: all), and the held sectors laid out again once they're done. */
  void relayerIfReady(double ms);
 public:
  /** What's held just now, MB: the script's heap, the GPU's buffers, the 2 m floor (the bench prints it). */
  std::string memoryReport() const;
 private:
  static constexpr double SECTOR_WORK_MS = 4;
  void hud(int width, int height);
  void drawMenu(int width, int height);
  void drawMark(const std::string& shape, float x, float y, float r, glm::vec3 colour);
  void drawMarks(float cx, float cz, float range, float x0, float y0, float w, float h, bool round, bool labels, bool sought = false);
  /** The places named on the large map, as the web game's: the towns and villages always, the rest closer in,
   * none over another, outlined to read over anything. */
  void drawPlaceNames(float cx, float cz, float range, float x0, float y0, float w, float h);
  /** The way to the waypoint and its flag (on the round corner map, pinned to the rim when off it). */
  void drawWay(float cx, float cz, float range, float x0, float y0, float w, float h, bool round);
  /** The roads' names along them and their numbers' shields (src/ui/roadLabels.ts), where there's room. */
  void drawRoadLabels(float cx, float cz, float range, float x0, float y0, float w, float h);
  /** The markers' names on the large map, after the places', wherever there's room (none over another). */
  void drawMarkNames(float cx, float cz, float range, float x0, float y0, float w, float h);
  std::vector<glm::vec4> taken_;  // (the large map's names: each one's box, so none is drawn over another)
  bool roomFor(const glm::vec4& box);
  /** Text with a dark edge round it, to read over the map at any zoom. */
  void writeOutlined(const std::string& text, float x, float y, float size, glm::vec3 colour, float align);
  struct MapPlace {
    std::string name, kind;
    float x, z;
  };
  std::vector<MapPlace> places_;  // (places.json: the map's names)
  std::vector<MapPlace> streets_, matches_;
  std::string mapQuery_;
  bool searchActive_ = false;
  int selectedMatch_ = 0;
  bool mapSearch(const PadInput& pad, int width, int height);
  void drawBigMap(int width, int height);
  glm::vec2 bigCentre() const;
  void drawBoards(int width, int height);
  void drawPerf(int width, int height);
  void drawStatus(const HudView& h, int width, float s);
  void drawPlayers(const HudView& h, int width, float s);

  std::unique_ptr<Pack> pack_;
  Underfoot underfoot_;  // the roads and pavements being drawn, to stand on
  Apart rules_;
  Held<Script> script_{rules_};
  /** A frame of the rules: what they're told, and all they say of it. On a console it's worked out on a core of its own while
   * the one before it is drawn (apart.h); elsewhere there and then. */
  struct Turn {
    PadInput in;
    float dt = 0, hudDt = 0;
    bool steps = false;  // the game goes on (else it's stood still behind the menu, or waiting for the ground)
    bool live = false;   // with the menu up
    bool scene = false;  // it's the world that's to be drawn, not the title or the fitting room
    bool away = false, menuOpen = false, bigMap = false, leaving = false, sounds = false, online = false, heard = false;
    bool saves = false, wantsBoards = false, wantsMarks = false, wantsShops = false, tellsMenu = false;
    net::Reply reply;  // the others' server's
    // and what they say
    View view;
    Sky sky;
    MenuView menu;
    std::string travel, word;
    std::vector<std::pair<std::string, unsigned>> lines;
    std::vector<Script::Board> boards;
    std::vector<Script::ShopSign> shopSigns;
    std::vector<Script::Mark> marks, shopMarks;
    Script::Way way;
    std::vector<Script::Instances> town;
    std::vector<float> voices, room;
    float cut[7] = {}, turf[4] = {0, -1e4f, 0, 24};
    bool cuts = false;
    std::vector<Script::MoverShape> added;
    std::vector<Script::MoverDraw> draws;
    std::vector<int> gone;
    std::vector<Script::MoverSkin> skins;
    Script::ThrongFrame crowd;
    people::Crowd people;
    HudView hud;
    size_t cleanUpAt = 0;
    double stepMs = 0, otherMs = 0, townMs = 0, soundMs = 0, shownMs = 0;
  };
  Turn told_, coming_;  // what's being drawn, and what's being worked out
  bool apart_ = false, due_ = false;
  Turn turnFor(const PadInput& in, float dt, bool steps, bool live, bool scene, bool away);
  /** The rules' part of it: the step, the town, the sound, the others; and what's to be seen from there. */
  void turnOn(Turn& t);
  void turnShown(Turn& t, const View& from);
  /** What they've said, taken up; and the shapes and the poses among it, sent to the card. */
  void hear(Turn& t);
  void takeMovers(Turn& t);
  std::pair<int, float> waterWindow_{0, 0.f}, wasteWindow_{0, 0.f};  // (waterLook.ts, wasteLook.ts: squares across, and how big)
  std::vector<glm::vec4> castlesToLight_;  // first drawn this frame: the rules told before their next turn
  std::unique_ptr<Renderer> renderer_;
  std::unique_ptr<Skins> skins_, eryriSkins_;  // the buildings' scans, at 512 and (ERYRI, full textures) 1024
  std::unique_ptr<Looks> looks_;  // what the surfaces are made of (photos, details), where drawn
  // ERYRI (docs/eryri.md): its looks (the scans, at the texture quality chosen) while it's the renderer
  std::unique_ptr<Looks> eryriLooks_;
  bool eryriOn_ = false;
  bool waitForGround(float dt);
  bool stepped_ = false;    // the rules have run, so there's a place you are
  float waiting_ = 0;       // seconds it's stood still for the ground
  float jumpedFor_ = -1;    // since the ground came in after a jump, seconds (under 0: no jump)
  float serverAway_ = 0;     // seconds the map's server hasn't answered
  bool videoWaits_ = false;  // ERYRI's chosen, and its photographs aren't here yet
  Plants plants_;
  float leafScale_ = 1;  // how far the leaves are drawn, times the usual: less when frames run long
  int eryriTextures_ = 0;
  /** The renderer as the menu has it now (Script::nativeVideo): ERYRI's scans and shaders, or Classic's; ERYRI
   * that can't start (a scan that won't load, a shader that won't compile) back to Classic, and the menu told. */
  void applyVideo();
  int lookOf(const PackMesh& pm) const;
  std::unique_ptr<Text> text_;
  std::unique_ptr<MapView> map_;
  PostFX post_;
  float titleAge_ = -1;  // how long the title's been up (-1: it isn't), and its sky
  Sky titleSky_;
  void drawTitle(int width, int height);
  std::vector<Unit> units_;
  // the world held by sector (sectors.json): its folder, each held sector's tiles (its floor), and when last looked
  std::string worldDir_;
  std::string saveDir_;           // (travel.json kept there between regions)
  std::string travelGoing_;       // the region you're flying to, while its name shows
  float travelClock_ = 0;         // how long it's shown
  std::string travelTo_;          // set once it's shown: time to go
  float fade_ = 0;                // the screen faded to black (0 to 1): in from black as you arrive
  Script::Crossing crossing_;     // the flight between regions, as you leave (src/region/crossing.ts)
  int screenW_ = 1280;
  bool sectored_ = false;
  std::unordered_map<std::string, std::vector<std::pair<int, int>>> sectorTiles_;
  float sinceSectors_ = 0;
  float detailPressure_ = 0;
  float frameBudget_ = 1.f / 60;  // (setRefresh)
  float busy_ = 0;  // (the last frame's own work, in seconds: not the wait for the screen)
  float flightLod_ = 0, streamedLod_ = 0;
  // In pack order. Recompute the candidate list after moving through its
  // margin. A far terrain range must not force a county-wide sort per frame.
  struct Reach { float x, z, range; int id; enum Kind : int { Near, Wide, Blocks, Ground, Horizon } kind; };
  Script::FarReach farReach_;  // (Options, "Draw everything in view": src/ui/nativeVideo.ts)
  float reachOf(const Reach& r) const {
    if (r.kind == Reach::Horizon) return r.range;
    return r.range * renderDistance_ * (r.kind == Reach::Wide ? farReach_.wide : r.kind == Reach::Blocks ? farReach_.blocks : 1.f);
  }
  float renderDistance_ = 1.f;
  std::vector<Reach> distances_, candidates_;
  float candidatesX_ = 0, candidatesZ_ = 0, streamedX_ = 0, streamedZ_ = 0;
  bool haveCandidates_ = false;
  std::vector<int> activeUnits_;
  std::vector<int> hiddenStandIns_;
  std::vector<int> fixedUnits_;  // the units there from the start (not by distance), in the pack's order
  std::vector<int> drawOrder_;   // this frame's: those and the stream's active ones, merged
  Mesh sea_;
  std::unordered_map<int, Mesh> moverShapes_;     // your figure's and your car's pieces, by id
  std::unordered_map<int, Instanced> movers_;     // and where each is this frame
  std::unordered_map<int, int> bodies_;           // how many bones each of the bodies among them has
  Throng throng_;                                 // the crowd
  Poses poses_;                                   // and where they are
  std::vector<Mesh> townShapes_;  // the people's body parts and the cars' pieces
  std::vector<Instanced> town_;   // and everyone and everything near, a shape at a time
  float seaLevel_ = 0;
  std::chrono::steady_clock::time_point started_ = std::chrono::steady_clock::now();  // the water's clock
  std::set<std::pair<int, int>> castlesSeen_;  // whose floodlights are placed (by their corner)
  bool groundFilled_ = false;  // the water's ground window, and where it was filled round
  glm::vec2 groundAt_{0};
  bool wasteFilled_ = false;  // and the finer one's, for the rubble
  glm::vec2 wasteAt_{0};
  View view_;
  Sky sky_;
  MenuView menu_;
  bool uiRT_ = false, uiLT_ = false;
  float menuScroll_ = 0;  // in 720p layout units
  float menuLimit_ = 0;   // how far the page scrolls (0: all of it shows)
  float menuClicks_ = 0;  // the wheel, short of a row, on a page that all shows
  bool revealFocus_ = true;
  std::string scrollPage_;
  int focusAbove_ = -1, focusBelow_ = -1, menuColumn_ = 0;
  // the large map's key (K, or D-pad down on it), where it's drawn, and the whole map's shops
  bool mapKeyInput(const PadInput& pad);
  void keyChanged();
  void drawMapKey(float x0, float y0, float h, float s);
  Script::MapKey mapKey_;
  std::vector<Script::Mark> shopMarks_;
  float shopsAge_ = 0, keyX_ = 0, keyY_ = 0, keyW_ = 0, keyRow_ = 1;
  std::vector<Script::Mark> marks_;  // the maps' markers, refreshed a few times a second
  Script::Way way_;                  // the waypoint and the way there (src/ui/waypoint.ts), with the markers
  float marksAge_ = 1;
  std::vector<Script::ShopSign> shopSigns_;  // the shops' names over their doors, those near you, with them
  std::vector<Script::Board> boards_;  // the departure boards near you, refreshed each second
  float boardsAge_ = 1;
  glm::mat4 viewProj_{1};
  float saveAge_ = 0;
  float lightning_ = 0;
  // the stats box, as the web game's (top left): frames a second, and where each frame's time goes (ms)
  struct Perf {
    double step = 0, town = 0, other = 0, world = 0, movers = 0, hud = 0, frame = 0, waited = 0, busy = 0;
    long draws = 0, triangles = 0;
    int n = 0;
  } perf_;
  std::string perfText_;
  GpuTime gpu_;
  std::unordered_set<int> lightened_;  // (a console's: the parts of people sent to its card with fewer triangles)
  std::vector<std::pair<int, int>> inView_;  // (the parts to draw of the ground that's being drawn)
  glm::ivec2 drawnAt_{0};  // the size the world was drawn at
  int uploads_ = 0;        // units uploaded this frame
  std::chrono::steady_clock::time_point jumped_{};  // when much of the world round you was last found missing (a jump)
  int missing_ = 0;        // units in range not read in yet
  int missingNear_ = 0;    // units round you not read in yet
  bool nearIn_ = false;    // and whether what's nearest has come in since
  double uploadMs_ = 0;    // and what it cost
  double sectorMs_ = 0;    // the squares of the map taken in and indexed this frame, for the hitch log
  size_t cleanUpDueAt_ = 0;  // (the script's heap clean-up, seen to have happened when this moves)
  int moversAdded_ = 0;        // and how many shapes were new
  double moversFormMs_ = 0;    // making those
  int moversListed_ = 0, moversDrawn_ = 0, moversSent_ = 0;  // how many shapes there were to draw, were in view, and had moved
  int moversBent_ = 0;         // the bodies that moved
  double moversBendMs_ = 0;    // bending them
  float perfAge_ = 0;  // seconds of lightning's flash left
  std::function<std::string(const std::string&)> askText_;
  std::function<void(const float*, size_t)> playVoices_;
  std::vector<std::string> pendingCommands_;
  std::unique_ptr<Mail> mail_;  // to and from the others' games, if there's a server
  bool toldMenu_ = false;  // the menu's been read again since there was a server
  /** Everything said in the chat and by its commands, oldest first: `age`, seconds since; and it wrapped to `wrapped_` px. */
  struct ChatLine {
    std::string text;
    glm::vec3 colour;
    float age = 0;
    std::vector<std::string> rows;
  };
  std::vector<ChatLine> chatLog_;
  float chatWidth_ = 0, caretBlink_ = 0;
  int fpsLimit_ = 30;
  bool debugInfo_ = true;         // (the box of figures: the player's setting)
  glm::vec2 statusTop_{1e9f, 0};  // the bar across the top: its left edge and its foot
  float hudDt_ = 0;
  std::vector<std::string> chatOffers_;  // (Script::chatOffers, a line each)
  void say(const std::string& text, const glm::vec3& colour);
  void drawChat(int width, int height, float s);
  void runConsole(const std::string& line);  // the game is saved every two seconds, as the web game's
  float uiScale_ = 1.0f;
  int screenH_ = 720;
  // the large map (D-pad up): open, how far across, where it looks (following you until panned)
  bool bigOpen_ = false, bigPanned_ = false;
  float dragFromX_ = -1, dragFromY_ = -1;  // (where a drag on the large map was last frame)
  float bigMapWidth_ = 1;  // (the large map's width on screen, pixels: a drag's metres)
  float bigMapX0_ = 0, bigMapY0_ = 0, bigMapHeight_ = 1;  // (and where it is: a double-click's spot)
  bool keyboard_ = false;  // (the keyboard and mouse used last: the large map's hint names them)
  bool cornerShown_ = true;
  // where the menu's buttons were drawn (for a mouse): each one's box, its place among the buttons, and for
  // a slider where its track runs
  struct MenuHit {
    float x, y, w, h;
    int focus;
    bool slider;
    float trackX, trackW;
  };
  std::vector<MenuHit> menuHits_;
  float pointerX_ = -1, pointerY_ = -1;  // (the pointer last frame: it focuses only when it moves)  // the corner map (N on a keyboard hides and shows it, as the web game's)
  float bigRange_ = 1800, bigX_ = 0, bigZ_ = 0;
  double townMs_ = 0;  // what the people and traffic cost (logged every 600 frames)
  double townUploadMs_ = 0;
  int townFrames_ = 0;
  double soundMs_ = 0;  // and the sound's
  int soundFrames_ = 0;
};
