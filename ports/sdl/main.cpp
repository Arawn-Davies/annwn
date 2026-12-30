// The shell every native port shares: an SDL2 window with an OpenGL ES 3.0 context, the controller
// (and keyboard), the clock, and the App from ports/core. Platforms differ only in where the data is
// and how the app is packaged (ports/switch/, ports/desktop/, later ports/xbox/).
//
//   ardudwy [--world DIR/] [--logic FILE] [--lang en|cy] [--at X Z] [--time HH:MM] [--shot OUT.ppm [--frames N]] [--size WxH]
//           [--press plus,down,a,...]   (buttons pressed one by one, for checking the menu in a shot)
//           [--server FILE]   (play from a server: its address on the FILE's first line, your key on its second; else
//           server.txt beside the program or the launcher that started it (ports/launcher), or a friend's copy's own:
//           core/src/onefile.h. On the Switch, the card's folder)
//           [--title]   (start at the title even so: --at, --shot, --bench and --command go straight into the game)
#include <SDL.h>

#include "audio.h"
#include "files.h"
#include "fullspeed.h"

#include <cmath>
#include <cstdio>
#include <cerrno>
#include <cstdlib>
#include <chrono>
#include <cstring>
#include <fstream>
#include <sstream>
#include <set>
#include <string>
#include <algorithm>
#include <memory>
#include <vector>
#if !defined(__SWITCH__) && !defined(_WIN32)
#include <csignal>
#endif

#include "app.h"
#ifdef ARDUDWY_CONSOLE
#include <atomic>
#include <condition_variable>
#include <mutex>

#include "../launcher/builds.h"
#include "../launcher/publickey.h"
#include "net.h"
#endif
#include "gl.h"
#include "json.hpp"
#include "mapfiles.h"
#include "onefile.h"
#include "pace.h"
#include "splash.h"
#include "text.h"

// ANGLE's Metal surface can retain a different backing scale from the Cocoa
// window after moving between Retina and AirPlay. Use the actual draw buffer
// for loading, gameplay, captures and pointer conversion alike.
static void drawableSize(SDL_Window* win, int* width, int* height) {
  SDL_GL_GetDrawableSize(win, width, height);
#if defined(__APPLE__) && !defined(ARDUDWY_DESKTOP_GL)
  static const char* driver = SDL_getenv("SDL_VIDEO_EGL_DRIVER");
  static void* egl = driver ? SDL_LoadObject(driver) : nullptr;
  if (!egl || *width <= 0 || *height <= 0) return;
  using Display = void* (*)();
  using Surface = void* (*)(int);
  using Query = unsigned (*)(void*, void*, int, int*);
  static auto display = reinterpret_cast<Display>(SDL_LoadFunction(egl, "eglGetCurrentDisplay"));
  static auto surface = reinterpret_cast<Surface>(SDL_LoadFunction(egl, "eglGetCurrentSurface"));
  static auto query = reinterpret_cast<Query>(SDL_LoadFunction(egl, "eglQuerySurface"));
  if (!display || !surface || !query) return;
  constexpr int draw = 0x3059, surfaceWidth = 0x3057, surfaceHeight = 0x3056;
  void* d = display();
  void* buffer = surface(draw);
  int w = 0, h = 0;
  if (d && buffer && query(d, buffer, surfaceWidth, &w) && query(d, buffer, surfaceHeight, &h) && w > 0 && h > 0) {
    static int lastW = 0, lastH = 0;
    if (w != lastW || h != lastH) {
      SDL_Log("Window drawable %dx%d, ANGLE surface %dx%d", *width, *height, w, h);
      lastW = w;
      lastH = h;
    }
    *width = w;
    *height = h;
  }
#endif
}

/** A number given on the command line (--at, --yaw, --frames): false, having said what's wrong, if it isn't one
 * (a mistyped check run tells you, rather than the app falling over). */
static bool numberArg(const char* flag, const char* text, float& out) {
  char* end = nullptr;
  const float v = std::strtof(text, &end);
  if (end == text || *end != '\0' || !std::isfinite(v)) {
    std::fprintf(stderr, "ardudwy: %s wants a number, not \"%s\"\n", flag, text);
    return false;
  }
  out = v;
  return true;
}

#ifdef __SWITCH__
#include <switch.h>
#include <sys/stat.h>
static const std::string CARD = "sdmc:/switch/ardudwy/";
static const std::string WORLD_DIR = CARD + "world/";
static const char* LOGIC_FILE = "romfs:/logic.js";
static const char* LOGO_FILE = "romfs:/logo.png";
static const char* FONT_FILE = "romfs:/DejaVuSans-Bold.ttf";
static const char* GOODS_FILE = "romfs:/goods.jpg";
static const char* SOUND_DIR = "romfs:/sounds/";
static const char* BENCH_VIEWS = "romfs:/views.json";
#else
#include <filesystem>
// A desktop's data: beside the app (its folder; on macOS, the bundle's Resources), or,
// a build in the repo, where the build leaves it. The first that's there.
/** The folder the launcher that started this is in (ports/launcher), or "": the maps and server.txt may be there. */
static std::string besideLauncher() {
#ifdef _WIN32
  const wchar_t* there = _wgetenv(L"ANNWN_BESIDE");
  return there ? std::filesystem::path(there).u8string() : std::string();
#else
  const char* there = std::getenv("ANNWN_BESIDE");
  return there ? there : "";
#endif
}
static std::vector<std::string> dataPlaces(const std::string& name, const char* inRepo) {
  std::vector<std::string> out;
  if (const std::string there = besideLauncher(); !there.empty() && name.rfind("world", 0) == 0) out.push_back(there + name);
  if (char* base = SDL_GetBasePath()) {
    const std::string b = base;
    SDL_free(base);
    out.push_back(b + name);  // beside the program: SDL's base path is the bundle's Resources on macOS
    out.push_back(inRepo);
    // (a build still in the repo, opened from Finder or Explorer: from the root it's in)
    std::error_code no;
    for (auto at = std::filesystem::path(b); at.has_relative_path(); at = at.parent_path())
      if (std::filesystem::exists(at / inRepo, no)) {
        out.push_back((at / inRepo).generic_string());
        break;
      }
    return out;
  }
  out.push_back(inRepo);
  return out;
}
static std::string dataPath(const std::string& name, const char* inRepo) {
  static const bool one = onefile::open(onefile::program());  // (the game in one file: what it reads is inside it)
  if (one && onefile::has(name.back() == '/' ? name + "sounds.json" : name)) return "own:/" + name;
  for (const auto& p : dataPlaces(name, inRepo))
    if (std::filesystem::exists(filePath(p))) return p;
  return inRepo;
}
static const std::string WORLD_DIR = dataPath("world/", "ports/build/world/");  // ports/bake.sh
static const std::string LOGIC_FILE = dataPath("logic.js", "ports/build/logic.js");
static const std::string LOGO_FILE = dataPath("logo.png", "public/logo.png");
static const std::string FONT_FILE = dataPath("DejaVuSans-Bold.ttf", "ports/core/assets/DejaVuSans-Bold.ttf");
static const std::string GOODS_FILE = dataPath("goods.jpg", "public/goods.jpg");  // scripts/goods.ts
static const std::string SOUND_DIR = dataPath("sounds/", "ports/build/sounds/");  // ports/core/js/sounds.ts
static const std::string BENCH_VIEWS = dataPath("views.json", "ports/views.json");  // the reference views
#endif

