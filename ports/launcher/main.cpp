// The launcher: a small program that's put on a machine once. Each time it's opened it asks the server for the latest build
// of the game, fetches it if it's new, checks it's signed by whoever makes Annwn (builds.cpp), and starts it. If the server
// can't be asked it starts the one it has. It's apart from the game so that no build of the game can ever stop it.
//
// server.txt (the server's address, and your key on the next line) is beside it, or on a Switch in switch/ardudwy/.
#include <SDL.h>

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <ctime>
#include <map>
#include <sstream>
#include <string>
#include <vector>

#include "builds.h"
#include "files.h"
#include "net.h"
#include "publickey.h"
#include "threads.h"

#define STB_TRUETYPE_IMPLEMENTATION
#define STBTT_STATIC
#include "stb_truetype.h"
#define STB_IMAGE_IMPLEMENTATION
#define STB_IMAGE_STATIC
#define STBI_ONLY_PNG
#include "stb_image.h"

#if defined(__SWITCH__)
#include <switch.h>
#include <sys/stat.h>
#elif defined(_WIN32)
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include "onefile.h"
#else
#include <crt_externs.h>
#include <spawn.h>
#include <sys/wait.h>
#endif

namespace {

constexpr float WIDE = 1280, HIGH = 720;  // what it's laid out on, whatever the window

/** Where things are on this machine. */
struct Places {
  std::string beside;  // the folder the launcher's in: server.txt, and the maps if they're there
  std::string own;     // what it draws with
  std::string kept;    // the builds
};

#ifdef __SWITCH__
struct System {
  PadState pad{};
  System() {
    romfsInit();
    std::freopen("sdmc:/switch/ardudwy/launcher.log", "w", stdout);
    std::freopen("sdmc:/switch/ardudwy/launcher.log", "a", stderr);
    setvbuf(stdout, nullptr, _IOLBF, 0);
    if (R_FAILED(socketInitializeDefault())) std::puts("no sockets");
    sslInitialize(2);
    nifmInitialize(NifmServiceType_User);
    padConfigureInput(1, HidNpadStyleSet_NpadStandard);
    padInitializeDefault(&pad);
  }
  ~System() {
    net::hangUp();
    nifmExit();
    sslExit();
    socketExit();
    romfsExit();
  }
  Places places() const {
    mkdir("sdmc:/switch/ardudwy/builds", 0777);
    return {"sdmc:/switch/ardudwy/", "romfs:/", "sdmc:/switch/ardudwy/builds/"};
  }
  /** Why the game couldn't run here, whatever the build: "" if it could. */
  std::string cannot() const {
    const AppletType type = appletGetAppletType();
    if (type != AppletType_Application && type != AppletType_SystemApplication)
      return "There isn't the memory for Annwn from the Album. Open the Homebrew Menu by holding R as you start a game.";
    return "";
  }
  /** What's to be told of a server that didn't answer. */
  std::string offline(const std::string& why) const {
    NifmInternetConnectionType type;
    u32 strength = 0;
    NifmInternetConnectionStatus status;
    const bool on = R_SUCCEEDED(nifmGetInternetConnectionStatus(&type, &strength, &status)) && status == NifmInternetConnectionStatus_Connected;
    return on ? why : "This Switch isn't on the internet.";
  }
  bool start(const Places&, const builds::Shelf& shelf, const builds::Build& b) {
    const std::string at = shelf.file(b);
    return envHasNextLoad() && R_SUCCEEDED(envSetNextLoad(at.c_str(), ("\"" + at + "\"").c_str()));  // (once this one's over)
  }
};
constexpr const char *SYSTEM = "switch", *ENDING = ".nro", *GO = "A", *BEFORE = "L", *CLOSE = "+";
#else
struct System {
  Places places() const {
    Places p;
    if (char* base = SDL_GetBasePath()) {
      p.beside = p.own = base;
      SDL_free(base);
    }
#ifdef __APPLE__
    // (its own folder's inside the app: what's beside it is beside the app)
    const size_t app = p.beside.rfind(".app/Contents/");
    if (app != std::string::npos) p.beside.resize(p.beside.rfind('/', app) + 1);
#endif
    if (char* pref = SDL_GetPrefPath("Ardudwy", "Ardudwy")) {
      p.kept = std::string(pref) + "builds/";
      SDL_free(pref);
      std::error_code no;
      std::filesystem::create_directories(filePath(p.kept), no);
    }
    if (const char* there = std::getenv("ANNWN_BUILDS")) p.kept = there;  // (a check, with a shelf of its own)
    return p;
  }
  std::string cannot() const { return ""; }
  std::string offline(const std::string& why) const { return why; }
#ifdef _WIN32
  bool start(const Places& p, const builds::Shelf& shelf, const builds::Build& b) {
    const std::wstring at = filePath(shelf.file(b)).wstring(), beside = filePath(p.beside).wstring();
    SetEnvironmentVariableW(L"ANNWN_BESIDE", beside.c_str());
    std::wstring line = L"\"" + at + L"\"";
    STARTUPINFOW how{};
    how.cb = sizeof how;
    PROCESS_INFORMATION is{};
    if (!CreateProcessW(at.c_str(), line.data(), nullptr, nullptr, FALSE, 0, nullptr, nullptr, &how, &is)) return false;
    AllowSetForegroundWindow(is.dwProcessId);
    CloseHandle(is.hThread);
    CloseHandle(is.hProcess);
    return true;
  }
#else
  static bool run(std::vector<std::string> words, bool wait) {
    std::vector<char*> args;
    for (auto& w : words) args.push_back(w.data());
    args.push_back(nullptr);
    pid_t pid = 0;
    int how = 0;
    if (posix_spawn(&pid, args[0], nullptr, nullptr, args.data(), *_NSGetEnviron()) != 0) return false;
    return !wait || (waitpid(pid, &how, 0) == pid && WIFEXITED(how) && WEXITSTATUS(how) == 0);
  }
  bool start(const Places& p, const builds::Shelf& shelf, const builds::Build& b) {
    // (an app's a folder: unpacked once, beside its zip, and only called by its number when it's all there)
    const std::string to = shelf.dir + std::to_string(b.number), half = to + ".unpacking", app = to + "/Annwn.app/Contents/MacOS/Annwn";
    std::error_code no;
    if (!std::filesystem::exists(app, no)) {
      std::filesystem::remove_all(half, no);
      std::filesystem::remove_all(to, no);
      if (!run({"/usr/bin/ditto", "-x", "-k", shelf.file(b), half}, true)) return false;
      std::filesystem::rename(half, to, no);
      if (no) return false;
    }
    setenv("ANNWN_BESIDE", p.beside.c_str(), 1);
    return run({app}, false);
  }
#endif
};
#ifdef _WIN32
constexpr const char *SYSTEM = "windows", *ENDING = ".exe";
#else
constexpr const char *SYSTEM = "mac", *ENDING = ".zip";
#endif
constexpr const char *GO = "Enter", *BEFORE = "Shift", *CLOSE = "Esc";
#endif

/** The window, and drawing in it. */
class Page {
 public:
  Page(const std::string& font, const std::string& logo, bool seen) {
#ifdef __SWITCH__
    (void)seen;
    win_ = SDL_CreateWindow("Annwn", 0, 0, 1280, 720, SDL_WINDOW_SHOWN);
#else
    win_ = SDL_CreateWindow("Annwn", SDL_WINDOWPOS_CENTERED, SDL_WINDOWPOS_CENTERED, 800, 450, (seen ? SDL_WINDOW_SHOWN : SDL_WINDOW_HIDDEN) | SDL_WINDOW_ALLOW_HIGHDPI);
#endif
    if (win_) r_ = SDL_CreateRenderer(win_, -1, SDL_RENDERER_ACCELERATED | SDL_RENDERER_PRESENTVSYNC);
    if (win_ && !r_) r_ = SDL_CreateRenderer(win_, -1, SDL_RENDERER_SOFTWARE);
    if (!r_) return;
    font_ = font;
    if (font_.empty() || !stbtt_InitFont(&face_, reinterpret_cast<const unsigned char*>(font_.data()), 0)) font_.clear();
    int n = 0;
    logo_ = stbi_load_from_memory(reinterpret_cast<const unsigned char*>(logo.data()), int(logo.size()), &logoW_, &logoH_, &n, 4);
  }
  ~Page() {
    for (auto& [_, t] : words_) SDL_DestroyTexture(t.first);
    if (picture_) SDL_DestroyTexture(picture_);
    stbi_image_free(logo_);
    if (r_) SDL_DestroyRenderer(r_);
    if (win_) SDL_DestroyWindow(win_);
  }
  bool good() const { return r_ != nullptr; }
  void begin() {
    int w = 0, h = 0;
    SDL_GetRendererOutputSize(r_, &w, &h);
    const float s = std::min(float(w) / WIDE, float(h) / HIGH);
    if (s != scale_) {  // (letters are made at the size they're drawn)
      for (auto& [_, t] : words_) SDL_DestroyTexture(t.first);
      words_.clear();
      if (picture_) SDL_DestroyTexture(picture_), picture_ = nullptr;
      scale_ = s;
    }
    SDL_SetRenderDrawColor(r_, 13, 17, 21, 255);
    SDL_RenderClear(r_);
  }
  void show() { SDL_RenderPresent(r_); }
  void save(const std::string& file) {
    int w = 0, h = 0;
    SDL_GetRendererOutputSize(r_, &w, &h);
    if (SDL_Surface* s = SDL_CreateRGBSurfaceWithFormat(0, w, h, 24, SDL_PIXELFORMAT_BGR24)) {
      if (SDL_RenderReadPixels(r_, nullptr, SDL_PIXELFORMAT_BGR24, s->pixels, s->pitch) == 0) SDL_SaveBMP(s, file.c_str());
      SDL_FreeSurface(s);
    }
  }
  void block(float x, float y, float w, float h, SDL_Color c) {
    SDL_SetRenderDrawColor(r_, c.r, c.g, c.b, c.a);
    const SDL_FRect at{x * scale_, y * scale_, w * scale_, h * scale_};
    SDL_RenderFillRectF(r_, &at);
  }
  void logo(float x, float y, float size) {
    const int px = int(size * scale_);
    if (!logo_ || px < 1) return;
    if (!picture_) {  // (shrunk here, each spot the middle of all it covers: the card would skip some)
      std::vector<unsigned char> out(size_t(px) * size_t(px) * 4);
      for (int j = 0; j < px; j++)
        for (int i = 0; i < px; i++) {
          const int x0 = i * logoW_ / px, x1 = std::max((i + 1) * logoW_ / px, x0 + 1), y0 = j * logoH_ / px, y1 = std::max((j + 1) * logoH_ / px, y0 + 1);
          unsigned sum[4] = {};
          for (int v = y0; v < y1; v++)
            for (int u = x0; u < x1; u++) {
              const unsigned char* p = logo_ + (v * logoW_ + u) * 4;
              for (int c = 0; c < 3; c++) sum[c] += unsigned(p[c]) * p[3];
              sum[3] += p[3];
            }
          unsigned char* to = &out[size_t(j * px + i) * 4];
          for (int c = 0; c < 3; c++) to[c] = static_cast<unsigned char>(sum[3] ? sum[c] / sum[3] : 0);
          to[3] = static_cast<unsigned char>(sum[3] / unsigned((x1 - x0) * (y1 - y0)));
        }
      picture_ = texture(out, px, px);
    }
    const SDL_FRect at{x * scale_, y * scale_, float(px), float(px)};
    SDL_RenderCopyF(r_, picture_, nullptr, &at);
  }
  /** A line of words, its middle at x. */
  void say(const std::string& text, float x, float y, float size, SDL_Color c) {
    if (font_.empty() || text.empty()) return;
    const auto key = std::make_pair(text, size);
    auto at = words_.find(key);
    if (at == words_.end()) {
      if (words_.size() > 60) {
        for (auto& [_, t] : words_) SDL_DestroyTexture(t.first);
        words_.clear();
      }
      at = words_.emplace(key, line(text, size * scale_)).first;
    }
    auto [t, to] = at->second;
    if (!t) return;
    SDL_SetTextureColorMod(t, c.r, c.g, c.b);
    SDL_SetTextureAlphaMod(t, c.a);
    to.x = std::round(x * scale_ - to.w / 2), to.y = std::round(y * scale_);
    SDL_RenderCopyF(r_, t, nullptr, &to);
  }
  /** As many lines as it takes. */
  void sayAll(const std::string& text, float x, float y, float size, SDL_Color c, float most) {
    std::istringstream words(text);
    std::string now, w;
    while (words >> w) {
      const std::string next = now.empty() ? w : now + " " + w;
      if (!now.empty() && width(next, size) > most) say(now, x, y, size, c), y += size * 1.45f, now = w;
      else now = next;
    }
    say(now, x, y, size, c);
  }

