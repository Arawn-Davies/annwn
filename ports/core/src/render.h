// Drawing: one shader (sun, sky light, fog, vertex colours) and meshes built on the CPU, uploaded once.
#pragma once

#include "clouds.h"
#include <array>
#include <cstdint>
#include <functional>
#include <string>
#include <vector>

#include <glm/glm.hpp>

#include "looks.h"
#include "pictures.h"

struct Vertex {
  float x, y, z;
  float nx, ny, nz;
  float r, g, b;
  float glow = 0;  // 1 for what lights up at night (window glass)
};

#ifdef ARDUDWY_CONSOLE
/** A point as a console's graphics card is given it, 24 bytes rather than 40: ten bits to each part of its normal and
 * its colour, which come out of the map in eight. */
struct CardPoint {
  float x, y, z;
  uint32_t normal, colour;
  float glow;
};
CardPoint onCard(const Vertex& v);
#else
using CardPoint = Vertex;
inline const CardPoint& onCard(const Vertex& v) { return v; }
#endif
/** Where a point's parts are in the buffer that's bound, for the vertex array that is. */
void layPoints();

/** A part of a big piece of ground: a range of its triangles that lie together, and the box round them (blocks.h). */
struct Block {
  int first = 0, count = 0;
  glm::vec3 lo{0}, hi{0};
};

/** Triangles on the CPU, before upload. */
struct Geometry {
  std::vector<Vertex> v;
  std::vector<uint32_t> i;
  /** Coarser versions of it (a terrain grid's): each a range of `i` (offset, count), finest first. */
  std::vector<std::pair<int, int>> lods;
  int full = 0;        // how much of `i` is its full detail, when it has coarser versions (0: all of it)
  float gridStep = 0;  // a terrain grid's spacing (m), when it has coarser versions
  std::vector<std::vector<Block>> blocks;  // each version's (the full detail, then the coarser ones); none: drawn whole
  void add(const Geometry& o);
  bool empty() const { return i.empty(); }
};

/** A mesh on the GPU, with the box round it for culling. */
/** Bytes of static vertex, index and instance buffers held on the GPU just now (Mesh and Instanced uploads). */
extern long long gpuBytes;

struct Mesh {
  unsigned vao = 0, vbo = 0, ibo = 0;
  int count = 0;
  bool small = false;  // its indices in two bytes each, not four (a console's, of a mesh with few enough points)
  size_t bytes = 0;  // its buffers' size (counted in gpuBytes)
  std::vector<std::pair<int, int>> lods;  // coarser versions: offsets and counts in the index buffer
  float gridStep = 0;                     // their grid's spacing at full detail (m)
  std::vector<std::vector<Block>> blocks;  // each version in parts, to draw those in view of
  glm::vec3 lo{0}, hi{0};
  int worldLook = -1;
  glm::vec3 surface{1, 0, 0};
  bool twoSided = false;  // drawn from either face (not culled)
  unsigned bones = 0;     // a body's (body.h): the buffer of which bones each of its points goes with, and its share of each
  int pose = -1;          // and where in the poses its bones are
  int page = -1, slot = 0;  // far ground: its place in the shared buffers (GroundPages), which its vao's is
  /** The same shape in a new form (as many vertices, joined alike): into the buffers it has. False if it isn't. */
  bool refill(const Geometry& g);
  void upload(const Geometry& g);
  /** Bent by its bones: four to a point, and its share of each. */
  void bend(const std::vector<uint8_t>& bone, const std::vector<float>& share);
  void free();
  bool ready() const { return count > 0; }
};

/**
 * The far ground's buffers. It's thousands of small pieces out to the horizon (a hundred triangles each, 4,600 of them
 * round Harlech), each a draw of its own, and a draw costs a PC's driver far more than the triangles do. So they share
 * buffers, a page to so many, and what's to be seen of a page is drawn in one call (on ES in one each, but with nothing
 * set between them).
 */
class GroundPages {
 public:
  static constexpr int SLOTS = 64;  // pieces to a page
  /** Put a piece in a page, moved by `shift`, to be drawn with this look. False if it can't be (then upload it). */
  bool add(Mesh& m, const Geometry& g, const glm::vec3& shift, int look);
  void remove(Mesh& m);
  /** To be drawn this frame, at this level of detail. */
  void queue(const Mesh& m, int lod);
  /** What they take on the graphics card. */
  size_t bytes() const;