namespace {

std::string readText(const std::string& path) { return mapfiles::read(path); }

/** What's stopped the game, said on the screen: a program started from Finder, Explorer or the Homebrew Menu has nowhere
 * else to say it. */
void sayProblem(const std::string& what, SDL_Window* win = nullptr) {
#ifdef __SWITCH__
  (void)win;
  ErrorApplicationConfig said;
  if (R_SUCCEEDED(errorApplicationCreate(&said, what.c_str(), nullptr))) errorApplicationShow(&said);
#else
  SDL_ShowSimpleMessageBox(SDL_MESSAGEBOX_ERROR, "Annwn", what.c_str(), win);
#endif
}

#ifdef __SWITCH__
/** The console's processor at its loading speed for as long as this is held (its graphics are slowed meanwhile). */
struct LoadingSpeed {
  LoadingSpeed() { appletSetCpuBoostMode(ApmCpuBoostMode_FastLoad); }
  ~LoadingSpeed() { appletSetCpuBoostMode(ApmCpuBoostMode_Normal); }
};
/** Its network, for a map on a server and playing with others. (Each thread that's asking holds one of the sockets'
 * sessions while it waits: the usual three would have the rest standing in line.) */
struct Online {
  Online() {
    SocketInitConfig how = *socketGetDefaultInitConfig();
    how.num_bsd_sessions = 6;
    if (R_FAILED(socketInitialize(&how))) socketInitializeDefault();
    sslInitialize(4);  // (as many as there are)
    nifmInitialize(NifmServiceType_User);
  }
  ~Online() {
    net::hangUp();
    nifmExit();
    sslExit();
    socketExit();
  }
  static bool connected() {
    NifmInternetConnectionType type;
    u32 strength = 0;
    NifmInternetConnectionStatus status;
    return R_SUCCEEDED(nifmGetInternetConnectionStatus(&type, &strength, &status)) && status == NifmInternetConnectionStatus_Connected;
  }
};
std::string keepDir() { return CARD + "map/"; }
const std::string LAUNCHER = CARD + "ardudwy.nro";
#else
struct LoadingSpeed {
  LoadingSpeed() {}
};
/** Where what's come from a server is kept: the system's own place for what can be fetched again. */
std::string keepDir() {
  const auto env = [](const char* name) {
    const char* v = std::getenv(name);
    return std::string(v ? v : "");
  };
  if (const std::string given = env("ARDUDWY_KEEP"); !given.empty()) return given;  // (a check's own)
#ifdef _WIN32
  const wchar_t* local = _wgetenv(L"LOCALAPPDATA");
  return (local ? std::filesystem::path(local) : std::filesystem::temp_directory_path()).generic_u8string() + "/Annwn/map/";
#elif defined(__APPLE__)
  return env("HOME") + "/Library/Caches/Annwn/map/";
#else
  return (env("XDG_CACHE_HOME").empty() ? env("HOME") + "/.cache" : env("XDG_CACHE_HOME")) + "/annwn/map/";
#endif
}

/** As much as may be kept there: 6 GB, or less on a disk without much left (half of what's free). */
uint64_t keepMost(const std::string& dir) {
  std::error_code no;
  uint64_t held = 0;
  std::filesystem::create_directories(filePath(dir), no);
  for (const auto& e : std::filesystem::recursive_directory_iterator(filePath(dir), no))
    if (e.is_regular_file(no)) held += e.file_size(no);
  const auto space = std::filesystem::space(filePath(dir), no);
  const uint64_t most = uint64_t(6) << 30;
  return no ? most : std::min(most, held + uint64_t(space.available) / 2);
}
#endif

/**
 * A face button by the label on it. SDL names them by position on an Xbox pad (A at the bottom), but a
 * Switch pad's A is on the right and B at the bottom, and X on top and Y on the left: swapped in pairs.
 */
int labelled(int button) {
#ifdef __SWITCH__
  switch (button) {
    case SDL_CONTROLLER_BUTTON_A: return SDL_CONTROLLER_BUTTON_B;
    case SDL_CONTROLLER_BUTTON_B: return SDL_CONTROLLER_BUTTON_A;
    case SDL_CONTROLLER_BUTTON_X: return SDL_CONTROLLER_BUTTON_Y;
    case SDL_CONTROLLER_BUTTON_Y: return SDL_CONTROLLER_BUTTON_X;
    default: return button;
  }
#else
  return button;
#endif
}

bool held(SDL_GameController* pad, int labelledButton) {
  return pad && SDL_GameControllerGetButton(pad, SDL_GameControllerButton(labelled(labelledButton)));
}

float axis(SDL_GameController* pad, SDL_GameControllerAxis a) {
  if (!pad) return 0;
  const float v = SDL_GameControllerGetAxis(pad, a) / 32767.0f;
  return v;  // (the dead zone is the shared settings', applied by the logic bundle)
}

#ifdef __SWITCH__
/** The last of what's been printed, kept in memory as well as on the card: a debugger can read it while the game's played
 * (it goes round: logAt is how much there's been in all). */
__attribute__((used)) char logKept[1 << 16];  // (nothing here reads it: it'd be left out of the program)
__attribute__((used)) size_t logAt = 0;
static ssize_t (*toCard)(struct _reent*, void*, const char*, size_t) = nullptr;
static ssize_t keepLog(struct _reent* r, void* card, const char* s, size_t n) {
  for (size_t k = 0; k < n; k++) logKept[(logAt + k) % sizeof logKept] = s[k];
  logAt += n;
  return toCard(r, card, s, n);
}
#endif

#ifdef ARDUDWY_CONSOLE
/** While the game's played: asks the server, a few times a minute, for a newer build that says to start again for it
 * (server/release.ts … restart). Only for a build the launcher started: it's the launcher that fetches the new one. */
class NewBuild {
 public:
  NewBuild(std::string file, std::string dir, std::string server, std::string key) {
    const uint64_t running = builds::numberIn(file);
    if (!running || server.empty()) return;
    asker_ = Worker(Work::Fetch, [this, running, shelf = builds::Shelf{std::move(dir), "switch", ".nro", PUBLIC_KEY}, server = std::move(server), key = std::move(key)] {
      std::unique_lock<std::mutex> g(lock_);
      while (!changed_.wait_for(g, std::chrono::seconds(10), [&] { return over_; })) {
        g.unlock();
        const uint64_t n = builds::again(shelf, server, key, running);
        g.lock();
        if (n) return void(come_ = true);
      }
    });
  }
  /** (Whatever's being asked is given up: net::stop.) */
  ~NewBuild() {
    {
      std::lock_guard<std::mutex> g(lock_);
      over_ = true;
    }
    changed_.notify_all();
    asker_.join();
  }
  bool come() const { return come_; }

 private:
  std::mutex lock_;
  std::condition_variable changed_;
  bool over_ = false;
  std::atomic<bool> come_{false};
  Worker asker_;
};
#endif

#if !defined(__SWITCH__) && !defined(_WIN32)
/** Set by SIGUSR1: the running game writes its next frame to its save folder (frame.ppm, and frame.txt for where). */
volatile std::sig_atomic_t frameWanted = 0;
extern "C" void wantFrame(int) { frameWanted = 1; }
#endif

/** The frame as a binary PPM (for checking a build without a screen). */
void savePpm(const std::string& path, int w, int h) {
  std::vector<unsigned char> px(size_t(w) * h * 4);
  glReadPixels(0, 0, w, h, GL_RGBA, GL_UNSIGNED_BYTE, px.data());
  std::ofstream f(filePath(path), std::ios::binary);
  f << "P6\n" << w << " " << h << "\n255\n";
  for (int y = h - 1; y >= 0; y--)
    for (int x = 0; x < w; x++) f.write(reinterpret_cast<const char*>(&px[(size_t(y) * w + x) * 4]), 3);
}

/** A key by its KeyboardEvent.code (the web game's names, as the keymap gives them), as SDL's scancode. */
SDL_Scancode scancodeOf(const std::string& code) {
  if (code.size() == 4 && code.rfind("Key", 0) == 0) return SDL_Scancode(SDL_SCANCODE_A + (code[3] - 'A'));
  if (code.size() == 6 && code.rfind("Digit", 0) == 0) return code[5] == '0' ? SDL_SCANCODE_0 : SDL_Scancode(SDL_SCANCODE_1 + (code[5] - '1'));
  static const std::vector<std::pair<const char*, SDL_Scancode>> named = {
      {"Space", SDL_SCANCODE_SPACE}, {"Escape", SDL_SCANCODE_ESCAPE}, {"ShiftLeft", SDL_SCANCODE_LSHIFT}, {"ShiftRight", SDL_SCANCODE_RSHIFT},
      {"ArrowUp", SDL_SCANCODE_UP}, {"ArrowDown", SDL_SCANCODE_DOWN}, {"ArrowLeft", SDL_SCANCODE_LEFT}, {"ArrowRight", SDL_SCANCODE_RIGHT},
      {"Equal", SDL_SCANCODE_EQUALS}, {"Minus", SDL_SCANCODE_MINUS}, {"Backquote", SDL_SCANCODE_GRAVE}, {"Slash", SDL_SCANCODE_SLASH}, {"Enter", SDL_SCANCODE_RETURN}, {"Tab", SDL_SCANCODE_TAB}, {"F3", SDL_SCANCODE_F3}};
  for (const auto& [name, sc] : named)
    if (code == name) return sc;
  return SDL_SCANCODE_UNKNOWN;
}

/** A key bound to a controller button (the standard layout's number) or to a desktop action. */
struct KeyBinding {
  SDL_Scancode key;
  int button = -1;
  std::string does;
};

/** A button of the standard layout pressed this frame, into the input as the controller's press would. */
void pressButton(PadInput& in, int button) {
  switch (button) {
    case 0: in.a = true; break;
    case 1: in.b = true; break;
    case 2: in.x = true; break;
    case 3: in.use = true; break;
    case 5: in.rb = true; break;
    case 8: in.fly = true; break;
    case 9: in.plus = true; break;
    case 11: in.summon = true; break;
    case 12: in.up = true; break;
    case 13: in.down = true; break;
    case 14: in.left = true; break;
    case 15: in.right = true; break;
    default: break;
  }
}

/** A button of the standard layout held down, into the input as the controller's would be. */
void holdButton(PadInput& in, int button) {
  switch (button) {
    case 0: in.jump = true; break;
    case 1: in.sink = true; break;
    case 4: in.lb = true; break;
    case 10: in.run = true; break;
    default: break;
  }
}

#ifndef __SWITCH__
/**
 * The bench: at each reference view, 5 s to settle, then the frame times for 10 s, unthrottled (no vsync).
 * Writes view,width,height,frames,mean_ms,p95_ms,fps_mean,fps_p5 to `out`, one row a view. Returns 0, or 1
 * if the views can't be read.
 */
int runBench(App& app, SDL_Window* win, const std::string& viewsFile, const std::string& out) {
  const nlohmann::json views = nlohmann::json::parse(readText(viewsFile), nullptr, false);
  if (!views.is_array() || views.empty()) {
    std::fprintf(stderr, "bench: can't read the views in %s\n", viewsFile.c_str());
    return 1;
  }
  SDL_GL_SetSwapInterval(0);
  std::ofstream csv(filePath(out));
  csv << "view,width,height,frames,mean_ms,p95_ms,fps_mean,fps_p5\n";
  const double freq = double(SDL_GetPerformanceFrequency());
  for (const auto& v : views) {
    const std::string name = v.value("name", "view");
    app.benchView(v.value("x", 0.0f), v.value("z", 0.0f), v.value("yaw", 0.0f), v.value("time", "12:00"), v.value("weather", "clear"));
    std::vector<double> ms;
    Uint64 start = SDL_GetPerformanceCounter(), last = start;
    int w = 0, h = 0;
    for (;;) {
      SDL_Event e;
      while (SDL_PollEvent(&e))
        if (e.type == SDL_QUIT) return 0;
      const Uint64 now = SDL_GetPerformanceCounter();
      const double secs = double(now - start) / freq, dt = double(now - last) / freq;
      last = now;
      if (secs > 15) break;
      drawableSize(win, &w, &h);
      app.frame(PadInput{}, float(std::min(dt, 0.1)), w, h);
      SDL_GL_SwapWindow(win);
      if (secs > 5) ms.push_back(dt * 1000);
    }
    std::sort(ms.begin(), ms.end());
    double sum = 0;
    for (double m : ms) sum += m;
    const double mean = ms.empty() ? 0 : sum / double(ms.size());
    const double p95 = ms.empty() ? 0 : ms[std::min(ms.size() - 1, size_t(double(ms.size()) * 0.95))];
    csv << name << ',' << w << ',' << h << ',' << ms.size() << ',' << mean << ',' << p95 << ',' << (mean > 0 ? 1000 / mean : 0) << ','
        << (p95 > 0 ? 1000 / p95 : 0) << '\n';
    csv.flush();
    std::printf("bench: %s %dx%d %zu frames, mean %.2f ms (%.0f fps), 95th %.2f ms\n", name.c_str(), w, h, ms.size(), mean,
                mean > 0 ? 1000 / mean : 0, p95);
    std::printf("memory: %s %s\n", name.c_str(), app.memoryReport().c_str());
  }
  return 0;
}
#endif

}  // namespace