 private:
  SDL_Texture* texture(const std::vector<unsigned char>& rgba, int w, int h) {
    SDL_Texture* t = SDL_CreateTexture(r_, SDL_PIXELFORMAT_RGBA32, SDL_TEXTUREACCESS_STATIC, w, h);
    if (!t) return nullptr;
    SDL_UpdateTexture(t, nullptr, rgba.data(), w * 4);
    SDL_SetTextureBlendMode(t, SDL_BLENDMODE_BLEND);
    return t;
  }
  float width(const std::string& text, float size) const {
    float x = 0;
    const float s = stbtt_ScaleForPixelHeight(&face_, size);
    for (const char c : text) {
      int step = 0, lead = 0;
      stbtt_GetCodepointHMetrics(&face_, static_cast<unsigned char>(c), &step, &lead);
      x += float(step) * s;
    }
    return x;
  }
  /** (Plain letters only: everything it says is English, and a build's name.) */
  std::pair<SDL_Texture*, SDL_FRect> line(const std::string& text, float px) {
    const int w = int(std::ceil(width(text, px))) + 4, h = int(std::ceil(px * 1.2f));
    std::vector<unsigned char> out(size_t(w) * size_t(h) * 4, 255);
    for (size_t k = 3; k < out.size(); k += 4) out[k] = 0;
    const float s = stbtt_ScaleForPixelHeight(&face_, px);
    int up = 0, down = 0, gap = 0;
    stbtt_GetFontVMetrics(&face_, &up, &down, &gap);
    float x = 2;
    for (const char ch : text) {
      const int c = static_cast<unsigned char>(ch);
      int step = 0, lead = 0, gw = 0, gh = 0, ox = 0, oy = 0;
      stbtt_GetCodepointHMetrics(&face_, c, &step, &lead);
      if (unsigned char* g = stbtt_GetCodepointBitmapSubpixel(&face_, s, s, x - std::floor(x), 0, c, &gw, &gh, &ox, &oy)) {
        const int left = int(std::floor(x)) + ox, top = int(float(up) * s) + oy;
        for (int j = 0; j < gh; j++)
          for (int i = 0; i < gw; i++)
            if (left + i >= 0 && left + i < w && top + j >= 0 && top + j < h) {
              unsigned char& a = out[(size_t(top + j) * size_t(w) + size_t(left + i)) * 4 + 3];
              a = std::max(a, g[j * gw + i]);
            }
        stbtt_FreeBitmap(g, nullptr);
      }
      x += float(step) * s;
    }
    return {texture(out, w, h), SDL_FRect{0, 0, float(w), float(h)}};
  }