 private:
  friend class Renderer;
  static constexpr int REST = 4;  // (a slot's left this many frames before it's used again: it may be being drawn)
  struct Page {
    unsigned vao = 0, vbo = 0, ibo = 0;
    int vertices = 0, indices = 0, look = -1, used = 0;  // the room in a slot, and how many slots are taken
    bool small = false;  // (indices in two bytes)
    std::vector<int> open;
    std::vector<std::pair<int, long long>> resting;  // slots let go, and in which frame
    std::vector<int> counts;
    std::vector<const void*> starts;
  };
  std::vector<Page> pages_;
  long long frame_ = 0;
};
GroundPages& groundPages();

struct Frame {
  glm::mat4 viewProj;     // world to clip (for culling, and what's drawn in world coordinates: text)
  glm::mat4 viewProjRel;  // the same with the camera at the origin: meshes are drawn camera-relative (relative())
  glm::vec3 eye;
  glm::vec3 solar{0, 1, 0};
  float cover = 0, mist = 0, flash = 1;
  glm::vec3 sunDir;  // towards the sun
  glm::vec3 sky;     // fog and sky colour
  float fogBeta = 0, fogHeight = 1000;  // the fog (world/fog.ts): extinction at sea level, how fast it thins with height
  std::vector<float> treeFalls, paneHits;
  std::vector<float> waste;   // what a bomb's laid waste (world/devastation.ts): x, z, how far its front is, its radius
  std::vector<float> fallen;  // the buildings an earthquake's brought down (world/ruins.ts): eight numbers each
  glm::vec4 beam{0};  // centre at road level and range
  glm::vec3 forward{0};
  float seaLevel = 0;
  std::array<float, 12> under{};  // the light in the underpass that's nearest (world/underLight.ts), or nothing
  float sun = 1, ambient = 0.6f, night = 0;  // from the shared sky (lightingAt)
  bool lamps = false;                        // the street lamps are on
  float time = 0;                            // seconds, for the water's waves
};

/** Many copies of one shape (plants): a matrix and a colour each. */
struct Instanced {
  Mesh shape;  // shared, not owned
  unsigned vao = 0, instances = 0;
  int count = 0;
  size_t bytes = 0;  // its instance buffer's size (counted in gpuBytes)
  glm::vec3 lo{0}, hi{0};
  void upload(const Mesh& shape, const std::vector<float>& matrices, const std::vector<float>& colours);
  /** New matrices and colours for things that move (people): the same buffer, refilled. */
  void update(const Mesh& shape, const std::vector<float>& matrices, const std::vector<float>& colours);
  /** Where its copies are this frame (the lists are taken), and the box they're in; `send` puts them on the card if
   * they've moved since, and says whether it did: most of what's about stands still, and a buffer each frame for every
   * one of them was most of a frame on an Intel PC. */
  void place(const Mesh& shape, std::vector<float>& matrices, std::vector<float>& colours);
  bool send(const Mesh& shape);
  /** Only those of its copies `seen` says can be (the box round each), when there's enough to them to be worth it: a
   * street's parked cars are in one list, most of them behind you. */
  bool sendSeen(const Mesh& shape, const std::function<bool(const glm::vec3& lo, const glm::vec3& hi)>& seen);
  std::vector<float> placed, tinted;
  std::vector<glm::vec4> about;  // each copy's middle, and how far about it goes
  std::vector<int> sent;         // which of them the card has, when it isn't all
  bool unsent = false;
  void free();

 private:
  std::vector<float> packed(const std::vector<float>& matrices, const std::vector<float>& colours) const;
};