int main(int argc, char** argv) {
#ifdef __SWITCH__
  romfsInit();
  // everything printed goes to a log on the card (the Switch has no console), so a failure says why
  // (the one before's kept beside it: how it ended is the last thing in it)
  constexpr const char* BEFORE = "sdmc:/switch/ardudwy/ardudwy-before.log";
  std::remove(BEFORE);
  std::rename("sdmc:/switch/ardudwy/ardudwy.log", BEFORE);
  std::freopen("sdmc:/switch/ardudwy/ardudwy.log", "w", stdout);
  std::freopen("sdmc:/switch/ardudwy/ardudwy.log", "a", stderr);
  setvbuf(stdout, nullptr, _IOLBF, 0);
  setvbuf(stderr, nullptr, _IONBF, 0);
  toCard = stdout->_write, stdout->_write = keepLog;
  if (std::ifstream was(BEFORE, std::ios::binary | std::ios::ate); was) {
    // (how it started and how it ended)
    const std::streamoff size = was.tellg();
    std::string line;
    was.seekg(0);
    while (was.tellg() < 8000 && std::getline(was, line)) std::printf("before: %s\n", line.c_str());
    if (const std::streamoff at = was.tellg(); at >= 0 && at < size - 3000) was.seekg(size - 3000), std::getline(was, line), std::puts("before: ...");
    while (std::getline(was, line)) std::printf("before: %s\n", line.c_str());
  }
  {
    u64 total = 0, used = 0;
    svcGetInfo(&total, InfoType_TotalMemorySize, CUR_PROCESS_HANDLE, 0);
    svcGetInfo(&used, InfoType_UsedMemorySize, CUR_PROCESS_HANDLE, 0);
    const AppletType type = appletGetAppletType();
    std::printf("ardudwy: memory %llu MB (%llu used), %s\n", (unsigned long long)(total >> 20), (unsigned long long)(used >> 20),
                type == AppletType_Application || type == AppletType_SystemApplication ? "full (title)" : "applet mode: launch from a title, not the album");
  }
#endif
  AppConfig cfg;
  cfg.worldDir = WORLD_DIR;
  cfg.fontFile = FONT_FILE;
  cfg.goodsFile = GOODS_FILE;
  cfg.tailor = true;
#ifdef __SWITCH__
  const Online network;
  mkdir("sdmc:/switch/ardudwy/save", 0777);
  cfg.saveDir = "sdmc:/switch/ardudwy/save/";  // kept on the card, beside the world
  // the console's line, typed on the Switch's own keyboard
  cfg.askText = [](const std::string& header) -> std::string {
    SwkbdConfig kbd;
    char out[801] = {0};  // (a letter can be four bytes)
    if (R_FAILED(swkbdCreate(&kbd, 0))) return "";
    swkbdConfigMakePresetDefault(&kbd);
    swkbdConfigSetHeaderText(&kbd, header.c_str());
    swkbdConfigSetGuideText(&kbd, "Say something, or /tp barmouth · /give all · /spawn plane · /time 21:00");
    swkbdConfigSetStringLenMax(&kbd, 200);
    const Result rc = swkbdShow(&kbd, out, sizeof out);
    swkbdClose(&kbd);
    return R_SUCCEEDED(rc) ? std::string(out) : std::string();
  };
#endif
  std::string serverFile;
  std::string logic = LOGIC_FILE, shot, splashShot, presses, bench, benchOut = "bench.csv";
  bool retina = false;  // (the bench at the screen's full sharpness, not the size asked for)
  bool sizeGiven = false;
  bool title = false;
  int frames = 120, width = 1280, height = 720;
  for (int k = 1; k < argc; k++) {
    const std::string a = argv[k];
    if (a == "--version") {  // (before any window: a check a build machine without a GPU can run)
      std::printf("Annwn 0.1.0\n");
      return 0;
    }
    if (a == "--world" && k + 1 < argc) cfg.worldDir = argv[++k];
    else if (a == "--server" && k + 1 < argc) serverFile = argv[++k];
    else if (a == "--region" && k + 1 < argc) cfg.region = argv[++k];  // (its world baked by ports/bake.sh --region)
    else if (a == "--logic" && k + 1 < argc) logic = argv[++k];
    else if (a == "--lang" && k + 1 < argc) {
      cfg.lang = argv[++k];
      cfg.langGiven = true;
    } else if (a == "--save" && k + 1 < argc) cfg.saveDir = argv[++k];
    else if (a == "--command" && k + 1 < argc) cfg.commands.push_back(argv[++k]);
    else if (a == "--yaw" && k + 1 < argc) {
      if (!numberArg("--yaw", argv[++k], cfg.startYaw)) return 2;
    } else if (a == "--at" && k + 2 < argc) {
      if (!numberArg("--at", argv[++k], cfg.startX) || !numberArg("--at", argv[++k], cfg.startZ)) return 2;
    } else if (a == "--shot" && k + 1 < argc) shot = argv[++k];
    else if (a == "--frames" && k + 1 < argc) {
      float f = 0;
      if (!numberArg("--frames", argv[++k], f) || f < 1) return 2;
      frames = int(f);
    }
    else if (a == "--press" && k + 1 < argc) presses = argv[++k];
    else if (a == "--splash-shot" && k + 1 < argc) splashShot = argv[++k];
    else if (a == "--time" && k + 1 < argc) {
      int h = 0, m = 0;
      std::sscanf(argv[++k], "%d:%d", &h, &m);
      cfg.startMinutes = float(h * 60 + m);
    }
    else if (a == "--size" && k + 1 < argc) sizeGiven = std::sscanf(argv[++k], "%dx%d", &width, &height) == 2;
    else if (a == "--bench") {
      // the frame time at each reference view (ports/views.json, or the file given)
      bench = k + 1 < argc && argv[k + 1][0] != '-' ? argv[++k] : BENCH_VIEWS;
      if (!sizeGiven) width = 1920, height = 1080;  // (the web game's render cap, unless --size)
    } else if (a == "--out" && k + 1 < argc) benchOut = argv[++k];
    else if (a == "--retina") retina = true;
    else if (a == "--title") title = true;  // (a picture of the title itself: the others go straight into the game)
  }
  cfg.straightIn = !title && (!shot.empty() || !splashShot.empty() || !bench.empty() || !cfg.commands.empty() || !std::isnan(cfg.startX));
  cfg.logicSource = readText(logic);
  if (cfg.logicSource.empty()) {
    std::fprintf(stderr, "can't read %s\n", logic.c_str());
    if (shot.empty() && bench.empty() && std::getenv("ARDUDWY_NO_DIALOG") == nullptr) sayProblem("Annwn can't read its rules (" + logic + "): the download is incomplete.");
    return 1;
  }

#ifndef __SWITCH__
  // saves and settings: in the player's own app folder (macOS ~/Library/Application Support/Ardudwy, Windows
  // %APPDATA%\Ardudwy), unless --save gave somewhere; not for a check run (a shot or the bench), which
  // mustn't move where the player's game resumes
#if !defined(__SWITCH__) && !defined(_WIN32)
  std::signal(SIGUSR1, wantFrame);
#endif
  if (cfg.saveDir.empty() && shot.empty() && bench.empty())
    if (char* pref = SDL_GetPrefPath("Ardudwy", "Ardudwy")) {
      cfg.saveDir = pref;
      SDL_free(pref);
    }
#endif
  // the map from a server: whose address and key are in this copy, or in a file
  const struct Leaving {
    ~Leaving() { mapfiles::leave(); }
  } leaving;
  const std::string home = cfg.worldDir;  // (the map this copy comes with, if there's no server)
  bool online = false;
  bool beside = false;  // (the server's only in a file put beside a game that has the maps: they're played from there, and it's for playing with others)
  if (cfg.worldDir == WORLD_DIR) {
#ifdef __SWITCH__
    if (argc > 0) onefile::open(argv[0]);  // (a friend's copy has whose it is after its end)
    mapfiles::Server server{onefile::server(), onefile::key(), keepDir()};
    if (serverFile.empty() && server.url.empty() && mapfiles::there(CARD + "server.txt")) serverFile = CARD + "server.txt", beside = mapfiles::there(cfg.worldDir + "pack.json");
#else
    mapfiles::Server server{onefile::server(), onefile::key(), keepDir()};
    if (const std::string there = besideLauncher(); !there.empty() && serverFile.empty() && server.url.empty() && mapfiles::there(there + "server.txt"))
      serverFile = there + "server.txt", beside = mapfiles::there(cfg.worldDir + "pack.json");
    if (serverFile.empty() && server.url.empty())
      if (char* base = SDL_GetBasePath()) {
        // a friend's copy of the Mac app has them here: the one kind of file an app's signature leaves out, so its being
        // put there (server/annwn.ts) doesn't break the app
        const auto own = nlohmann::json::parse(readText(std::string(base) + "friend.lproj/locversion.plist"), nullptr, false);
        if (own.is_object()) server.url = own.value("server", std::string()), server.key = own.value("key", std::string());
        else if (mapfiles::there(std::string(base) + "server.txt")) serverFile = std::string(base) + "server.txt", beside = mapfiles::there(cfg.worldDir + "pack.json");
        SDL_free(base);
      }
#endif
    if (!serverFile.empty()) {
      std::istringstream lines(readText(serverFile));
      lines >> server.url >> server.key;
    }
    if (!server.url.empty()) {
      if (server.url.back() != '/') server.url += '/';
#ifdef ARDUDWY_CONSOLE
      server.listed = true;
      server.most = uint64_t(4) << 30;
      server.piece = 256 * 1024;  // (fewer files on the card)
      server.askers = 3;          // (its https answers four at once: one's left for word of the others)
#else
      server.most = keepMost(server.keep);
#endif
      cfg.serverUrl = server.url;
      cfg.serverKey = server.key;
      if (!beside) try {
        mapfiles::join(server);
        cfg.worldDir = server.url + "map/world/";
        online = true;
      } catch (const std::exception& e) {
        std::string said = e.what();
#ifdef __SWITCH__
        if (!Online::connected()) said = "This Switch isn't connected to the internet, and Annwn's map comes from its server.";
#endif
        std::fprintf(stderr, "server: %s\n", said.c_str());
        if (shot.empty() && bench.empty() && std::getenv("ARDUDWY_NO_DIALOG") == nullptr) sayProblem(said);
        return 1;
      }
    }
  }
  const bool usual = online || home == WORLD_DIR;  // (not one given with --world)
  // a region's world, beside the one played
  auto worldFor = [&](const std::string& region) {
    if (region == (cfg.region.empty() ? "gogledd-cymru" : cfg.region)) return cfg.worldDir;
    std::string base = cfg.worldDir;
    while (!base.empty() && (base.back() == '/' || base.back() == '\\')) base.pop_back();
    base.resize(base.find_last_of("/\\") + 1);
    return base + (region == "gogledd-cymru" ? "world/" : "world-" + region + "/");
  };
  // a county joined on to the default world (its joined.json): played there, not as a world of its own
  auto joinedOn = [&](const std::string& region) {
    const auto joins = nlohmann::json::parse(readText(worldFor("gogledd-cymru") + "joined.json"), nullptr, false);
    if (!joins.is_array()) return false;
    return std::any_of(joins.begin(), joins.end(), [&](const nlohmann::json& j) { return j.value("region", std::string()) == region; });
  };
  // the region the game was left in (src/region/active.ts REGION_KEY, kept with the save), unless one's asked for
  if (cfg.region.empty() && usual && std::isnan(cfg.startX) && !cfg.saveDir.empty()) {
    std::string left = readText(cfg.saveDir + "ardudwy-region.json");
    if (left == "afallon") left = "avalon";  // (its name before: src/region/active.ts nowCalled)
    if ((left == "leicestershire" || left == "avalon") && !joinedOn(left)) {
      if (mapfiles::there(worldFor(left) + "pack.json")) {
        cfg.worldDir = worldFor(left);
        cfg.region = left;
      }
    }
  }
  // the game that comes with Avalon alone (no download of the whole map): it's what opens
  if (cfg.region.empty() && usual) {
    const auto there = [](const std::string& dir) { return mapfiles::there(dir + "pack.json"); };
    std::string alone = worldFor("avalon");
#ifndef __SWITCH__
    if (!there(alone)) alone = dataPath("world-avalon/", "ports/build/world-avalon/");  // (with no map found, it's not known beside what)
#endif
    if (!there(cfg.worldDir) && there(alone)) {
      cfg.worldDir = alone;
      cfg.region = "avalon";
    }
  }
#ifdef __SWITCH__
  if (!mapfiles::there(cfg.worldDir + "pack.json")) {
    const std::string said = "Annwn has no map. Put server.txt, from whoever runs the server, in the switch/ardudwy folder of the SD card (or a map in switch/ardudwy/world).";
    std::fprintf(stderr, "%s\n", said.c_str());
    sayProblem(said);
    return 1;
  }
#else
  // problems before the game starts are said in a box too (a program started from Finder or Explorer has no
  // console to read), unless it's a check run (a shot, the bench) or a build machine (ARDUDWY_NO_DIALOG)
  const bool dialogs = shot.empty() && bench.empty() && std::getenv("ARDUDWY_NO_DIALOG") == nullptr;
  // no world, no game: say where it looked
  if (!mapfiles::there(cfg.worldDir + "pack.json")) {
    std::string looked;
    for (const auto& p : dataPlaces("world/", "ports/build/world/")) looked += "\n  " + p;
    if (cfg.worldDir != WORLD_DIR) looked += "\n  " + cfg.worldDir;
    const std::string said = "Annwn can't find its world (looked in:" + looked + "\n). Download the full zip from the share.";
    std::fprintf(stderr, "%s\n", said.c_str());
    if (dialogs) sayProblem(said);
    return 1;
  }
#endif
#if defined(__APPLE__) && !defined(ARDUDWY_DESKTOP_GL)
  // OpenGL ES through ANGLE (on Metal), inside the app (Contents/Frameworks: ports/desktop/native.sh puts
  // it there): SDL told where it is. Without it, an OpenGL ES build can't start on a Mac (it says so)
  if (char* base = SDL_GetBasePath()) {
    const std::string frameworks = std::string(base) + "../Frameworks/";
    SDL_free(base);
    if (std::filesystem::exists(frameworks + "libEGL.dylib")) {
      SDL_SetHint(SDL_HINT_OPENGL_ES_DRIVER, "1");
      setenv("SDL_VIDEO_EGL_DRIVER", (frameworks + "libEGL.dylib").c_str(), 1);
      setenv("SDL_VIDEO_GL_DRIVER", (frameworks + "libGLESv2.dylib").c_str(), 1);
    }
  }
#endif
  fullSpeed();
  // Windows: sharp on a scaled screen (not stretched), and mouse look at the pointer speed set there, as a
  // browser's is (no effect elsewhere)
  SDL_SetHint(SDL_HINT_WINDOWS_DPI_AWARENESS, "permonitorv2");
#ifdef _WIN32
  SDL_SetHint(SDL_HINT_MOUSE_RELATIVE_SYSTEM_SCALE, "1");
  // (with that on, SDL 2.30 logs a line every time the mouse moves, hundreds a second. With the error output sent to a
  // file that took 7.7 ms a line on one PC, and the game fell a second and more behind. Warnings are still logged)
  SDL_LogSetPriority(SDL_LOG_CATEGORY_APPLICATION, SDL_LOG_PRIORITY_WARN);
#endif
  // a hidden check run (below) on a Mac: a background app, never brought to the front, nor in the Dock
  const bool hidden = !shot.empty() || std::getenv("ARDUDWY_HIDDEN") != nullptr;  // (a check: no window, no sound)
  if (hidden) SDL_SetHint(SDL_HINT_MAC_BACKGROUND_APP, "1");
  if (SDL_Init(SDL_INIT_VIDEO | SDL_INIT_GAMECONTROLLER) != 0) {
    std::fprintf(stderr, "SDL: %s\n", SDL_GetError());
    return 1;
  }
  // the sound (silent, not stopped, if there's no audio); a check run makes none, unless it's told where
  // (SDL_AUDIODRIVER=disk SDL_DISKAUDIOFILE=...: kept in a file, to look at)
  if (hidden) SDL_setenv("SDL_AUDIODRIVER", "dummy", 0);
  std::unique_ptr<Audio> audio;
  if (SDL_InitSubSystem(SDL_INIT_AUDIO) == 0) audio = std::make_unique<Audio>(SOUND_DIR);
  else std::printf("sound: %s\n", SDL_GetError());
  cfg.playVoices = [&audio](const float* voices, size_t count) {
    if (audio) audio->want(voices, count);
  };
#ifdef ARDUDWY_DESKTOP_GL
  // desktop OpenGL, core profile: 4.1 on macOS (its newest, and only forward-compatible), 3.3 or later elsewhere
  SDL_GL_SetAttribute(SDL_GL_CONTEXT_PROFILE_MASK, SDL_GL_CONTEXT_PROFILE_CORE);
#ifdef __APPLE__
  SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION, 4);
  SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION, 1);
  SDL_GL_SetAttribute(SDL_GL_CONTEXT_FLAGS, SDL_GL_CONTEXT_FORWARD_COMPATIBLE_FLAG);
