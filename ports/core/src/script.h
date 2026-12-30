// The game's rules, from the web game's own code: the logic bundle (src/shared/port.ts, built by
// ports/core/js/vite.config.ts) run in QuickJS. C++ hands it the ground and the controller and gets
// back where everything is.
#pragma once

#include <cmath>

#include <cstdint>
#include <functional>
#include <memory>
#include <string>
#include <thread>
#include <unordered_map>
#include <vector>

#include "channel.h"
#include "moverwalk.h"
#include "people.h"
#include "tailor.h"


struct PadInput {
  bool away = false;  // the game's window isn't in front
  bool findPlace = false, eraseLetter = false;
  std::string searchText;
  float moveX = 0, moveY = 0, lookX = 0, lookY = 0;
  bool run = false, jump = false;
  float throttle = 0, brake = 0;  // the triggers, 0 to 1
  bool use = false;               // Y, pressed this frame: in or out of a car
  bool fly = false;               // −, pressed this frame: fly the camera freely, or walk from where it is
  bool sink = false;              // B held: flying, sink
  bool lb = false;                // LB held: the weapon wheel
  bool summon = false;            // R3 pressed: your car brought to you (or the garage, for a write-off)
  // pressed this frame (not held): the menu's buttons
  bool plus = false, a = false, b = false, up = false, down = false, left = false, right = false, rb = false, x = false;
  // the desktops' keyboard and mouse (src/input/keymap.ts): the actions held and pressed this frame (the
  // rules turn them into the above, for what you're doing), the mouse moved (pixels), the map's zoom
  // (+/−, the wheel: notches in), and the corner map shown or hidden (N)
  std::vector<std::string> keysHeld, keysPressed;
  float mouseDX = 0, mouseDY = 0;
  int zoom = 0;
  float menuWheel = 0;  // fractional trackpad deltas while paused
  int wheel = 0;  // the mouse wheel, notches this frame (up positive): the large map's zoom, else the rules' scroll
  // the pointer while the mouse is free (drawable pixels; -1: none), and a left click this frame (the menu's)
  float pointerX = -1, pointerY = -1;
  bool click = false;
  bool drag = false;  // the left button held with the pointer free (the large map: dragged round)
  bool doubleClick = false;  // a left double-click with the pointer free, this frame (the large map: go there)
  bool rightClick = false;   // a right click with the pointer free, this frame (the large map: a waypoint there)
  bool keyboard = false;  // a desktop with no controller connected (the hints name the keys, not the buttons)
  bool cornerMap = false;
  bool mapKey = false;  // K pressed: the large map's key
};

/** The HUD: health, sanity, police, cash, what's in your hand; and the screen when you go down. */
struct HudView {
  float scale = 1, pitch = 0, roll = 0;
  std::string speed, altitude, heading, climb, flightGear, flightMode, flightStatus;
  bool flightAlert = false;
  /** The bars across the top (src/ui/status.ts): how full, and how full it's shown to have just been, 0 to 1. */
  struct Bar {
    std::string label, text;
    float share = 1, trail = 1;
    unsigned colour = 0;
    bool alarm = false;  // little left: it flashes
  };
  std::vector<Bar> bars;
  bool debugInfo = true;  // the box of figures in the corner
  /** Everyone on the server, while its key's held (src/ui/playerList.ts); `title` empty: it isn't. */
  struct Player {
    std::vector<std::string> cells;
    std::string note;
    bool you = false;
  };
  std::string title;
  std::vector<std::string> head;
  std::vector<Player> players;
  int wanted = 0, maxWanted = 5;
  bool violent = false;  // the stars red, not blue
  std::string cash, held, ammo, word, cause;
  std::string waypoint;  // "Waypoint 1.2 km" (empty: none set), under the place name
};

/** The pause menu's page showing, from the shared menu (src/ui/menuModel.ts). */
struct MenuView {
  struct Item {
    std::string kind, text, keys, pad;  // (keys, pad: a "row"'s other two columns)
    bool disabled = false;  // greyed out, and passed over
    bool plain() const { return kind == "note" || kind == "row"; }  // only read
    bool wide = false, done = false, focused = false;
    float at = -1;  // a slider's place, 0 to 1 (-1: not a slider)
  };
  bool atTitle = false, logo = false;  // no game entered yet; and the title page itself (src/ui/titleMenu.ts)
  bool open = false, quit = false, h1 = false, grid = false;
  int portrait = 0;
  float portraitZoom = 0;
  std::string title, restart;
  std::vector<Item> items;
};