  SDL_Window* win_ = nullptr;
  SDL_Renderer* r_ = nullptr;
  std::string font_;
  stbtt_fontinfo face_{};
  unsigned char* logo_ = nullptr;
  int logoW_ = 0, logoH_ = 0;
  SDL_Texture* picture_ = nullptr;
  std::map<std::pair<std::string, float>, std::pair<SDL_Texture*, SDL_FRect>> words_;
  float scale_ = 0;
};

std::string when(const builds::Build& b) {
  const std::time_t t = std::time_t(b.number);
  char out[40] = "";
  if (const std::tm* at = std::localtime(&t)) std::strftime(out, sizeof out, "%d %b %H:%M", at);
  return std::string(out[0] == '0' ? out + 1 : out) + " (" + b.version + ")";
}

/** What's asked for: to start, and which. */
struct Asked {
  bool go = false, close = false, before = false;
};

/** The work behind the picture: what there is, what's new, and which it's to be. */
struct Round {
  builds::Going going;
  std::atomic<bool> listed{false}, over{false}, any{false};
  std::string why;  // (these two are the work's till it's over)
  builds::Build it;
  Worker work;
  Round(const builds::Shelf& shelf, const std::string& server, const std::string& key, bool before, const System& on) {
    work = Worker(Work::Fetch, [this, &on, shelf, server, key, before] {
      any = !builds::kept(shelf).empty();
      listed = true;
      if (!before) {
        const auto got = builds::fetch(shelf, server, key, going);
        why = !got.why.empty() && !going.stop ? on.offline(got.why) : "";
        std::printf("launcher: %s%s\n", got.fetched ? "a new build" : "nothing fetched", got.why.empty() ? "" : (": " + got.why).c_str());
      }
      const auto here = builds::kept(shelf);
      for (size_t k = before && here.size() > 1 ? 1 : 0; k < here.size() && !it.number; k++)
        if (builds::sound(shelf, here[k])) it = here[k];
      over = true;
    });
  }
  ~Round() {
    going.stop = true;
    net::stop(true);
    if (work.joinable()) work.join();
    net::stop(false);
  }
};

}  // namespace