#else
  SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION, 3);
  SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION, 3);
#endif
#else
  SDL_GL_SetAttribute(SDL_GL_CONTEXT_PROFILE_MASK, SDL_GL_CONTEXT_PROFILE_ES);
  SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION, 3);
  SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION, 0);
#endif
  SDL_GL_SetAttribute(SDL_GL_DEPTH_SIZE, 24);
  SDL_GL_SetAttribute(SDL_GL_DOUBLEBUFFER, 1);
  // on a desktop, a window you can resize, maximise or make full screen, at the screen's own sharpness,
  // opening maximised; a shot keeps the size it asked for
  Uint32 windowFlags = SDL_WINDOW_OPENGL;
#ifndef __SWITCH__
  if (shot.empty() && bench.empty()) windowFlags |= SDL_WINDOW_RESIZABLE | SDL_WINDOW_ALLOW_HIGHDPI | SDL_WINDOW_MAXIMIZED;
  if (retina) windowFlags |= SDL_WINDOW_ALLOW_HIGHDPI;
  // a shot never shows its window (the frame is read from the GL back buffer, not the screen), and the bench
  // doesn't either with ARDUDWY_HIDDEN: check runs that don't take over the desktop or the keyboard's focus
  if (hidden) windowFlags |= SDL_WINDOW_HIDDEN;