/** A geometry's arrays from the JS side: positions, normals, colours (if any), indices (if any). */
struct Arrays {
  std::vector<float> position, normal, colour, code;  // (code: its scan, or its window: src/world/skins.ts)
  std::vector<uint32_t> index;
};

/** The clock, the weather and the light, from the web game's own sky. */
struct Sky {
  float cover = 0;
  float minutes = 0, sunX = 0, sunY = 1, sunZ = 0, sunStrength = 1, ambient = 0.6f, fog = 0, rain = 0, night = 0;
  bool lampsOn = false;
  float floodRise = 0, quake = 0;
  float groundQuake = 0;  // you're in the air: the ground's shake instead of the camera's
  float fogBeta = 0, fogHeight = 1000;  // the fog (world/fog.ts)  // a storm surge's rise (m); an earthquake's shake
  float whiteout = 0;              // a bomb's flash, 0 to 1
  bool lightning = false;          // lightning struck this tick
  std::string time, date, weather, moon;
};

struct View {
  float x = 0, y = 0, z = 0, yaw = 0, pitch = 0;
  float camX = 0, camY = 0, camZ = 0, lookX = 0, lookY = 0, lookZ = 0;
  std::string place;
  bool driving = false, flying = false;
  float mph = 0;
  std::vector<float> treeFalls, paneHits, fallen, waste;
  struct Name {
    std::string text;
    float x, y, z;
  };
  std::vector<Name> names;   // the others playing, and where each name goes
  std::vector<float> sight;  // the crosshair's strokes (src/ui/sights.ts), nine numbers each
  std::vector<float> dialStrokes, dialLabels;  // driving, the speedometer (src/ui/speedo.ts): seven numbers a stroke, five a label
  std::vector<float> flightMarks;        // flying with ERYRI on, the instruments (src/ui/flightHud.ts): eight numbers a mark
  std::vector<std::string> flightWords;  // and the words among them
  bool headlights = false;
  float beamYaw = 0, beamPitch = 0;
  float nitroTank = -1;  // in a vehicle, its nitrous (0 to 1; -1 on foot)
  bool nitroOn = false;  // burning it
  std::string hint, vehicle, drink;
  // someone talking to you: what they say, your choices, the highlighted one (-1: nobody)
  std::string talkSay;
  std::vector<std::string> talkChoices;
  int talkPick = -1;
  // what you've taken does to the view: a roll, the field of view's scale, a colour matrix and a blur
  float roll = 0, fovScale = 1, blur = 0, scope = 0;
  float sceneScale = 0;  // adaptive resolution, zero for native pixels
  float nearPlane = 0.5f;  // the camera's near plane (m): in close while riding in a carriage
  // the camera's up, when the rules give one (flying: the aircraft's chase camera through a loop); else the sky's
  float upX = 0, upY = 0, upZ = 0;
  std::string panel;  // text over the game (the timetable), or empty
  // the weapon wheel while LB's held: each slot's name, weapon and "n of m", empty or not; which is pointed at
  struct WheelSlot {
    std::string label, weapon, more;
    bool empty = false;
  };
  std::vector<WheelSlot> wheel;
  int wheelHover = -1;
  std::string wheelCurrent;
  float colour[9] = {1, 0, 0, 0, 1, 0, 0, 0, 1}, offset[3] = {0, 0, 0};
  bool filtered() const {
    static const float id[9] = {1, 0, 0, 0, 1, 0, 0, 0, 1};
    for (int k = 0; k < 9; k++)
      if (std::abs(colour[k] - id[k]) > 1e-4f) return true;
    return blur > 0 || offset[0] != 0 || offset[1] != 0 || offset[2] != 0;
  }
};

class Script {
 public:
  /** Run the bundle `source`; `floorAt` is the ground the player walks on. Throws if the bundle fails. */
  /** `storageDir` (ending in '/', or empty for none) backs the JS side's localStorage: a file a key. */
  Script(const std::string& source, std::function<float(float, float)> floorAt, const std::string& storageDir = "", const std::string& region = "");
  /** Your settings and God Mode as you left them; the language kept ("en" or "cy"). */
  std::string loadSettings();
  /** Carry on where you left off: true (and where you are) if there was a game saved. */
  bool loadGame(float& x, float& z);
  void saveGame();
  /** True once after the menu's "Command console": ask for a line. */
  bool wantsConsole();
  /** Whether the game goes on with its menu up: on a server it does. */
  bool carriesOn();
  /** What's sounding now, for the mixer (mixer.h VoiceAsked, one after another). Call it every frame, `paused` with
   * the menu up; `away`: another window's in front. */
  std::vector<float> soundFrame(float dt, bool paused, bool away);
  /** Run a console line: what it says back (lines split by '\n'). */
  std::string command(const std::string& line);
  /** Playing with others (src/shared/together.ts): what to send their server now, if anything; what it answered; a line
   * said to them all; and lines for the chat since last asked, each in its colour. */
  std::string toOthers(float dt);
  void othersSaid(int status, const std::string& text);
  void sayToAll(const std::string& line);
  std::vector<std::pair<std::string, unsigned>> newLines();
  /** The chat's Tab (`back`: with Shift): the line with its last word finished, the next that fits each time. */
  std::string chatTab(const std::string& line, bool back);
  /** What fits the line as it's typed: which is in it (or -1), a note, and the words, a line each (port.ts chatOffers). */
  std::string chatOffers(const std::string& line);
  void chatTyping();
  ~Script();
  /** Told before it's used from another thread than the last (apart.h): how deep it may go is measured from there. */
  void onThisThread();
  Script(const Script&) = delete;
  Script& operator=(const Script&) = delete;