class Renderer {
 public:
  /** `fogGlsl`: the fog's function (world/fog.ts's FOG_GLSL, from the bundle); `waterGlsl`: the water's look
   * (world/waterLook.ts's WATER_GLSL), the same both renderers. */
  Renderer(const std::string& fogGlsl, const std::string& waterGlsl, const std::string& fallenGlsl, const std::string& underGlsl);
  ~Renderer();
  Renderer(const Renderer&) = delete;
  Renderer& operator=(const Renderer&) = delete;
  /** The ground heights round the camera, for the water's depth (waterLook.ts groundWindow): `size` by `size`,
   * `step` metres apart from (x0, z0). */
  /** `fine`: the closer one, for where the rubble lies (devastation.ts). */
  void setGround(const std::vector<float>& heights, int size, float x0, float z0, float step, bool fine = false);
  /** The sprays the trees' leaves are cut from (plants.h), kept by whoever painted it. */
  void setLeaves(unsigned texture) { leaves_ = texture; }
  /** The street lamps round (x, z), a matrix each at its foot: what's near one is lit by it (world/lampPools.ts). */
  void setLamps(const std::vector<float>& matrices, float x, float z);
  /** What's been queued of the far ground (GroundPages). */
  void drawGround();
  /** ERYRI's clouds for this frame (clouds.h), before `begin`: whether they need the scene drawn in a texture, to go in
   * front of what's in it (`cloudsOver`, once it's all drawn). */
  bool marchClouds(const Frame& f, int width, int height);
  void cloudsOver(unsigned depth) { clouds_.over(frame_, depth); }
  /** Whether ERYRI's clouds have depth to them, or are painted flat. */
  void useClouds(bool deep) { deepClouds_ = deep; }
  void drawSky();
  void begin(const Frame& f, int width, int height);
  /** Draw calls and triangles since begin(): the stats box. */
  int draws = 0;
  long triangles = 0;
  /** Draw `m` moved by `model`. `offset` pushes it back in depth (for the backdrop under the tiles). */
  /** `lod` above 0: a coarser version of it, if it has one (1 the first). */
  /** `look`: what it's made of (Looks' index; -1 plain). `only`: these ranges of it, not the whole (blocks.h). */
  void draw(const Mesh& m, const glm::mat4& model = glm::mat4(1), bool offset = false, int lod = 0, int look = -1, const std::vector<std::pair<int, int>>* only = nullptr);
  /** Indoors: the room's box (cx, cz, ux, uz, hu, hv, floor) the ground isn't drawn in; outdoors, none. */
  void setCut(bool indoors, const float box[7]);
  /** The room you're in, as its light goes to the shader (src/world/roomLight.ts roomNumbers), or nothing: before `begin`. */
  void setRoom(std::vector<float> room) { room_ = std::move(room); }
  /** Whether what's drawn next is the ground (cut, indoors) or not. */
  void cutGround(bool ground);
  /** The castle's walls, floodlit from round (x, z), their foot at `foot` where the ground under them isn't known,
   * this brightly (0: not, and nothing else is). */
  void setFlood(float x, float z, float foot, float strength);
  /** What's drawn next stands this far from its place: the ground and all on it, an earthquake seen from the air. */
  void setShake(const glm::vec3& by) { shake_ = by; }
  /** What's drawn next is buildings, those that have come down (Frame::fallen) drawn as they lie; or it isn't. */
  void setFallen(bool buildings);
  /** What becomes of what's drawn next where a bomb's been (devastation.ts WASTE: 0 nothing, 1 rubble, 2 a tree, 3 the
   * ground). Costs nothing with none gone off. */
  void setWaste(int kind);
  /** What's drawn next is seen from both sides, or as it was made: a building half down, seen in under (waste.h). */
  void seeInside(bool both) { bothSides_ = both; }
  /** `alpha` below 1: see-through (draw it after the solid things); `unlit`: its own colour, as a flame. */
  void draw(const Instanced& m, const glm::mat4& model = glm::mat4(1), float alpha = 1, bool unlit = false, int look = -1, bool trees = false);
  /** The world's looks (their photos and details), for draws that name one; none: everything plain. */
  void setLooks(const Looks* looks);
  /** Your feet in the grass, and how far off there's any (src/world/meadow.ts). */
  void setTurf(const float feet[4]) { std::copy(feet, feet + 4, turf_); }
  /** What the goods in the shops are printed with (public/goods.jpg): grey, if there's no such picture. */
  void setGoods(const Picture& p);
  /** Where everybody's bones are (Poses::send), for the bodies drawn next. */
  void setPoses(unsigned texture);
  /** So many of the crowd in one shape (throng.h): their strides in the texture `still`, and `from` in there and in the poses. */
  void drawThrong(const Mesh& shape, unsigned vao, int count, unsigned still, const glm::ivec3& from);
  /** Draw with ERYRI's shaders (its scans: setLooks with ERYRI's looks) or Classic's. ERYRI's are compiled the first
   * time; if they won't, it's Classic still, `why` says why, and it returns false. */
  bool useEryri(bool on, std::string& why);
  /** Whether a box is in front of the camera and within `range` of it (a cheap cull). */
  bool visible(const glm::vec3& lo, const glm::vec3& hi, float range) const;