#endif
  SDL_Window* win = SDL_CreateWindow("Annwn", SDL_WINDOWPOS_CENTERED, SDL_WINDOWPOS_CENTERED, width, height, windowFlags);
  if (!win) {
    std::fprintf(stderr, "window: %s\n", SDL_GetError());
    return 1;
  }
  SDL_GLContext gl = SDL_GL_CreateContext(win);
#ifdef ARDUDWY_DESKTOP_GL
  const bool loaded = gl && gladLoadGL(reinterpret_cast<GLADloadfunc>(SDL_GL_GetProcAddress));
  const char* needs = "Annwn needs OpenGL 3.3 or later";
#else
  const bool loaded = gl && gladLoadGLES2(reinterpret_cast<GLADloadfunc>(SDL_GL_GetProcAddress));
  const char* needs = "Annwn needs OpenGL ES 3.0";
#endif
  if (!loaded) {
    // said plainly, and in a box where there's a desktop to show one (an old graphics driver, a VM)
    const char* offered = gl ? reinterpret_cast<const char*>(glGetString ? glGetString(GL_VERSION) : nullptr) : nullptr;
    const std::string said = std::string(needs) + " (this computer offers: " + (offered ? offered : "none") + "). " + SDL_GetError();
    std::fprintf(stderr, "%s\n", said.c_str());
    sayProblem(said, win);
    return 1;
  }
  SDL_GL_SetSwapInterval(hidden && shot.empty() ? 0 : 1);  // (a hidden run in real time: no screen to wait for, and macOS makes it)
#ifndef __SWITCH__
  bool slashPressed = false;
  std::string unsent;
  App* talker = nullptr;  // (the game, once it's made: whose chat it is)
  std::vector<std::string> history;
  size_t historyAt = 0;
  cfg.askText = [&](const std::string&) -> std::string {
    if (const char* given = std::getenv("ARDUDWY_CONSOLE_LINE")) return given;
    talker->chat = {true, slashPressed ? "/" : "", slashPressed ? 1u : 0u, 0};
    talker->chatTyped();
    historyAt = history.size();
    SDL_StartTextInput();
    return {};
  };
#endif
  std::printf("GL: %s / %s\n", glGetString(GL_RENDERER), glGetString(GL_VERSION));

  for (const std::string region : {"gogledd-cymru", "leicestershire", "avalon"}) {
    if (mapfiles::there(worldFor(region) + "pack.json")) cfg.installedWorlds += region + " ";
  }
#ifdef ARDUDWY_CONSOLE
#ifdef __SWITCH__
  const std::string thisFile = argc > 0 ? argv[0] : "", buildsDir = CARD + "builds/";
#else
  const char *as = std::getenv("ARDUDWY_RUNNING"), *shelf = std::getenv("ARDUDWY_BUILDS");  // (a check of it, not on a Switch)
  const std::string thisFile = as ? as : "", buildsDir = shelf ? shelf : "";
#endif
  // (started again for this build while someone was playing: straight back into the game, not to its title)
  const bool back = builds::startedAgain({buildsDir, "", "", ""}, builds::numberIn(thisFile));
  if (back) std::printf("started again for this build: straight in\n"), cfg.straightIn = true;
  auto newBuild = std::make_unique<NewBuild>(thisFile, buildsDir, cfg.serverUrl, cfg.serverKey);
  double againAt = 0;
  bool startAgain = false;