  /** Put the player at (x, z), with the place names (places.json's text) and a language ("en" or "cy"). */
  void createPlayer(float x, float z, const std::string& placesJson, const std::string& lang);
  View step(const PadInput& pad, float dt);

  void createSky();
  Sky tickSky(float dt);
  /** The sky behind the title (a fine evening), and the camera there `t` seconds in (0: from the start, round
   * where you are now): where it is and what it looks at (src/ui/titleFlight.ts). */
  Sky titleSky();
  void titleView(float t, float eye[3], float look[3]);
  void setTime(float minutes);

  /** Everything solid (solids.bin's bytes), for walking round; returns how many footprints. */
  int setSolids(const std::vector<uint8_t>& bytes, float tileSize);
  // The world held by sector (port.ts): which to hold round (x, z), a sector read, one let go, and all merged again
  int setSectors(const std::string& json, float radius);
  std::string sectorUpdate(float x, float z);  // JSON {fetch: [keys], drop: [keys]}
  void addSector(const std::string& key, const std::vector<uint8_t>& solids, const std::string& decks, const std::string& roads, const std::string& buildings, float x = 0, float z = 0);
  /** A whole-map file (`kind`: places, water, airfield, sectors) with the joined worlds' own added, moved to where
   * they stand (src/world/joined.ts). */
  struct Joined {
    float x = 0, z = 0;
    std::string text;
    bool island = false;  // (its names are its own, whatever sea it stands in)
  };
  /** The counties joined on (JSON [{region, x, z}]), told before a game's loaded. */
  void setJoins(const std::string& json);
  /** Where the worlds' ground is (Pack::landRuns), told before the places are asked for: none under the sea are named. */
  void setLand(const std::vector<int>& runs, float tileSize);
  std::string joined(const std::string& kind, const std::string& text, const std::vector<Joined>& others);
  void dropSector(const std::string& key);
  void relayerSectors(float tileSize);
  /** The sectors read, indexed for up to `ms` (0: all now). True when it's time to relayerSectors. */
  bool sectorWork(double ms);
  /** Indoors, the room's box the ground isn't drawn in (cx, cz, ux, uz, hu, hv, floor); false outdoors. */
  bool groundCut(float out[7]);
  /** And its light, seen from (x, y, z), as the shader takes it (src/world/roomLight.ts); empty outdoors. */
  std::vector<float> roomLight(float x, float y, float z);
  /** Going to another region (flown past this one's edge): what you carry (its "to" the region), once; else "". */
  std::string travelPending();
  /** The renderer chosen in the menu (port.ts nativeVideo): ERYRI or not, and its texture quality (1, 2 or 4). */
  struct FarReach {
    bool clouds = true;  // ERYRI's with depth to them, not painted flat
    bool everything = false;  // nothing cut back for the frame rate, or in the air
    float wide = 1, blocks = 1;  // times the usual range: trees and roads; the buildings' plain blocks
  };
  void nativeVideo(bool& eryri, int& textures, float& distance, int& fps, FarReach& reach);
  /** ERYRI couldn't start (`reason`): the menu's back on Classic, kept, and the player told. */
  void nativeEryriFailed(const std::string& reason);
  /** Arriving from another region: what was carried taken up, you on approach; false if it wasn't for here. */
  bool arrive(const std::string& text);
  /** Bytes the script's heap has from malloc just now. */
  size_t heapBytes() const;
  /** The start is on (seconds at a time in the rules, making the town and the people): the window's kept alive meanwhile
   * (mapfiles::stillWaiting). Off once playing. */
  void starting(bool on);
  /** No whole clean-up of the heap until it's this many bytes: one stops the game for a sixth of a second. */
  void cleanUpAt(size_t bytes);
  /** The heap size its next whole clean-up is due at, in bytes: it moves each time one has been done. */
  size_t cleanUpDueAt() const;
  /** What the heap holds, counted (objects, strings, arrays and their elements, binary buffers). */
  std::string heapReport() const;