 private:
  struct Program {
    unsigned id = 0;
    int viewProj = -1, model = -1, sun = -1, sky = -1, eye = -1, fog = -1, light = -1, mat = -1;
    int surface = -1;
    int photo = -1, photoTone = -1, photoK = -1, detail = -1, detailK = -1;
    int water = -1, time = -1, turf = -1, groundK = -1, cutA = -1, cutB = -1, room = -1, flood = -1, lampsK = -1, under = -1, beam = -1, forward = -1, paneHits = -1, trees = -1, treeCount = -1, fallen = -1, fallenCount = -1;
    int waste = -1, wasteCount = -1, wasteKind = -1, wasteGroundK = -1, farGroundK = -1;
    int from = -1;  // (the crowd's: throng.h)
    int origin = -1, skins = -1, skinMean = -1, skinDepth = -1;  // the buildings' scans (looks.h Skins)
    int packed = -1, weather = -1, cliff = -1;  // ERYRI's (-1 in Classic's)
  };
  std::string vs_;  // the vertex shader's source (world/ruins.ts's in front)
  glm::vec3 shake_{0};
  int fallen_ = 0;  // how many ruins what's drawn now is told of (setFallen)
  std::string fs_;  // the fragment shader's source (the fog's and the water's functions in front)
  /** `bent`: 1, by its own bones (body.h); 2, one of the crowd (throng.h). */
  Program make(bool instanced, bool eryri, int bent = 0) const;
  unsigned ground_ = 0;          // the ground window's texture (unit 4)
  unsigned wasteGround_ = 0;     // and the finer one's (unit 13)
  float wasteGroundK_[4] = {0, 0, 1, 1};
  int wasteKind_ = 0;            // what the programs have been told (setWaste)
  bool bothSides_ = false;       // (seeInside)
  float flood_ = 0;               // how brightly what's drawn now is floodlit (setFlood)
  std::vector<float> room_;      // (setRoom)
  bool cutOn_ = false;           // indoors: the ground cut from the room (setCut)
  float cut_[7] = {0, 0, 1, 0, 0, 0, 0};
  int cutting_ = -1;             // what the programs have been told (0, 1; -1: not yet)
  unsigned leaves_ = 0;           // the trees' leaves (unit 12)
  unsigned lampMap_ = 0;         // the lamps' map (unit 11), and the lamps in it
  std::vector<float> lamps_, lampPixels_;
  float lampsK_[3] = {0, 0, 1};  // its west and north edges, 1/width
  float groundK_[4] = {0, 0, 1, 1};  // its west and north edges, 1/step, size
  unsigned goods_ = 0;
  float turf_[4] = {0, -1e4f, 0, 24};
  const Looks* looks_ = nullptr;
  glm::mat4 lastPlainModel_{1};
  bool plainModelSet_ = false;
  int plainLook_ = -1;  // the look the plain program has set
  void look(const Program& p, int k);
  Program plain_, instanced_, bent_, throng_;
  Program plainE_, instancedE_, bentE_, throngE_;  // ERYRI's (docs/eryri.md), once chosen
  unsigned skyProgram_ = 0, cloud_ = 0, skyVao_ = 0;
  void makeSky();
  Clouds clouds_;
  bool deepClouds_ = true, cloudsReady_ = false, cloudy_ = false;  // (they can be drawn here; they have been this frame)
  bool eryriReady_ = false;
  const Program* plainP_ = &plain_;  // the programs drawing now: Classic's or ERYRI's
  const Program* instancedP_ = &instanced_;
  const Program* throngP_ = &throng_;
  const Program* bentP_ = &bent_;  // the bodies': as instanced, each point moved by its bones
  void use(const Program& p);
  /** A model matrix with the camera's position taken out (in double precision): drawn with viewProjRel, every
   * vertex is a small number however far from the world's origin (float32 steps are 4-8 mm 40-130 km out). */
  glm::mat4 relative(const glm::mat4& model) const;
  Frame frame_{};
  glm::vec4 planes_[6]{};
  const Program* bound_ = nullptr;
  glm::vec3 surface_[2]{{1, 0, 0}, {1, 0, 0}};  // (what the instanced and the bodies' programs have been told)
  int instanceLook_ = -2;
  void bind(const Program& p);
};

glm::vec3 rgb(uint32_t hex);