#endif
  // Going to another region, or another game: the same program and window, once the App you left has let its
  // world and its QuickJS runtime go.
  for (;;) {
  std::string travelTo;  // (flown past this region's edge: the region to start once this one's closed)
  try {
    // the logo while the world loads, with the web game's bar and its line of what's going on, redrawn as
    // the start gets on (App tells us how far, and which line)
    std::unique_ptr<App> made;
    {
      Splash splash(LOGO_FILE);
      Text text(cfg.fontFile);
      bool shotTaken = false;
      Uint64 drawn = SDL_GetPerformanceCounter();
      float reached = 0;
      std::string said;
      auto drawSplash = [&](float f, const std::string& line) {
        reached = f, said = line;
        int w = width, h = height;
        drawableSize(win, &w, &h);
        if (cfg.flight.scene > 0) {
          // flying between regions: still over the clouds, not back at the logo
          const Uint64 at = SDL_GetPerformanceCounter();
          App::driftCrossing(cfg.flight, float(at - drawn) / float(SDL_GetPerformanceFrequency()), float(w));
          drawn = at;
          glBindFramebuffer(GL_FRAMEBUFFER, 0);
          glViewport(0, 0, w, h);
          App::drawCrossing(text, cfg.flight, w, h);
          if (!shot.empty() && f >= 0.5f && !shotTaken) {
            savePpm(shot + ".flight.ppm", w, h);
            shotTaken = true;
          }
          SDL_GL_SwapWindow(win);
          SDL_PumpEvents();
          return;
        }
        splash.draw(w, h);
        const float sc = h / 720.0f, barW = std::min(380 * sc, w * 0.6f), top = h * 0.715f;
        text.begin(w, h);
        const char* phase = f < 0.02f ? "STARTING…" : f < 0.22f ? "READING WORLD INDEX…" :
                            f < 0.55f ? "LOADING NEARBY TERRAIN…" : f < 0.85f ? "PREPARING TRAFFIC…" :
                            f < 0.90f ? "LOADING TEXTURES…" : "PREPARING SCENERY…";
        text.write(phase, w / 2.0f, top, 13 * sc, glm::vec3(0.79f, 0.73f, 0.66f), 0.5f);
        text.rect((w - barW) / 2, top + 14 * sc, barW, 5 * sc, glm::vec3(1), 0.12f);
        text.rect((w - barW) / 2, top + 14 * sc, barW * std::clamp(f, 0.0f, 1.0f), 5 * sc, glm::vec3(0.784f, 0.063f, 0.18f));
        text.write(line, w / 2.0f, top + 44 * sc, 14 * sc, glm::vec3(0.91f, 0.86f, 0.81f), 0.5f);
        if (const auto p = mapfiles::progress(); p.trouble || p.fetched >= 1000000) {
          const std::string from = p.trouble ? "THE MAP'S SERVER ISN'T ANSWERING: TRYING AGAIN…" : std::to_string(p.fetched / 1000000) + " MB OF THE MAP DOWNLOADED";
          text.write(from, w / 2.0f, top + 68 * sc, 11 * sc, glm::vec3(0.79f, 0.73f, 0.66f), 0.5f);
        }
        text.end();
        if (!splashShot.empty() && !shotTaken && f >= 0.5f) {
          savePpm(splashShot, w, h);
          std::printf("saved %s\n", splashShot.c_str());
          shotTaken = true;
        }
        SDL_GL_SwapWindow(win);
        SDL_PumpEvents();  // (keep the window alive while the start is busy)
      };
      for (int k = 0; k < 2; k++) drawSplash(0, "Putting the kettle on…");  // both buffers, so it shows whichever is up
      cfg.progress = drawSplash;
      mapfiles::playing(false);
      const struct Waiting {
        ~Waiting() { mapfiles::whileWaiting({}); }
      } waiting;
      mapfiles::whileWaiting([&] { drawSplash(float(reached), std::string(said)); });
      const Uint64 began = SDL_GetPerformanceCounter();
      const LoadingSpeed quick;
      made = std::make_unique<App>(cfg);
      mapfiles::playing(true);
      std::printf("ready in %.1f s", double(SDL_GetPerformanceCounter() - began) / double(SDL_GetPerformanceFrequency()));
      std::printf(online ? ", %.1f MB from the server\n" : "\n", double(mapfiles::progress().fetched) / 1e6);
      cfg.progress = nullptr;
      cfg.flight = {};
    }
    App& app = *made;
#ifndef __SWITCH__
    talker = made.get();
#endif
#ifndef __SWITCH__
    if (!bench.empty()) return runBench(app, win, bench, benchOut);
#endif
    SDL_GameController* pad = nullptr;
    for (int k = 0; k < SDL_NumJoysticks() && !pad; k++)
      if (SDL_IsGameController(k)) pad = SDL_GameControllerOpen(k);
    // the keyboard, from the rules' keymap (src/input/keymap.ts): each key a controller button or an action
    std::vector<KeyBinding> keymap;
    for (const auto& k : nlohmann::json::parse(app.keymap(), nullptr, false)) {
      if (!k.is_object() || !k.contains("code")) continue;
      KeyBinding b{scancodeOf(k["code"].get<std::string>())};
      if (b.key == SDL_SCANCODE_UNKNOWN) continue;
      if (k.contains("button")) b.button = k["button"].get<int>();
      else if (k.contains("does")) b.does = k["does"].get<std::string>();
      keymap.push_back(b);
    }
    // a key going down: its button pressed, or its action (the map's zoom and the corner map are the app's)
    auto keyDown = [&keymap](PadInput& in, SDL_Scancode key) {
      for (const auto& b : keymap) {
        if (b.key != key) continue;
        if (b.button >= 0) pressButton(in, b.button);
        else if (b.does == "zoomIn") in.zoom++;
        else if (b.does == "zoomOut") in.zoom--;
        else if (b.does == "cornerMap") in.cornerMap = true;
        else if (b.does == "mapKey") in.mapKey = true;
        else in.keysPressed.push_back(b.does);
      }
      if (key == SDL_SCANCODE_ESCAPE) in.keysPressed.push_back("escape");  // (the app's: back a page, or away)
    };
    // the mouse: captured by a click in the game (it looks round, the buttons fire and aim), freed by Esc.
    // The click that captures it does nothing else (it isn't a shot) until it's let go. Not on the Switch,
    // whose touch screen SDL would otherwise pass off as a mouse.
    bool mouseHeld = SDL_GetRelativeMouseMode() == SDL_TRUE, fireDown = false, aimDown = false, captureClick = false;
    bool freeDrag = false;  // the left button held with the pointer free (the large map's drag)
#ifdef __SWITCH__
    const bool desktop = false;  // (the Switch: its controllers' buttons, always)
#else
    const bool desktop = true;  // (a desktop: the keys named with no controller connected, its buttons with one)
#endif
    float pointerX = -1, pointerY = -1;  // the pointer while the mouse is free (drawable pixels): the menu's
    auto toDrawable = [win](float x, float y, float& ox, float& oy) {  // (window points to drawable pixels)
      int ww = 1, wh = 1, dw = 1, dh = 1;
      SDL_GetWindowSize(win, &ww, &wh);
      drawableSize(win, &dw, &dh);
      ox = x * float(dw) / float(std::max(ww, 1));
      oy = y * float(dh) / float(std::max(wh, 1));
    };
    float mouseDX = 0, mouseDY = 0, wheelRemainder = 0;
    const bool logInput = std::getenv("ARDUDWY_LOG_INPUT") != nullptr;  // (a check: the input each frame)
    Uint64 last = SDL_GetPerformanceCounter();
    Pace pace;
    double refresh = 1.0 / 60;  // (how long the screen shows each frame)
    const auto seconds = [] { return double(SDL_GetPerformanceCounter()) / double(SDL_GetPerformanceFrequency()); };
    bool running = true;
    std::vector<std::string> pressList;
    for (size_t at = 0; !presses.empty() && at <= presses.size();) {
      const size_t comma = presses.find(',', at);
      pressList.push_back(presses.substr(at, comma == std::string::npos ? std::string::npos : comma - at));
      if (comma == std::string::npos) break;
      at = comma + 1;
    }
    int shotFrames = 0;
    bool gas = false;  // (scripted: the accelerator held from "gas" on)
    bool rise = false; // (scripted: A held from "rise" on, the free camera climbing, fast)
    std::set<std::string> scriptedMouse;
    std::vector<SDL_Scancode> scriptedHeld;  // (scripted: keys held from "hold:<code>" on)
    std::pair<int, int> scriptedPoint{0, 0};  // (scripted: where "point:x,y" last put the pointer)
    for (int frame = 0; running; frame++) {
      SDL_Event e;
      PadInput pressed;
      bool screenshot = false;
#ifndef __SWITCH__
      slashPressed = false;
      bool typing = app.chat.open;
#endif
      const bool editingMap = app.searchingMap();
      while (SDL_PollEvent(&e)) {
        if (e.type == SDL_QUIT) running = false;
        if (e.type == SDL_CONTROLLERDEVICEADDED && !pad) pad = SDL_GameControllerOpen(e.cdevice.which);
        // unplugged (or the Joy-Cons taken off): let it go, so the next one to come is picked up
        if (e.type == SDL_CONTROLLERDEVICEREMOVED && pad && e.cdevice.which == SDL_JoystickInstanceID(SDL_GameControllerGetJoystick(pad))) {
          SDL_GameControllerClose(pad);
          pad = nullptr;
          for (int k = 0; k < SDL_NumJoysticks() && !pad; k++)
            if (SDL_IsGameController(k)) pad = SDL_GameControllerOpen(k);
        }
        if (e.type == SDL_CONTROLLERBUTTONDOWN) {
          // pressed this frame: + opens and shuts the menu, the D-pad, A and B work it
          switch (labelled(e.cbutton.button)) {
            case SDL_CONTROLLER_BUTTON_START: pressed.plus = true; break;
            case SDL_CONTROLLER_BUTTON_Y: pressed.use = true; break;
            case SDL_CONTROLLER_BUTTON_BACK: pressed.fly = true; break;
            case SDL_CONTROLLER_BUTTON_X: pressed.x = true; break;
            case SDL_CONTROLLER_BUTTON_RIGHTSHOULDER: pressed.rb = true; break;
            case SDL_CONTROLLER_BUTTON_A: pressed.a = true; break;
            case SDL_CONTROLLER_BUTTON_B: pressed.b = true; break;
            // (with LB: the chat, and who's on for as long as they're held, below. As the web game's: src/input/gamepad.ts)
            case SDL_CONTROLLER_BUTTON_DPAD_UP:
              if (held(pad, SDL_CONTROLLER_BUTTON_LEFTSHOULDER) && !app.menuOpen() && !app.bigMapOpen()) pressed.keysPressed.push_back("console");
              else pressed.up = true;
              break;
            case SDL_CONTROLLER_BUTTON_DPAD_DOWN: pressed.down = !held(pad, SDL_CONTROLLER_BUTTON_LEFTSHOULDER) || app.menuOpen() || app.bigMapOpen(); break;
            case SDL_CONTROLLER_BUTTON_DPAD_LEFT: pressed.left = true; break;
            case SDL_CONTROLLER_BUTTON_DPAD_RIGHT: pressed.right = true; break;
            case SDL_CONTROLLER_BUTTON_RIGHTSTICK: pressed.summon = true; break;  // R3: your car, as the web pad's
            default: break;
          }
        }
#ifndef __SWITCH__
        if (e.type == SDL_KEYDOWN && !e.key.repeat) {
          const auto key = e.key.keysym;
          bool toggle = key.scancode == SDL_SCANCODE_F11;
#ifdef __APPLE__
          toggle |= key.scancode == SDL_SCANCODE_F && (key.mod & KMOD_GUI) && (key.mod & KMOD_CTRL);
#endif
          if (toggle) {
            const bool full = SDL_GetWindowFlags(win) & SDL_WINDOW_FULLSCREEN;
            if (SDL_SetWindowFullscreen(win, full ? 0 : SDL_WINDOW_FULLSCREEN_DESKTOP) != 0)
              SDL_LogWarn(SDL_LOG_CATEGORY_APPLICATION, "Fullscreen failed: %s", SDL_GetError());
            continue;
          }
        }
#endif
        if (e.type == SDL_KEYDOWN && e.key.keysym.scancode == SDL_SCANCODE_F10) {
          if (!e.key.repeat) screenshot = true;
          continue;
        }
#ifndef __SWITCH__
        if (app.chat.open) {
          auto& c = app.chat;
          // (from one letter to the next, whichever way: a letter can be several bytes)
          auto step = [&](size_t at, int way) {
            if (way < 0 ? at == 0 : at >= c.line.size()) return at;
            do at += size_t(way);
            while (at > 0 && at < c.line.size() && (static_cast<unsigned char>(c.line[at]) & 0xc0) == 0x80);
            return at;
          };
          auto put = [&](const std::string& text) {
            for (const char ch : text)
              if (static_cast<unsigned char>(ch) >= 32 && c.line.size() < 256) c.line.insert(c.caret++, 1, ch);
            app.chatTyped();
          };
          if (e.type == SDL_TEXTINPUT) put(e.text.text);
          if (e.type == SDL_MOUSEWHEEL) c.scroll += e.wheel.y * 3;
          if (e.type == SDL_KEYDOWN) {
            const auto key = e.key.keysym.scancode;
            const bool shortcut = e.key.keysym.mod & (KMOD_CTRL | KMOD_GUI);
            if (key == SDL_SCANCODE_TAB) app.chatTab(e.key.keysym.mod & KMOD_SHIFT);
            if (key == SDL_SCANCODE_V && shortcut)
              if (char* text = SDL_GetClipboardText()) {
                put(text);
                SDL_free(text);
              }
            const size_t was = historyAt;
            if (key == SDL_SCANCODE_UP && historyAt > 0) {
              if (historyAt == history.size()) unsent = c.line;
              --historyAt;
            }
            if (key == SDL_SCANCODE_DOWN && historyAt < history.size()) ++historyAt;
            if (historyAt != was) {
              c.line = historyAt == history.size() ? unsent : history[historyAt];
              c.caret = c.line.size();
              app.chatTyped();
            }
            if (key == SDL_SCANCODE_PAGEUP) c.scroll += 10;
            if (key == SDL_SCANCODE_PAGEDOWN) c.scroll -= 10;
            if (key == SDL_SCANCODE_LEFT) c.caret = step(c.caret, -1);
            if (key == SDL_SCANCODE_RIGHT) c.caret = step(c.caret, 1);
            if (key == SDL_SCANCODE_HOME) c.caret = 0;
            if (key == SDL_SCANCODE_END) c.caret = c.line.size();
            if ((key == SDL_SCANCODE_BACKSPACE && c.caret > 0) || (key == SDL_SCANCODE_DELETE && c.caret < c.line.size())) {
              const size_t to = step(c.caret, key == SDL_SCANCODE_DELETE ? 1 : -1), from = std::min(to, c.caret);
              c.line.erase(from, std::max(to, c.caret) - from);
              c.caret = from;
              app.chatTyped();
            }
            const bool send = key == SDL_SCANCODE_RETURN || key == SDL_SCANCODE_KP_ENTER;
            if (send || key == SDL_SCANCODE_ESCAPE || (key == SDL_SCANCODE_GRAVE && c.line.empty())) {
              if (send && !c.line.empty()) {
                app.submitLine(c.line);
                if (history.empty() || history.back() != c.line) history.push_back(c.line);
                if (history.size() > 100) history.erase(history.begin());
              }
              c = {};
              SDL_StopTextInput();
            }
          }
          continue;
        }
        if (e.type == SDL_KEYDOWN && !e.key.repeat && e.key.keysym.scancode == SDL_SCANCODE_SLASH) slashPressed = true;
#endif
        if (editingMap && e.type == SDL_TEXTINPUT) pressed.searchText += e.text.text;
        if (editingMap && e.type == SDL_KEYDOWN) {
          switch (e.key.keysym.scancode) {
            case SDL_SCANCODE_ESCAPE: pressed.b = true; break;
            case SDL_SCANCODE_UP: pressed.up = true; break;
            case SDL_SCANCODE_DOWN: pressed.down = true; break;
            case SDL_SCANCODE_RETURN: case SDL_SCANCODE_KP_ENTER: pressed.a = true; break;
            case SDL_SCANCODE_BACKSPACE: pressed.eraseLetter = true; break;
            default: break;
          }
          continue;
        }
        if (app.bigMapOpen() && e.type == SDL_KEYDOWN && e.key.keysym.scancode == SDL_SCANCODE_SLASH) {
          pressed.findPlace = true;
          continue;
        }
        if (e.type == SDL_KEYDOWN && app.menuOpen() &&
            (e.key.keysym.scancode == SDL_SCANCODE_UP || e.key.keysym.scancode == SDL_SCANCODE_DOWN ||
             e.key.keysym.scancode == SDL_SCANCODE_LEFT || e.key.keysym.scancode == SDL_SCANCODE_RIGHT)) {
          // Physical arrows always navigate, including OS repeats, independent of game bindings.
          pressed.up |= e.key.keysym.scancode == SDL_SCANCODE_UP;
          pressed.down |= e.key.keysym.scancode == SDL_SCANCODE_DOWN;
          pressed.left |= e.key.keysym.scancode == SDL_SCANCODE_LEFT;
          pressed.right |= e.key.keysym.scancode == SDL_SCANCODE_RIGHT;
        } else if (e.type == SDL_KEYDOWN && !e.key.repeat) {
          keyDown(pressed, e.key.keysym.scancode);
          // the menu's own keys: Enter chooses and Backspace goes back (as A and B; the arrows move in it: App)
          if (e.key.keysym.scancode == SDL_SCANCODE_RETURN) pressed.a = true;
          if (e.key.keysym.scancode == SDL_SCANCODE_BACKSPACE) pressed.b = true;
          // Esc opens the menu: the pointer's freed to use it, and a click in the game takes it again
          if (e.key.keysym.scancode == SDL_SCANCODE_ESCAPE && mouseHeld) {
            SDL_SetRelativeMouseMode(SDL_FALSE);
            mouseHeld = fireDown = aimDown = captureClick = false;
          }
        }
#ifndef __SWITCH__
        const bool touch = (e.type == SDL_MOUSEBUTTONDOWN || e.type == SDL_MOUSEBUTTONUP) ? e.button.which == SDL_TOUCH_MOUSEID
                           : e.type == SDL_MOUSEMOTION ? e.motion.which == SDL_TOUCH_MOUSEID
                           : e.type == SDL_MOUSEWHEEL ? e.wheel.which == SDL_TOUCH_MOUSEID : false;
        if (!touch) {
          if (e.type == SDL_MOUSEBUTTONDOWN && !mouseHeld && (app.menuOpen() || app.bigMapOpen()) && e.button.button == SDL_BUTTON_LEFT) {
            toDrawable(float(e.button.x), float(e.button.y), pointerX, pointerY);
            pressed.click = true;  // (the menu's: it's used with the pointer free)
            if (e.button.clicks >= 2) pressed.doubleClick = true;  // (the large map's "go there", as the web game's)
          }
          if (e.type == SDL_MOUSEBUTTONDOWN && !mouseHeld && app.bigMapOpen() && e.button.button == SDL_BUTTON_RIGHT) {
            toDrawable(float(e.button.x), float(e.button.y), pointerX, pointerY);
            pressed.rightClick = true;  // (the large map's waypoint, as the web game's)
          }
          if (e.type == SDL_MOUSEBUTTONDOWN && !mouseHeld && e.button.button == SDL_BUTTON_LEFT) freeDrag = true;
          if (e.type == SDL_MOUSEBUTTONDOWN) {
            if (!mouseHeld && !app.menuOpen() && !app.bigMapOpen()) {  // (not while the menu or map's up: used with the pointer free)
              if (shot.empty()) SDL_SetRelativeMouseMode(SDL_TRUE);
              mouseHeld = captureClick = true;
            } else if (mouseHeld && e.button.button == SDL_BUTTON_LEFT) fireDown = true;
            else if (mouseHeld && e.button.button == SDL_BUTTON_RIGHT) aimDown = true;
          }
          if (e.type == SDL_MOUSEBUTTONUP) {
            if (e.button.button == SDL_BUTTON_LEFT) fireDown = freeDrag = false;
            if (e.button.button == SDL_BUTTON_RIGHT) aimDown = false;
            captureClick = false;
          }
          if (e.type == SDL_MOUSEMOTION && mouseHeld) {
            mouseDX += float(e.motion.xrel);
            mouseDY += float(e.motion.yrel);
          }
          if (e.type == SDL_MOUSEMOTION && !mouseHeld) toDrawable(float(e.motion.x), float(e.motion.y), pointerX, pointerY);
          if (e.type == SDL_MOUSEWHEEL) {
            float delta = float(e.wheel.y);
#if SDL_VERSION_ATLEAST(2, 0, 18)
            if (e.wheel.preciseY != 0) delta = e.wheel.preciseY;
#endif
            if (app.menuOpen()) {
              wheelRemainder = 0;
              pressed.menuWheel += delta;
            } else {
              if (delta * wheelRemainder < 0) wheelRemainder = 0;
              wheelRemainder += delta;
              const int clicks = int(wheelRemainder);
              pressed.wheel += clicks;
              wheelRemainder -= clicks;
            }
          }
        }
#endif
      }
      const Uint64 now = SDL_GetPerformanceCounter();
      const float dt = shot.empty() ? float(now - last) / float(SDL_GetPerformanceFrequency()) : 1 / 60.0f;
      last = now;

      PadInput in = pressed;
      // scripted presses: one every 4 frames from frame 10
      if (!presses.empty() && frame >= 10 && frame % 4 == 0 && (frame - 10) / 4 < int(pressList.size())) {
        const std::string& p = pressList[size_t((frame - 10) / 4)];
        in.plus |= p == "plus";
        in.a |= p == "a";
        in.b |= p == "b";
        in.up |= p == "up";
        in.down |= p == "down";
        in.left |= p == "left";
        in.right |= p == "right";
        in.use |= p == "y";
        in.x |= p == "x";
        in.rb |= p == "rb";
        in.summon |= p == "summon";
        in.fly |= p == "fly";
#ifndef __SWITCH__
        if (p == "key:Slash") slashPressed = true;
#endif
        if (p.rfind("key:", 0) == 0) keyDown(in, scancodeOf(p.substr(4)));  // a key, by its code: key:KeyM
        if (p.rfind("hold:", 0) == 0) scriptedHeld.push_back(scancodeOf(p.substr(5)));  // held from then on
        if (p.rfind("up:", 0) == 0) {  // a held key let go: up:KeyW
          const SDL_Scancode k = scancodeOf(p.substr(3));
          scriptedHeld.erase(std::remove(scriptedHeld.begin(), scriptedHeld.end(), k), scriptedHeld.end());
        }
        for (const char* b : {"fire", "aim"}) {  // the mouse's buttons, held from "hold:fire" to "up:fire"
          if (p == std::string("hold:") + b) scriptedMouse.insert(b);
          if (p == std::string("up:") + b) scriptedMouse.erase(b);
        }
        if (p.rfind("point:", 0) == 0) {  // the pointer moved to x by y (window points), as a real move: point:640x338
          SDL_Event m{};
          m.type = SDL_MOUSEMOTION;
          std::sscanf(p.c_str() + 6, "%dx%d", &m.motion.x, &m.motion.y);
          scriptedPoint = {m.motion.x, m.motion.y};
          SDL_PushEvent(&m);
        }
        if (p.rfind("type:", 0) == 0) {  // letters typed, as from a real keyboard: type:/spawn
          SDL_Event t{};
          t.type = SDL_TEXTINPUT;
          std::snprintf(t.text.text, sizeof t.text.text, "%s", p.c_str() + 5);
          SDL_PushEvent(&t);
        }
        if (p.rfind("tap:", 0) == 0) {  // a key gone down, through the same events as a real one: tap:Tab
          SDL_Event k{};
          k.type = SDL_KEYDOWN;
          k.key.keysym.scancode = scancodeOf(p.substr(4));
          SDL_PushEvent(&k);
        }
        if (p == "click" || p == "dblclick" || p == "release") {  // the left mouse button, through the same events as a real one
          SDL_Event m{};
          m.type = p == "release" ? SDL_MOUSEBUTTONUP : SDL_MOUSEBUTTONDOWN;
          m.button.clicks = p == "dblclick" ? 2 : 1;  // (the second press of a double-click)
          m.button.button = SDL_BUTTON_LEFT;
          m.button.which = 0;
          m.button.x = scriptedPoint.first;  // (where the scripted pointer last went)
          m.button.y = scriptedPoint.second;
          SDL_PushEvent(&m);
        }
        if (p == "wheelDown" || p == "wheelUp") in.wheel += p == "wheelDown" ? -1 : 1;
        gas |= p == "gas";
        rise |= p == "rise";
      }
      in.moveX = axis(pad, SDL_CONTROLLER_AXIS_LEFTX);
      in.moveY = axis(pad, SDL_CONTROLLER_AXIS_LEFTY);
      in.lookX = axis(pad, SDL_CONTROLLER_AXIS_RIGHTX);
      in.lookY = axis(pad, SDL_CONTROLLER_AXIS_RIGHTY);
      in.throttle = axis(pad, SDL_CONTROLLER_AXIS_TRIGGERRIGHT);
      in.brake = axis(pad, SDL_CONTROLLER_AXIS_TRIGGERLEFT);
      in.run = held(pad, SDL_CONTROLLER_BUTTON_LEFTSTICK);  // L3, as the web game's pad (B talks)
      in.jump = held(pad, SDL_CONTROLLER_BUTTON_A);
      in.sink = held(pad, SDL_CONTROLLER_BUTTON_B);
      in.lb = held(pad, SDL_CONTROLLER_BUTTON_LEFTSHOULDER);
      if (in.lb && held(pad, SDL_CONTROLLER_BUTTON_DPAD_DOWN) && !app.menuOpen() && !app.bigMapOpen()) in.keysHeld.push_back("players");
      // the keys held: buttons as the controller's, actions for the rules to read for what you're doing
      const Uint8* keys = SDL_GetKeyboardState(nullptr);
      for (const auto& b : keymap) {
        if (editingMap) break;
        if (!keys[b.key] && std::find(scriptedHeld.begin(), scriptedHeld.end(), b.key) == scriptedHeld.end()) continue;
        if (b.button >= 0) holdButton(in, b.button);
        else if (b.does != "zoomIn" && b.does != "zoomOut" && b.does != "cornerMap" && b.does != "mapKey") in.keysHeld.push_back(b.does);
      }
      for (const auto& b : scriptedMouse) in.keysHeld.push_back(b);
      if (mouseHeld && !captureClick) {
        if (fireDown) in.keysHeld.push_back("fire");
        if (aimDown) in.keysHeld.push_back("aim");
      }
      in.mouseDX = mouseDX;
      in.mouseDY = mouseDY;
      in.pointerX = pointerX;
      in.pointerY = pointerY;
      in.drag = freeDrag && !mouseHeld;
      // the hints name the keys with no controller connected, its buttons once one is (and again when it's gone)
      in.keyboard = desktop && !pad;
      in.away = desktop && shot.empty() && bench.empty() && !(SDL_GetWindowFlags(win) & SDL_WINDOW_INPUT_FOCUS);
      // the large map, as the menu: the mouse freed to point, drag and zoom on it (the cursor shown)
      if (app.bigMapOpen() && mouseHeld) {
        SDL_SetRelativeMouseMode(SDL_FALSE);
        mouseHeld = fireDown = aimDown = captureClick = false;
      }
      mouseDX = mouseDY = 0;
      if (logInput && (in.pointerX >= 0 || in.click)) std::printf("pointer %d: %.0f,%.0f%s\n", frame, in.pointerX, in.pointerY, in.click ? " click" : "");
      if (logInput && !in.keysHeld.empty()) {
        std::string held;
        for (const auto& k : in.keysHeld) held += " " + k;
        std::printf("input %d:%s\n", frame, held.c_str());
      }
      if (gas) in.throttle = 1;
      if (rise) in.jump = in.run = true;

      int w = width, h = height;
      drawableSize(win, &w, &h);
      // minimised: nothing to draw (and no aspect to draw it at) until it's back. But a world with others in it goes on,
      // and you in it (you fall, burn and are shot at, and they see you): a small picture nobody sees, thirty times a second
      const bool minimised = w <= 0 || h <= 0 || (SDL_GetWindowFlags(win) & SDL_WINDOW_MINIMIZED);
      if (minimised && !app.carriesOn()) {
        cfg.playVoices(nullptr, 0);
        SDL_Delay(16);
        continue;
      }
      if (minimised) w = 160, h = 90;
      const double began = seconds();
      if (frame % 120 == 0) {  // (the display it's on now: the window can be moved to another)
        SDL_DisplayMode shown;
        if (SDL_GetCurrentDisplayMode(std::max(0, SDL_GetWindowDisplayIndex(win)), &shown) == 0 && shown.refresh_rate > 0) {
          app.setRefresh(shown.refresh_rate);
          refresh = 1.0 / shown.refresh_rate;
        }
      }
#ifndef __SWITCH__
      if (typing) {
        in = PadInput{};
        in.keyboard = true;
        fireDown = aimDown = captureClick = false;
      }
#endif
      app.frame(in, dt, w, h);
      if (screenshot) {
        const auto stamp = std::chrono::duration_cast<std::chrono::milliseconds>(
            std::chrono::system_clock::now().time_since_epoch()).count();
        const std::string path = cfg.saveDir + "Annwn-" + std::to_string(stamp) + ".ppm";
        savePpm(path, w, h);
        std::printf("framebuffer: %s\n", path.c_str());
      }
      if (app.searchingMap() != editingMap) {
        if (app.searchingMap()) SDL_StartTextInput();
        else SDL_StopTextInput();
      }
      if (app.quit()) running = false;
#ifdef ARDUDWY_CONSOLE
      if (newBuild && newBuild->come() && !againAt) {
        againAt = seconds() + 4;
        app.tell("There's a new build of Annwn: starting again to get it.");
        std::printf("a new build's up: starting again for it\n");
      }
      if (againAt && seconds() > againAt) running = false, startAgain = true;
#endif
      if (!app.travelTo().empty()) {
        travelTo = app.travelTo();
        cfg.flight = app.crossing();
      }
      if (!app.restart().empty()) {
        travelTo = app.restart();
        cfg.flight = {};
      }
#if !defined(__SWITCH__) && !defined(_WIN32)
      if (frameWanted) {  // (kill -USR1: the frame as the player sees it, read back from the game itself)
        frameWanted = 0;
        const std::string dir = cfg.saveDir;
        savePpm(dir + "frame.ppm", w, h);
        std::ofstream(filePath(dir + "frame.txt")) << app.view().x << " " << app.view().z << " " << app.view().place << "\n";
      }
#endif
      // (a check: ARDUDWY_FILM=<frame>:<every> keeps a run of frames too, to look at something moving)
      if (static const char* film = std::getenv("ARDUDWY_FILM"); film && !shot.empty()) {
        int from = 0, every = 1;
        std::sscanf(film, "%d:%d", &from, &every);
        if (frame >= from && (frame - from) % std::max(every, 1) == 0) {
          char n[16];
          std::snprintf(n, sizeof n, ".%05d.ppm", frame);
          savePpm(shot + n, w, h);
        }
      }
      if (!shot.empty() && app.worldReady()) shotFrames++;  // (counted once the world is up)
      if (!shot.empty() && shotFrames >= frames) {
        savePpm(shot, w, h);
        std::printf("saved %s (%dx%d) at %.0f, %.0f: %s\n", shot.c_str(), w, h, app.view().x, app.view().z, app.view().place.c_str());
        running = false;
      }
      if (minimised) {  // (not shown: a window that isn't on the screen can keep whoever draws in it waiting a second)
        glFlush();
        if (const double left = 1.0 / 30 - (seconds() - began); left > 0) SDL_Delay(Uint32(left * 1000));
        continue;
      }
      if (app.fpsLimit() && shot.empty()) {
        glFlush();  // (the graphics card gets on with it meanwhile)
        for (double left; (left = pace.until(refresh) - seconds()) > 0;) SDL_Delay(left > 0.002 ? Uint32(left * 1000 - 1) : 0);
      }
      SDL_GL_SwapWindow(win);
      pace.shown(seconds(), app.fpsLimit());
    }
    if (pad) SDL_GameControllerClose(pad);
    cfg.playVoices(nullptr, 0);  // (off to another region: quiet while it loads)
  } catch (const std::exception& ex) {
    std::fprintf(stderr, "error: %s\n", ex.what());
    std::fflush(stdout);
    // said on the screen too, unless it's a check run (a shot or the bench)
    if (shot.empty() && bench.empty()) sayProblem(std::string("Annwn stopped: ") + ex.what(), win);
    SDL_Quit();
    return 1;
  }
    if (travelTo.empty()) break;
    if (joinedOn(travelTo)) travelTo = "gogledd-cymru";
    {
      const std::string world = worldFor(travelTo);  // (before the region's changed: it's read there)
      cfg.worldDir = world;
      cfg.region = travelTo;
      std::printf("travel: to %s (%s)\n", travelTo.c_str(), world.c_str());
    }
    cfg.startX = cfg.startZ = cfg.startYaw = NAN;
    cfg.startMinutes = -1;
#ifdef ARDUDWY_CONSOLE
    if (back) cfg.straightIn = false;  // (that was for the first of them)
#endif
    cfg.commands.clear();
    presses.clear();
  }
  SDL_GL_DeleteContext(gl);
  SDL_DestroyWindow(win);
  audio.reset();
  SDL_Quit();
#ifdef ARDUDWY_CONSOLE
  // nothing of it still going once it's over: whatever's being asked is given up
  net::stop(true);
  newBuild.reset();
  mapfiles::leave();
  const bool clear = Worker::allOver(20);
  std::printf("over: %s%s\n", clear ? "nothing left going" : "something's still going", startAgain ? ", and to the launcher" : "");
#endif
#ifdef __SWITCH__
  romfsExit();
  if (startAgain && envHasNextLoad()) envSetNextLoad(LAUNCHER.c_str(), ("\"" + LAUNCHER + "\"").c_str());
  std::fflush(stdout);
  if (!clear) svcExitProcess();  // (back to the console's own menu)
#endif
  return 0;
}