  /** The buildings (buildings.json's text), for their doors and rooms; returns how many. */
  int setBuildings(const std::string& json);

  /** Llanbedr airfield (airfield.json's text): its runways, aprons and hangars, for its aircraft. */
  int setAirfield(const std::string& json);
  /** The lakes and the reservoir (water.json): where cars stop, and the reservoir's private land. */
  int setWater(const std::string& json);

  /** The trains (railway-built.json's text), on the floor; returns how many stations. */
  int createTrains(const std::string& railJson);
  /** Another region's railway, moved to where it stands on the map. */
  int joinRailway(const std::string& railJson, float x, float z);

  /** The people and the traffic (roads-public.json's text): their shapes once, then each frame each shape's instances. */
  void createTown(const std::string& roadsJson);
  /** The bake's decks.json (every deck stood on, exactly: the floor grid's too coarse for a footbridge). */
  void setDecks(const std::string& decksJson);
  struct Shape {
    Arrays arrays;
    uint32_t hex = 0xffffff;
    float glow = 0;
    float roughness = 1, metalness = 0, detailKind = 0;
    bool twoSided = false;  // seen from either face (three.js's DoubleSide): not culled
  };
  std::vector<Shape> townShapes();
  /** The trees and bushes (src/world/foliage.ts): each kind's shapes, near to far, and their leaves' picture. */
  struct Foliage {
    std::vector<Arrays> shapes;
    std::vector<uint8_t> leaves;
    int size = 0;
    std::vector<float> reach;
    std::vector<uint32_t> greens;
  };
  Foliage foliage();
  struct Instances {
    std::vector<float> matrices, colours;
  };
  std::vector<Instances> stepTown(float x, float z, float dt, float minutes, float camX, float camZ, bool lampsOn);

  /** Things that move (your figure, your car): new shapes (sent once, by id), then each shape's matrices this frame. */
  struct MoverShape {
    int id;
    Shape shape;
    std::string look, name;
    std::vector<uint8_t> bone;  // a body's (body.h): the bones its points go with
    std::vector<float> share;
  };
  /** Where a body's bones are now, 16 numbers each. */
  struct MoverSkin {
    int id;
    std::vector<float> matrices;
  };
  struct MoverDraw {
    int id;
    std::vector<float> matrices, colours;
    float alpha = 1;     // the material's opacity (below 1: see-through)
    bool unlit = false;  // a flame or smoke: its own colour, not lit
  };
  /** The movers seen from the camera at (camX, camZ): those too far off to see are left out. */
  /** `removed`: shapes no longer in the scene, to free. */
  void moversFrame(std::vector<MoverShape>& added, std::vector<MoverDraw>& draws, float camX = 0, float camZ = 0, std::vector<int>* removed = nullptr, std::vector<MoverSkin>* skins = nullptr, float* turf = nullptr);

  /** The crowd (throng.h): new shapes, each with its look (and what each point takes the colour of, as its code); each look's strides
   * as they're made, as rows of a texture; where anybody thrown has their bones, when that's changed; and who's where. */
  struct ThrongDraw {
    int id;
    std::vector<float> matrices, poses, cloth;
  };
  struct ThrongFrame {
    int bones = 0;
    struct Shape {
      int look, level;  // (as people::Crowd has them)
      MoverShape shape;
    };
    std::vector<Shape> added;
    struct Strides {
      int look;
      std::vector<float> rows;
    };
    std::vector<Strides> strides;
    std::vector<float> moving;
    std::vector<ThrongDraw> draws;
    bool hidden = false;  // nobody's to be drawn (you're choosing your clothes)
  };
  ThrongFrame throngFrame();