int main(int argc, char** argv) {
  std::string shot;  // (a check: a picture of it, after so many frames, and nothing started)
  int frames = 0;
  for (int k = 1; k + 2 < argc; k++)
    if (std::string(argv[k]) == "--shot") shot = argv[k + 1], frames = std::atoi(argv[k + 2]);
  System on;
#ifdef _WIN32
  SDL_SetHint(SDL_HINT_WINDOWS_DPI_AWARENESS, "permonitorv2");
#endif
  if (SDL_Init(SDL_INIT_VIDEO) != 0) return std::fprintf(stderr, "launcher: %s\n", SDL_GetError()), 1;
  const Places at = on.places();
  int code = 0;
  {
    const auto own = [&](const char* name) {
#ifdef _WIN32
      static const bool one = onefile::open(onefile::program());
      if (one && onefile::has(name)) return onefile::read(name);
#endif
      std::string bytes;
      wholeFile(at.own + name, bytes);
      return bytes;
    };
    Page page(own("DejaVuSans-Bold.ttf"), own("logo.png"), shot.empty());
    if (!page.good()) return std::fprintf(stderr, "launcher: no window: %s\n", SDL_GetError()), 1;

    std::string said, server, key, stuck = on.cannot();
    if (!wholeFile(at.beside + "server.txt", said)) wholeFile(at.own + "server.txt", said);
    std::istringstream(said) >> server >> key;
    if (!server.empty() && server.back() != '/') server += '/';
    if (stuck.empty() && (server.empty() || key.empty()))
      stuck = "Put server.txt, from whoever runs the server, " + std::string(std::string(SYSTEM) == "switch" ? "in the switch/ardudwy folder of the SD card." : "in the folder this launcher is in.");
    const builds::Shelf shelf{at.kept, SYSTEM, ENDING, PUBLIC_KEY};

    std::unique_ptr<Round> round;
    bool before = false, starting = false;
    Uint64 toldAt = 0;
    std::string told;  // why it's not the latest that's being started
    const auto begin = [&] {
      toldAt = 0, told.clear();
      round.reset();
      if (stuck.empty()) round = std::make_unique<Round>(shelf, server, key, before, on);
    };
#ifndef __SWITCH__
    before = SDL_GetModState() & KMOD_SHIFT;
#else
    padUpdate(&on.pad);
    before = padGetButtons(&on.pad) & (HidNpadButton_L | HidNpadButton_ZL);
#endif
    begin();
    for (int frame = 0;; frame++) {
      Asked asked;
      for (SDL_Event e; SDL_PollEvent(&e);) {
        if (e.type == SDL_QUIT) asked.close = true;
        if (e.type == SDL_KEYDOWN && !e.key.repeat) {
          const SDL_Keycode k = e.key.keysym.sym;
          asked.close |= k == SDLK_ESCAPE;
          asked.go |= k == SDLK_RETURN || k == SDLK_KP_ENTER || k == SDLK_SPACE;
          asked.before |= k == SDLK_LSHIFT || k == SDLK_RSHIFT;
        }
      }
#ifdef __SWITCH__
      padUpdate(&on.pad);
      const u64 down = padGetButtonsDown(&on.pad);
      asked.close |= down & HidNpadButton_Plus;
      asked.go |= down & HidNpadButton_A;
      asked.before |= down & (HidNpadButton_L | HidNpadButton_ZL);
#endif
      if (asked.close) break;
      const bool over = round && round->over, nothing = over && !round->it.number;
      if (asked.before && !before && round && !starting) before = true, begin();
      else if (asked.go && nothing) before = false, begin();
      else if (asked.go && round && !over && round->listed && round->any) round->going.stop = true, net::stop(true);

      // what there is to say
      std::string now = "Looking for a new build...", also;
      float bar = -1;
      if (!stuck.empty()) now = stuck;
      else if (nothing) now = round->why.empty() ? "There's no build of the game here yet." : round->why;
      else if (over) {
        if (!toldAt) toldAt = SDL_GetTicks64(), told = round->why;
        now = "Starting Annwn, the build of " + when(round->it);
        also = told;
      } else if (round->going.stop) now = "Starting the build that's here...";
      else if (before) now = "Finding the build before...";
      else if (const uint64_t size = round->going.size) {
        const uint64_t have = round->going.have;
        bar = float(double(have) / double(size));
        now = have < size ? "Getting the new build: " + std::to_string(have >> 20) + " of " + std::to_string((size + (1 << 20) - 1) >> 20) + " MB" : "Checking the new build...";
      }
      page.begin();
      const SDL_Color bright{236, 238, 240, 255}, soft{150, 160, 170, 255}, faint{100, 110, 120, 255}, green{70, 170, 90, 255};
      page.logo(WIDE / 2 - 130, 90, 260);
      page.sayAll(now, WIDE / 2, 420, 30, bright, 1000);
      if (!also.empty()) page.sayAll(also, WIDE / 2, 475, 24, soft, 1000);
      if (bar >= 0) {
        page.block(WIDE / 2 - 300, 490, 600, 10, {40, 48, 56, 255});
        page.block(WIDE / 2 - 300, 490, 600 * std::min(bar, 1.0f), 10, green);
      }
      std::string keys = std::string(CLOSE) + ": close";
      if (nothing) keys = std::string(GO) + ": try again      " + keys;
      else if (round && !over) {
        if (!before) keys = std::string(BEFORE) + ": the build before      " + keys;
        if (round->listed && round->any) keys = std::string(GO) + ": start the one that's here      " + keys;
      }
      page.say(keys, WIDE / 2, 650, 22, faint);
      if (!shot.empty() && frame >= frames) {
        page.save(shot);
        break;
      }
      page.show();
      if (!shot.empty()) continue;

      if (over && !nothing && SDL_GetTicks64() - toldAt > (told.empty() ? 400u : 2600u)) {
        starting = true;
        std::printf("launcher: starting %s\n", round->it.version.c_str());
        if (on.start(at, shelf, round->it)) break;
        starting = false;
        stuck = "The game won't start (build " + round->it.version + "). Open this again holding " + std::string(BEFORE) + " for the build before.";
        round.reset();
      }
    }
#if !defined(__SWITCH__)
    if (round && !round->over && shot.empty()) std::_Exit(0);  // (closed while it was asking: nothing's kept waiting for the answer)
#endif
  }
  SDL_Quit();
  return code;
}