  HudView hud(float dt);
  /** The maps' markers (the web game's, ui/mapMarkers.ts). */
  struct Mark {
    float x, z, size;
    uint32_t colour;
    std::string shape, label;
  };
  std::vector<Mark> mapMarks();
  /** Only what's near enough to (x, z) to be on the corner map. */
  std::vector<Mark> mapMarks(float x, float z);
  /** The whole map's shops, for the large map (src/world/shopList.ts). */
  std::vector<Mark> shopMarks();
  /** The large map's key (src/ui/mapKey.ts): the row picked out, the one last gone to, and its rows. */
  struct MapKey {
    struct Row {
      std::string text, shape;
      uint32_t colour;
      bool on;
    };
    bool open = false;
    int at = -1;
    std::string title, found;
    std::vector<Row> rows;
  };
  MapKey mapKey();
  void mapKeyDo(const std::string& command, int row = -1);
  /** The next (1) or last (-1) of the kind picked out, from (x, z): moved there, if there is one. */
  bool mapKeyNext(int dir, float& x, float& z);
  /** The waypoint (src/ui/waypoint.ts): set at (x, z), or cleared if one's within `near` metres of it. */
  void waypointAt(float x, float z, float near);
  /** A castle's walls, first drawn, within this box: its floodlights go round them. */
  void castleAt(float x0, float z0, float x1, float z1);
  /** The flight between regions `t` seconds in (src/region/crossing.ts): the black, the scene over it, whether
   * it's time to go, and the clouds (x, y 0 to 1, r, shade) for a view `width` pixels across. */
  struct Crossing {
    float black = 0, scene = 0;
    bool go = false;
    float dir = 1, since = 0;  // which way (1 east, -1 west), and seconds into the scene
    std::string text;          // what's said: where you're going
    std::vector<float> clouds;
  };
  Crossing crossingFrame(float t, float width);
  /** The waypoint for the maps: whether there's one, where, and the way there (x, z pairs). */
  struct Way {
    bool set = false;
    float x = 0, z = 0;
    std::vector<float> route;
  };
  Way mapWay();
  /** The large map's road names and numbers (src/ui/roadLabels.ts), in its pixels from its top left. */
  struct RoadLabel {
    std::string text, shield;  // shield: "" (a name along the road), "green" or "white"
    float px, py, angle;
  };
  std::vector<RoadLabel> mapRoadLabels(float cx, float cz, float range, float size, float letter);
  /** Where a new game starts in the region (world metres). */
  void regionStart(float& x, float& z);
  /** The departure boards near (x, z): where each stands, its station, its next departures. */
  struct Board {
    float x, y, z;
    std::string name;
    float facing;  // radians, 0 faces +z: across the line, as the web game's board on its posts
    struct Row {
      std::string due, to, status;
      bool onTime;
    };
    std::vector<Row> rows;
  };
  std::vector<Board> boards(float x, float z);
  /** The shops' signs near (x, z) (src/world/shopFronts.ts): its foot's middle, the way it faces, its colours. */
  struct ShopSign {
    float x, y, z, facing;
    std::string name;
    uint32_t board, ink, stripe;
    float width;  // metres
  };
  std::vector<ShopSign> shopSigns(float x, float z);
  /** The desktops' keyboard and mouse map from the rules (src/input/keymap.ts), as JSON. */
  std::string keymap();
  /** You, at (x, z) (the large map's "go there"). */
  void teleport(float x, float z);
  /** Face `heading` (radians). */
  void face(float heading);
  /** The splash's line `seconds` into the load (src/ui/loading.ts), from `start`, in `lang`. */
  std::string loadingLine(float seconds, int start, const std::string& lang);

  /** The pause menu, with `about` on its About page. */
  void createMenu(const std::string& about, const std::string& worlds);
  /** "toggle", "back", "choose", "up", "down", "left" or "right". */
  float turnPreview(float travel, float x, float y, float dt);
  void menuCommand(const std::string& name);
  MenuView menuView();

  /** A number from the shared look (src/shared/look.ts), e.g. "SEA_LEVEL", "WALL_COLOUR". */
  double look(const std::string& name);
  /** A text constant the bundle exports (FOG_GLSL). */
  std::string text(const std::string& name);
  /** The land-cover colours, by class name. */
  std::unordered_map<std::string, uint32_t> coverColours();

  std::function<float(float, float)> floorAt;
  /** The people near you, walked and drawn here for the rules (people.h): how their strides are, and who's where this frame. */
  people::Strides strides{};
  people::Crowd crowd;
  /** All that moves, placed and noted for drawing. */
  MoverWalk walked;
  struct Names;
  const Names& names() const;
  /** The highest road, path or pavement being drawn at a place, between two heights (NaN: none there). */
  std::function<float(float, float, float, float)> drawnTop;
  /** Makes the clothes of the people you pass, if the host has a thread for it (the script makes them itself otherwise). */
  std::unique_ptr<Tailor> tailor;
  std::function<bool(float, float, bool)> wooded;
  /** Whether it's a field: 1, 0, or -1 where the ground isn't known yet. */
  std::function<int(float, float)> field;

 private:
  struct Impl;  // the QuickJS runtime and values, kept out of this header
  Impl* impl_ = nullptr;
  std::thread::id thread_ = std::this_thread::get_id();
};
