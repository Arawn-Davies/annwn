#include <algorithm>
#include "script.h"
#include "skirt.h"
#include "files.h"

#include "json.hpp"
#include "mapfiles.h"

#include <cctype>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <sstream>
#include <stdexcept>

#include "quickjs.h"

/** What somebody's asked, by name, every frame. */
struct Script::Names {
  JSAtom from, to, t, speed, down, free, shown, x, z, heading, scale, gun, aims;
  void take(JSContext* ctx) {
    from = JS_NewAtom(ctx, "from"), to = JS_NewAtom(ctx, "to"), t = JS_NewAtom(ctx, "t"), speed = JS_NewAtom(ctx, "speed"), down = JS_NewAtom(ctx, "down"), free = JS_NewAtom(ctx, "free"),
    shown = JS_NewAtom(ctx, "shown"), x = JS_NewAtom(ctx, "x"), z = JS_NewAtom(ctx, "z"), heading = JS_NewAtom(ctx, "heading"), scale = JS_NewAtom(ctx, "scale"), gun = JS_NewAtom(ctx, "gun"), aims = JS_NewAtom(ctx, "aims");
  }
  void drop(JSContext* ctx) {
    for (JSAtom a : {from, to, t, speed, down, free, shown, x, z, heading, scale, gun, aims}) JS_FreeAtom(ctx, a);
  }
};

struct Script::Impl {
  Names names{};
  JSRuntime* rt = nullptr;
  JSContext* ctx = nullptr;
  JSValue game = JS_UNDEFINED;
  JSValue player = JS_UNDEFINED;
  JSValue stepFn = JS_UNDEFINED;
  JSValue world = JS_UNDEFINED;
  JSValue sky = JS_UNDEFINED;
  JSValue menu = JS_UNDEFINED;
  JSValue town = JS_UNDEFINED;
};

namespace {

std::string exceptionText(JSContext* ctx) {
  JSValue e = JS_GetException(ctx);
  const char* s = JS_ToCString(ctx, e);
  std::string out = s ? s : "(unknown)";
  JS_FreeCString(ctx, s);
  JSValue stack = JS_GetPropertyStr(ctx, e, "stack");
  if (JS_IsString(stack)) {
    const char* st = JS_ToCString(ctx, stack);
    out += "\n";
    out += st;
    JS_FreeCString(ctx, st);
  }
  JS_FreeValue(ctx, stack);
  JS_FreeValue(ctx, e);
  return out;
}

void check(JSContext* ctx, JSValue v, const char* what) {
  if (JS_IsException(v)) throw std::runtime_error(std::string(what) + ": " + exceptionText(ctx));
}

double num(JSContext* ctx, JSValueConst obj, const char* name) {
  JSValue v = JS_GetPropertyStr(ctx, obj, name);
  double d = 0;
  JS_ToFloat64(ctx, &d, v);
  JS_FreeValue(ctx, v);
  return d;
}

// floorAt(x, z) for the JS side: the C++ ground
JSValue floorAtJs(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  auto* self = static_cast<Script*>(JS_GetContextOpaque(ctx));
  double x = 0, z = 0;
  if (argc >= 2) {
    JS_ToFloat64(ctx, &x, argv[0]);
    JS_ToFloat64(ctx, &z, argv[1]);
  }
  return JS_NewFloat64(ctx, self->floorAt(float(x), float(z)));
}

// drawnTop(x, z, low, high): the top of what's drawn there
JSValue drawnTopJs(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  auto* self = static_cast<Script*>(JS_GetContextOpaque(ctx));
  double v[4] = {0, 0, 0, 0};
  for (int k = 0; k < std::min(argc, 4); k++) JS_ToFloat64(ctx, &v[k], argv[k]);
  return JS_NewFloat64(ctx, self->drawnTop ? self->drawnTop(float(v[0]), float(v[1]), float(v[2]), float(v[3])) : std::nan(""));
}

template <typename T>
std::vector<T> typedArrayOf(JSContext* ctx, JSValueConst v) {
  std::vector<T> out;
  if (JS_IsObject(v)) {
    size_t offset = 0, length = 0, per = 0;
    JSValue buf = JS_GetTypedArrayBuffer(ctx, v, &offset, &length, &per);
    if (!JS_IsException(buf)) {
      size_t size = 0;
      uint8_t* data = JS_GetArrayBuffer(ctx, &size, buf);
      if (data && per == sizeof(T)) out.assign(reinterpret_cast<T*>(data + offset), reinterpret_cast<T*>(data + offset + length));
      JS_FreeValue(ctx, buf);
    } else {
      JS_FreeValue(ctx, JS_GetException(ctx));
    }
  }
  return out;
}

template <typename T>
std::vector<T> typedArray(JSContext* ctx, JSValueConst obj, const char* name) {
  JSValue v = JS_GetPropertyStr(ctx, obj, name);
  std::vector<T> out = typedArrayOf<T>(ctx, v);
  JS_FreeValue(ctx, v);
  return out;
}

Arrays readArrays(JSContext* ctx, JSValueConst obj) {
  Arrays a;
  a.position = typedArray<float>(ctx, obj, "position");
  a.normal = typedArray<float>(ctx, obj, "normal");
  a.colour = typedArray<float>(ctx, obj, "colour");
  a.code = typedArray<float>(ctx, obj, "code");
  a.index = typedArray<uint32_t>(ctx, obj, "index");
  return a;
}

std::string str(JSContext* ctx, JSValueConst obj, const char* name) {
  JSValue v = JS_GetPropertyStr(ctx, obj, name);
  const char* s = JS_ToCString(ctx, v);
  std::string out = s ? s : "";
  JS_FreeCString(ctx, s);
  JS_FreeValue(ctx, v);
  return out;
}

/** obj.name(args...), checked; the caller frees the result. */
JSValue callMethod(JSContext* ctx, JSValueConst obj, const char* name, int argc, JSValue* argv) {
  JSValue fn = JS_GetPropertyStr(ctx, obj, name);
  JSValue r = JS_Call(ctx, fn, obj, argc, argv);
  JS_FreeValue(ctx, fn);
  for (int k = 0; k < argc; k++) JS_FreeValue(ctx, argv[k]);
  check(ctx, r, name);
  return r;
}

// console.log / warn / error for the JS side: to stdout (the log on the Switch's card)
JSValue consoleLog(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  for (int k = 0; k < argc; k++) {
    const char* s = JS_ToCString(ctx, argv[k]);
    std::printf(k ? " %s" : "%s", s ? s : "");
    JS_FreeCString(ctx, s);
  }
  std::printf("\n");
  return JS_UNDEFINED;
}

// localStorage for the JS side, as the browser's: each key a file in the storage folder, written whole to a
// temporary file and renamed over the old one, so a game cut off mid-save keeps the last good one
std::string storageDir;
std::string keyFile(JSContext* ctx, JSValueConst key) {
  const char* k = JS_ToCString(ctx, key);
  std::string name;
  for (const char* c = k ? k : ""; *c; c++) name += (std::isalnum(static_cast<unsigned char>(*c)) || *c == '-' || *c == '.') ? *c : '_';
  JS_FreeCString(ctx, k);
  return storageDir + name + ".json";
}
JSValue storageGet(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  if (storageDir.empty() || argc < 1) return JS_NULL;
  const std::string path = keyFile(ctx, argv[0]);
  std::ifstream f(filePath(path), std::ios::binary);
  if (!f) f.open(filePath(path + ".bak"), std::ios::binary);  // (cut off between storageSet's two renames)
  if (!f) return JS_NULL;
  std::stringstream ss;
  ss << f.rdbuf();
  const std::string v = ss.str();
  return JS_NewStringLen(ctx, v.data(), v.size());
}
JSValue storageSet(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  if (storageDir.empty() || argc < 2) return JS_UNDEFINED;
  const std::string path = keyFile(ctx, argv[0]);
  size_t n = 0;
  const char* v = JS_ToCStringLen(ctx, &n, argv[1]);
  bool written = false;
  if (v) {
    std::ofstream f(filePath(path + ".tmp"), std::ios::binary | std::ios::trunc);
    if (f) {
      f.write(v, std::streamsize(n));
      f.close();
      written = !f.fail();
    }
  }
  JS_FreeCString(ctx, v);
  // only a whole new file replaces the old one: a full card leaves the last good save where it was
  if (!written) {
    removeFile(path + ".tmp");
    return JS_UNDEFINED;
  }
  if (renameFile(path + ".tmp", path) != 0) {  // (an atomic replacement, where rename can replace a file)
    // Windows' can't, nor the Switch's card's. Keep the previous copy
    // until the replacement is safely in place.
    const std::string backup = path + ".bak";
    removeFile(backup);
    const bool moved = renameFile(path, backup) == 0;
    if (renameFile(path + ".tmp", path) != 0) {
      if (moved) renameFile(backup, path);
    } else if (moved) removeFile(backup);
  }
  return JS_UNDEFINED;
}
JSValue storageRemove(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  if (!storageDir.empty() && argc >= 1) {
    const std::string path = keyFile(ctx, argv[0]);
    removeFile(path);
    removeFile(path + ".bak");
  }
  return JS_UNDEFINED;
}

// bytes handed to the script, not copied: freed (or resized) here when it says so
void* handedOver(JSRuntime*, void* kept, void*, size_t size) {
  auto* bytes = static_cast<std::vector<uint8_t>*>(kept);
  if (!size) {
    delete bytes;
    return nullptr;
  }
  try {
    bytes->resize(size);
  } catch (const std::bad_alloc&) {
    return nullptr;
  }
  return bytes->data();
}
// tailored(id) for the JS side: a person's clothes from the tailor (src/npc/tailor.ts), null while it's making them
JSValue tailoredJs(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  auto* self = static_cast<Script*>(JS_GetContextOpaque(ctx));
  int32_t id = -1;
  if (argc >= 1) JS_ToInt32(ctx, &id, argv[0]);
  std::string look;
  if (argc >= 2 && JS_IsString(argv[1])) {
    const char* s = JS_ToCString(ctx, argv[1]);
    if (s) look = s;
    JS_FreeCString(ctx, s);
  }
  Tailor::Clothes clothes;
  const auto answer = self->tailor ? self->tailor->take(id, look, clothes) : Tailor::Answer::Never;
  if (answer != Tailor::Answer::Ready) return answer == Tailor::Answer::NotYet ? JS_NULL : JS_FALSE;
  JSValue sent = JS_NewObject(ctx), arrays = JS_NewArray(ctx);
  for (size_t k = 0; k < clothes.arrays.size(); k++) {
    auto* bytes = new std::vector<uint8_t>(std::move(clothes.arrays[k]));
    JS_SetPropertyUint32(ctx, arrays, uint32_t(k), JS_NewArrayBuffer(ctx, bytes->data(), bytes->size(), 0, handedOver, bytes, false));
  }
  JS_SetPropertyStr(ctx, sent, "plan", JS_NewStringLen(ctx, clothes.plan.data(), clothes.plan.size()));
  JS_SetPropertyStr(ctx, sent, "arrays", arrays);
  return sent;
}

/** A Float32Array's own numbers, to read or to write (only while the script has it: no copy). */
template <typename N>
N* numbersOf(JSContext* ctx, JSValueConst v, size_t& count) {
  size_t offset = 0, length = 0, per = 0, size = 0;
  count = 0;
  if (!JS_IsObject(v)) return nullptr;
  JSValue buf = JS_GetTypedArrayBuffer(ctx, v, &offset, &length, &per);
  if (JS_IsException(buf)) {
    JS_FreeValue(ctx, JS_GetException(ctx));
    return nullptr;
  }
  uint8_t* data = JS_GetArrayBuffer(ctx, &size, buf);
  JS_FreeValue(ctx, buf);
  if (!data || per != sizeof(N)) return nullptr;
  count = length / sizeof(N);
  return reinterpret_cast<N*>(data + offset);
}
// drapeSkirt(cut, pose, position, normal) for the JS side (src/npc/skirt.ts): the last two filled in; whether they were
/** `of`'s number of that name, NaN with none. */
double numberOf(JSContext* ctx, JSValueConst of, JSAtom name) {
  JSValue v = JS_GetProperty(ctx, of, name);
  double n = NAN;
  if (JS_IsNumber(v)) JS_ToFloat64(ctx, &n, v);
  JS_FreeValue(ctx, v);
  return n;
}
bool isObject(JSContext* ctx, JSValueConst of, JSAtom name) {
  JSValue v = JS_GetProperty(ctx, of, name);
  const bool is = JS_IsObject(v);
  JS_FreeValue(ctx, v);
  return is;
}

// crowdHands (src/npc/walkers.ts's Hands): everybody near you walked, and drawn, in one go (people.h)
JSValue crowdStrides(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  auto* self = static_cast<Script*>(JS_GetContextOpaque(ctx));
  size_t n = 0;
  const double* table = argc > 0 ? numbersOf<double>(ctx, argv[0], n) : nullptr;
  if (table && n == 9) self->strides = people::Strides::from(table);
  return JS_UNDEFINED;
}

JSValue crowdWalk(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  using namespace people;
  auto* self = static_cast<Script*>(JS_GetContextOpaque(ctx));
  if (argc < 8) return JS_ThrowTypeError(ctx, "crowdHands.walk: eight things, not %d", argc);
  size_t most = 0, numbers = 0, places = 0, room = 0;
  const int32_t* of = numbersOf<int32_t>(ctx, argv[1], most);
  double* rows = numbersOf<double>(ctx, argv[2], numbers);
  double* spots = numbersOf<double>(ctx, argv[3], places);
  int32_t* left = numbersOf<int32_t>(ctx, argv[7], room);
  double nodes = 0, version = 0, dt = 0;
  int64_t count = 0;
  if (!of || !rows || !spots || !left || JS_GetLength(ctx, argv[0], &count) || JS_ToFloat64(ctx, &nodes, argv[4]) || JS_ToFloat64(ctx, &version, argv[5]) || JS_ToFloat64(ctx, &dt, argv[6]))
    return JS_ThrowTypeError(ctx, "crowdHands.walk: not what it's given");
  const Script::Names& a = self->names();
  int todo = 0;
  for (int64_t i = 0; i < count && size_t(i) < most && size_t(i) + 1 < room && size_t(2 * i + 1) < places; i++) {
    if (size_t(of[i] + 1) * ROW > numbers) continue;
    double* row = rows + of[i] * ROW;
    JSValue p = JS_GetPropertyUint32(ctx, argv[0], uint32_t(i));
    const auto step = [&] {
      if (!JS_IsObject(p) || isObject(ctx, p, a.down)) return false;
      JSValue shown = JS_GetProperty(ctx, p, a.shown);
      bool done = false;
      if (JS_IsObject(shown)) {
        JSValue loose = JS_GetProperty(ctx, p, a.free);
        double x = numberOf(ctx, shown, a.x), z = numberOf(ctx, shown, a.z);
        if (JS_IsObject(loose)) {
          // (moved by what they're up to, not along a way)
          x = numberOf(ctx, loose, a.x), z = numberOf(ctx, loose, a.z);
          row[FACING] = numberOf(ctx, loose, a.heading);
          done = true;
        } else if (const double from = numberOf(ctx, p, a.from); from < nodes && row[FROM] == from && row[TO] == numberOf(ctx, p, a.to) && row[VERSION] == version) {
          double t = numberOf(ctx, p, a.t);
          if ((done = people::walk(row, t, numberOf(ctx, p, a.speed), dt, x, z))) JS_SetProperty(ctx, p, a.t, JS_NewFloat64(ctx, t));
          row[FACING] = row[HEADING];
        }
        JS_FreeValue(ctx, loose);
        if (done) {
          JS_SetProperty(ctx, shown, a.x, JS_NewFloat64(ctx, x));
          JS_SetProperty(ctx, shown, a.z, JS_NewFloat64(ctx, z));
          spots[2 * i] = row[X] = x;
          spots[2 * i + 1] = row[Z] = z;
        }
      }
      JS_FreeValue(ctx, shown);
      return done;
    };
    const bool known = step();
    row[KNOWN] = known;
    if (!known) left[todo++] = int32_t(i);
    JS_FreeValue(ctx, p);
  }
  return JS_NewInt32(ctx, todo);
}

JSValue crowdDraw(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  using namespace people;
  auto* self = static_cast<Script*>(JS_GetContextOpaque(ctx));
  if (argc < 13) return JS_ThrowTypeError(ctx, "crowdHands.draw: thirteen things, not %d", argc);
  size_t most = 0, numbers = 0, n = 0, room = 0, looked = 0;
  const int32_t* of = numbersOf<int32_t>(ctx, argv[1], most);
  double* rows = numbersOf<double>(ctx, argv[2], numbers);
  const int16_t* looks = numbersOf<int16_t>(ctx, argv[3], n);
  most = std::min(most, n);
  const double* own = numbersOf<double>(ctx, argv[4], n);
  most = std::min(most, n / 4);
  const float* sizes = numbersOf<float>(ctx, argv[5], n);
  most = std::min(most, n / 3);
  const uint8_t* made = numbersOf<uint8_t>(ctx, argv[6], looked);
  int32_t* left = numbersOf<int32_t>(ctx, argv[12], room);
  double at[4] = {};
  int64_t count = 0;
  if (!of || !rows || !looks || !own || !sizes || !made || !left || !JS_IsFunction(ctx, argv[7]) || JS_GetLength(ctx, argv[0], &count)) return JS_ThrowTypeError(ctx, "crowdHands.draw: not what it's given");
  for (int k = 0; k < 4; k++)
    if (JS_ToFloat64(ctx, &at[k], argv[8 + k])) return JS_EXCEPTION;
  const auto [viewX, viewZ, range, dt] = at;
  const Script::Names& a = self->names();
  int todo = 0, drawn = 0;
  bool threw = false;
  self->crowd.clear();
  for (int64_t i = 0; i < count && size_t(i) < most && size_t(i) + 1 < room && !threw; i++) {
    if (size_t(of[i] + 1) * ROW > numbers) continue;
    double* row = rows + of[i] * ROW;
    const int look = looks[i];
    const double x = row[X], z = row[Z], away = std::hypot(x - viewX, z - viewZ);
    if (row[KNOWN] != 1 || look < 0 || size_t(look) >= looked || !made[look]) {
      left[todo++] = int32_t(i);
      continue;
    }
    if (!(away <= range)) continue;
    JSValue p = JS_GetPropertyUint32(ctx, argv[0], uint32_t(i)), gun = JS_GetProperty(ctx, p, a.gun);
    int armed = 0;
    if (JS_IsString(gun)) {
      JSValue aims = JS_GetProperty(ctx, p, a.aims);
      armed = JS_ToBool(ctx, aims) > 0 ? 2 : 1;
      JS_FreeValue(ctx, aims);
    }
    JS_FreeValue(ctx, gun);
    double scale = numberOf(ctx, p, a.scale);
    scale = (std::isnan(scale) ? 1 : scale) * sizes[3 * i + 1];
    const double pose = stride(row, x, z, dt, scale, armed, self->strides);
    if (footing(row, x, z, away)) {
      JSValue args[3] = {JS_NewFloat64(ctx, x), JS_NewFloat64(ctx, z), p};
      JSValue y = JS_Call(ctx, argv[7], JS_UNDEFINED, 3, args);
      if (JS_IsException(y)) threw = true;
      else if (JS_IsNumber(y)) JS_ToFloat64(ctx, &row[FOOT_Y], y);
      JS_FreeValue(ctx, y);
    }
    JS_FreeValue(ctx, p);
    float place[16];
    stand(place, x, row[FOOT_Y], z, row[FACING], scale);
    if (self->crowd.put(look, place, pose, own + 4 * i, away, armed > 0)) drawn++;
    else left[todo++] = int32_t(i);
  }
  if (threw) return JS_EXCEPTION;
  left[todo] = drawn;
  return JS_NewInt32(ctx, todo);
}

// moverHands (port.ts's MoverHands): all that moves, placed and noted for drawing (moverwalk.h)
JSValue moversBegin(JSContext* ctx, JSValueConst, int, JSValueConst*) {
  static_cast<Script*>(JS_GetContextOpaque(ctx))->walked.begin();
  return JS_UNDEFINED;
}
JSValue moversWalk(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  double x = NAN, z = NAN;
  if (argc < 4 || JS_ToFloat64(ctx, &x, argv[2]) || JS_ToFloat64(ctx, &z, argv[3])) return JS_ThrowTypeError(ctx, "moverHands.walk: not what it's given");
  return static_cast<Script*>(JS_GetContextOpaque(ctx))->walked.walk(ctx, argv[0], argv[1], x, z) ? JS_UNDEFINED : JS_EXCEPTION;
}
JSValue moversAll(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  double x = NAN, z = NAN;
  if (argc < 5 || JS_ToFloat64(ctx, &x, argv[3]) || JS_ToFloat64(ctx, &z, argv[4])) return JS_ThrowTypeError(ctx, "moverHands.all: not what it's given");
  return static_cast<Script*>(JS_GetContextOpaque(ctx))->walked.all(ctx, argv[0], argv[1], argv[2], x, z) ? JS_UNDEFINED : JS_EXCEPTION;
}
JSValue moversBaked(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  int32_t id = 0;
  double c[3] = {};
  if (argc < 4 || JS_ToInt32(ctx, &id, argv[0])) return JS_UNDEFINED;
  for (int k = 0; k < 3; k++) JS_ToFloat64(ctx, &c[k], argv[1 + k]);
  static_cast<Script*>(JS_GetContextOpaque(ctx))->walked.baked(id, c[0], c[1], c[2]);
  return JS_UNDEFINED;
}
JSValue moversForget(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  int32_t id = 0;
  if (argc > 0 && !JS_ToInt32(ctx, &id, argv[0])) static_cast<Script*>(JS_GetContextOpaque(ctx))->walked.forget(id);
  return JS_UNDEFINED;
}

JSValue drapeSkirtJs(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  if (argc < 4) return JS_FALSE;
  size_t n[4];
  float* a[4];
  for (int k = 0; k < 4; k++)
    if (!(a[k] = numbersOf<float>(ctx, argv[k], n[k]))) return JS_FALSE;
  return JS_NewBool(ctx, n[1] == SKIRT_POSE && n[2] == n[3] && drapeSkirt(a[0], n[0], a[1], a[2], a[3], n[2]));
}

}  // namespace

Script::Script(const std::string& source, std::function<float(float, float)> floor, const std::string& storage, const std::string& region) : floorAt(std::move(floor)), impl_(new Impl) {
  storageDir = storage;
  impl_->rt = JS_NewRuntime();
  impl_->ctx = JS_NewContext(impl_->rt);
  JS_SetContextOpaque(impl_->ctx, this);
  {
    JSValue global = JS_GetGlobalObject(impl_->ctx);
    JSValue console = JS_NewObject(impl_->ctx);
    for (const char* name : {"log", "info", "warn", "error"}) JS_SetPropertyStr(impl_->ctx, console, name, JS_NewCFunction(impl_->ctx, consoleLog, name, 1));
    JS_SetPropertyStr(impl_->ctx, global, "console", console);
#ifdef ARDUDWY_CONSOLE
    JS_SetPropertyStr(impl_->ctx, global, "onConsole", JS_TRUE);  // (what it starts on: src/ui/nativeVideo.ts)
#endif
    JS_SetPropertyStr(impl_->ctx, global, "tailored", JS_NewCFunction(impl_->ctx, tailoredJs, "tailored", 1));
    JS_SetPropertyStr(impl_->ctx, global, "drapeSkirt", JS_NewCFunction(impl_->ctx, drapeSkirtJs, "drapeSkirt", 4));
    impl_->names.take(impl_->ctx);
    JSValue hands = JS_NewObject(impl_->ctx);
    JS_SetPropertyStr(impl_->ctx, hands, "strides", JS_NewCFunction(impl_->ctx, crowdStrides, "strides", 1));
    JS_SetPropertyStr(impl_->ctx, hands, "walk", JS_NewCFunction(impl_->ctx, crowdWalk, "walk", 8));
    JS_SetPropertyStr(impl_->ctx, hands, "draw", JS_NewCFunction(impl_->ctx, crowdDraw, "draw", 13));
    JS_SetPropertyStr(impl_->ctx, global, "crowdHands", hands);
    walked.take(impl_->ctx);
    JSValue moving = JS_NewObject(impl_->ctx);
    JS_SetPropertyStr(impl_->ctx, moving, "begin", JS_NewCFunction(impl_->ctx, moversBegin, "begin", 0));
    JS_SetPropertyStr(impl_->ctx, moving, "walk", JS_NewCFunction(impl_->ctx, moversWalk, "walk", 4));
    JS_SetPropertyStr(impl_->ctx, moving, "all", JS_NewCFunction(impl_->ctx, moversAll, "all", 5));
    JS_SetPropertyStr(impl_->ctx, moving, "baked", JS_NewCFunction(impl_->ctx, moversBaked, "baked", 4));
    JS_SetPropertyStr(impl_->ctx, moving, "forget", JS_NewCFunction(impl_->ctx, moversForget, "forget", 1));
    JS_SetPropertyStr(impl_->ctx, global, "moverHands", moving);
    JSValue ls = JS_NewObject(impl_->ctx);
    JS_SetPropertyStr(impl_->ctx, ls, "getItem", JS_NewCFunction(impl_->ctx, storageGet, "getItem", 1));
    JS_SetPropertyStr(impl_->ctx, ls, "setItem", JS_NewCFunction(impl_->ctx, storageSet, "setItem", 2));
    JS_SetPropertyStr(impl_->ctx, ls, "removeItem", JS_NewCFunction(impl_->ctx, storageRemove, "removeItem", 1));
    JS_SetPropertyStr(impl_->ctx, global, "localStorage", ls);
    // the region played, as the web game's address names it, by itself (src/region/active.ts reads location.search as
    // the logic loads; the worlds joined on are the host's own: Pack::joined)
    if (!region.empty()) {
      JSValue loc = JS_NewObject(impl_->ctx);
      JS_SetPropertyStr(impl_->ctx, loc, "search", JS_NewString(impl_->ctx, ("?region=" + region + "&alone").c_str()));
      JS_SetPropertyStr(impl_->ctx, global, "location", loc);
    }
    JS_FreeValue(impl_->ctx, global);
  }
  JSValue r = JS_Eval(impl_->ctx, source.c_str(), source.size(), "logic.js", JS_EVAL_TYPE_GLOBAL);
  check(impl_->ctx, r, "logic.js");
  JS_FreeValue(impl_->ctx, r);
  JSValue global = JS_GetGlobalObject(impl_->ctx);
  impl_->game = JS_GetPropertyStr(impl_->ctx, global, "Game");
  JS_FreeValue(impl_->ctx, global);
  if (!JS_IsObject(impl_->game)) throw std::runtime_error("logic.js didn't define Game");
}

const Script::Names& Script::names() const { return impl_->names; }

void Script::onThisThread() {
  if (thread_ == std::this_thread::get_id()) return;
  thread_ = std::this_thread::get_id();
  JS_UpdateStackTop(impl_->rt);
}

Script::~Script() {
  JSContext* ctx = impl_->ctx;
  JS_FreeValue(ctx, impl_->stepFn);
  JS_FreeValue(ctx, impl_->player);
  JS_FreeValue(ctx, impl_->world);
  JS_FreeValue(ctx, impl_->sky);
  JS_FreeValue(ctx, impl_->menu);
  JS_FreeValue(ctx, impl_->town);
  JS_FreeValue(ctx, impl_->game);
  impl_->names.drop(ctx);
  walked.drop(ctx);
  JS_FreeContext(ctx);
  JS_FreeRuntime(impl_->rt);
  delete impl_;
}

void Script::createPlayer(float x, float z, const std::string& placesJson, const std::string& lang) {
  JSContext* ctx = impl_->ctx;
  JSValue places = JS_ParseJSON(ctx, placesJson.c_str(), placesJson.size(), "places.json");
  check(ctx, places, "places.json");
  JSValue fn = JS_GetPropertyStr(ctx, impl_->game, "createPlayer");
  JSValue args[6] = {JS_NewFloat64(ctx, x), JS_NewFloat64(ctx, z), JS_NewCFunction(ctx, floorAtJs, "floorAt", 2), places,
                     JS_NewString(ctx, lang.c_str()), JS_NewCFunction(ctx, drawnTopJs, "drawnTop", 4)};
  JSValue p = JS_Call(ctx, fn, impl_->game, 6, args);
  for (JSValue& a : args) JS_FreeValue(ctx, a);
  JS_FreeValue(ctx, fn);
  check(ctx, p, "createPlayer");
  JS_FreeValue(ctx, impl_->player);
  JS_FreeValue(ctx, impl_->stepFn);
  impl_->player = p;
  impl_->stepFn = JS_GetPropertyStr(ctx, p, "step");
}

View Script::step(const PadInput& pad, float dt) {
  JSContext* ctx = impl_->ctx;
  JSValue in = JS_NewObject(ctx);
  JS_SetPropertyStr(ctx, in, "moveX", JS_NewFloat64(ctx, pad.moveX));
  JS_SetPropertyStr(ctx, in, "moveY", JS_NewFloat64(ctx, pad.moveY));
  JS_SetPropertyStr(ctx, in, "lookX", JS_NewFloat64(ctx, pad.lookX));
  JS_SetPropertyStr(ctx, in, "lookY", JS_NewFloat64(ctx, pad.lookY));
  JS_SetPropertyStr(ctx, in, "run", JS_NewBool(ctx, pad.run));
  JS_SetPropertyStr(ctx, in, "jump", JS_NewBool(ctx, pad.jump));
  JS_SetPropertyStr(ctx, in, "throttle", JS_NewFloat64(ctx, pad.throttle));
  JS_SetPropertyStr(ctx, in, "brake", JS_NewFloat64(ctx, pad.brake));
  JS_SetPropertyStr(ctx, in, "use", JS_NewBool(ctx, pad.use));
  JS_SetPropertyStr(ctx, in, "fly", JS_NewBool(ctx, pad.fly));
  JS_SetPropertyStr(ctx, in, "keyboard", JS_NewBool(ctx, pad.keyboard));
  JS_SetPropertyStr(ctx, in, "lb", JS_NewBool(ctx, pad.lb));
  JS_SetPropertyStr(ctx, in, "summon", JS_NewBool(ctx, pad.summon));
  JS_SetPropertyStr(ctx, in, "sink", JS_NewBool(ctx, pad.sink));
  JS_SetPropertyStr(ctx, in, "rb", JS_NewBool(ctx, pad.rb));
  JS_SetPropertyStr(ctx, in, "a", JS_NewBool(ctx, pad.a));
  JS_SetPropertyStr(ctx, in, "b", JS_NewBool(ctx, pad.b));
  JS_SetPropertyStr(ctx, in, "up", JS_NewBool(ctx, pad.up));
  JS_SetPropertyStr(ctx, in, "down", JS_NewBool(ctx, pad.down));
  JS_SetPropertyStr(ctx, in, "x", JS_NewBool(ctx, pad.x));
  JS_SetPropertyStr(ctx, in, "left", JS_NewBool(ctx, pad.left));
  JS_SetPropertyStr(ctx, in, "right", JS_NewBool(ctx, pad.right));
  // the desktops' keyboard and mouse (not set on a controller-only port)
  if (!pad.keysHeld.empty() || !pad.keysPressed.empty() || pad.mouseDX != 0 || pad.mouseDY != 0) {
    auto list = [ctx](const std::vector<std::string>& names) {
      JSValue a = JS_NewArray(ctx);
      for (size_t k = 0; k < names.size(); k++) JS_SetPropertyUint32(ctx, a, uint32_t(k), JS_NewString(ctx, names[k].c_str()));
      return a;
    };
    JS_SetPropertyStr(ctx, in, "keysHeld", list(pad.keysHeld));
    JS_SetPropertyStr(ctx, in, "keysPressed", list(pad.keysPressed));
    JS_SetPropertyStr(ctx, in, "mouseX", JS_NewFloat64(ctx, pad.mouseDX));
    JS_SetPropertyStr(ctx, in, "mouseY", JS_NewFloat64(ctx, pad.mouseDY));
  }
  JSValue args[2] = {in, JS_NewFloat64(ctx, dt)};
  JSValue r = JS_Call(ctx, impl_->stepFn, impl_->player, 2, args);
  JS_FreeValue(ctx, args[0]);
  JS_FreeValue(ctx, args[1]);
  check(ctx, r, "step");
  View v;
  v.x = float(num(ctx, r, "x"));
  v.y = float(num(ctx, r, "y"));
  v.z = float(num(ctx, r, "z"));
  v.yaw = float(num(ctx, r, "yaw"));
  v.pitch = float(num(ctx, r, "pitch"));
  JSValue cam = JS_GetPropertyStr(ctx, r, "camera"), target = JS_GetPropertyStr(ctx, r, "target");
  v.camX = float(num(ctx, cam, "x"));
  v.camY = float(num(ctx, cam, "y"));
  v.camZ = float(num(ctx, cam, "z"));
  v.lookX = float(num(ctx, target, "x"));
  v.lookY = float(num(ctx, target, "y"));
  v.lookZ = float(num(ctx, target, "z"));
  JS_FreeValue(ctx, cam);
  JS_FreeValue(ctx, target);
  JSValue place = JS_GetPropertyStr(ctx, r, "place");
  const char* s = JS_ToCString(ctx, place);
  v.place = s ? s : "";
  JS_FreeCString(ctx, s);
  JS_FreeValue(ctx, place);
  const auto modeName = str(ctx, r, "mode");
  v.treeFalls = typedArray<float>(ctx, r, "treeFalls");
  v.paneHits = typedArray<float>(ctx, r, "paneHits");
  v.fallen = typedArray<float>(ctx, r, "fallen");
  v.waste = typedArray<float>(ctx, r, "waste");
  v.sight = typedArray<float>(ctx, r, "sight");
  if (const std::string names = str(ctx, r, "names"); !names.empty())
    for (const auto& n : nlohmann::json::parse(names)) v.names.push_back({n[0], n[1], n[2], n[3]});
  v.driving = modeName == "drive";
  if (v.driving) {
    v.beamYaw = float(num(ctx, r, "beamYaw"));
    v.headlights = std::isfinite(v.beamYaw);
    if (v.headlights) v.beamPitch = float(num(ctx, r, "beamPitch"));
  }
  v.flying = modeName == "pilot" || modeName == "fly";
  v.mph = float(num(ctx, r, "mph"));
  {
    JSValue dial = JS_GetPropertyStr(ctx, r, "dial");
    if (JS_IsObject(dial)) v.dialStrokes = typedArray<float>(ctx, dial, "strokes"), v.dialLabels = typedArray<float>(ctx, dial, "labels");
    JS_FreeValue(ctx, dial);
  }
  {
    JSValue flight = JS_GetPropertyStr(ctx, r, "flight");
    if (JS_IsObject(flight)) {
      v.flightMarks = typedArray<float>(ctx, flight, "marks");
      JSValue words = JS_GetPropertyStr(ctx, flight, "words");
      const int n = int(num(ctx, words, "length"));
      for (int i = 0; i < n; i++) {
        JSValue w = JS_GetPropertyUint32(ctx, words, uint32_t(i));
        const char* s = JS_ToCString(ctx, w);
        v.flightWords.emplace_back(s ? s : "");
        JS_FreeCString(ctx, s);
        JS_FreeValue(ctx, w);
      }
      JS_FreeValue(ctx, words);
    }
    JS_FreeValue(ctx, flight);
  }
  {
    const double tank = num(ctx, r, "nitroTank");
    v.nitroTank = std::isnan(tank) ? -1.0f : float(tank);
    v.nitroOn = num(ctx, r, "nitroOn") > 0.5;
  }
  v.hint = str(ctx, r, "hint");
  v.vehicle = str(ctx, r, "vehicle");
  v.drink = str(ctx, r, "drink");
  {
    JSValue tk = JS_GetPropertyStr(ctx, r, "talk");
    if (JS_IsObject(tk)) {
      v.talkSay = str(ctx, tk, "say");
      v.talkPick = int(num(ctx, tk, "pick"));
      JSValue cs = JS_GetPropertyStr(ctx, tk, "choices");
      for (int k = 0, n = int(num(ctx, cs, "length")); k < n; k++) {
        JSValue c = JS_GetPropertyUint32(ctx, cs, uint32_t(k));
        const char* cc = JS_ToCString(ctx, c);
        v.talkChoices.push_back(cc ? cc : "");
        JS_FreeCString(ctx, cc);
        JS_FreeValue(ctx, c);
      }
      JS_FreeValue(ctx, cs);
    }
    JS_FreeValue(ctx, tk);
  }
  v.scope = float(num(ctx, r, "scope"));
  v.panel = str(ctx, r, "panel");
  {
    JSValue wh = JS_GetPropertyStr(ctx, r, "wheel");
    if (JS_IsObject(wh)) {
      v.wheelHover = int(num(ctx, wh, "hover"));
      v.wheelCurrent = str(ctx, wh, "current");
      JSValue sl = JS_GetPropertyStr(ctx, wh, "slots");
      for (int k = 0, n = int(num(ctx, sl, "length")); k < n; k++) {
        JSValue e = JS_GetPropertyUint32(ctx, sl, uint32_t(k));
        JSValue em = JS_GetPropertyStr(ctx, e, "empty");
        v.wheel.push_back({str(ctx, e, "label"), str(ctx, e, "weapon"), str(ctx, e, "more"), bool(JS_ToBool(ctx, em))});
        JS_FreeValue(ctx, em);
        JS_FreeValue(ctx, e);
      }
      JS_FreeValue(ctx, sl);
    }
    JS_FreeValue(ctx, wh);
  }
  v.roll = float(num(ctx, r, "roll"));
  {
    JSValue u = JS_GetPropertyStr(ctx, r, "up");
    if (JS_IsObject(u)) {
      v.upX = float(num(ctx, u, "x"));
      v.upY = float(num(ctx, u, "y"));
      v.upZ = float(num(ctx, u, "z"));
    } else {
      v.upX = v.upY = v.upZ = 0;
    }
    JS_FreeValue(ctx, u);
  }
  const double scale = num(ctx, r, "sceneScale");
  v.sceneScale = scale >= 0.7 && scale <= 1 ? float(scale) : 0;
  v.fovScale = float(num(ctx, r, "fovScale"));
  {
    const double n = num(ctx, r, "near");
    v.nearPlane = n > 0 ? float(n) : 0.5f;  // (an older logic bundle without it: as before)
  }
  {
    JSValue f = JS_GetPropertyStr(ctx, r, "filter");
    auto read = [&](const char* name, float* out, int n) {
      JSValue a = JS_GetPropertyStr(ctx, f, name);
      for (int k = 0; k < n; k++) {
        JSValue e = JS_GetPropertyUint32(ctx, a, uint32_t(k));
        double d = 0;
        JS_ToFloat64(ctx, &d, e);
        out[k] = float(d);
        JS_FreeValue(ctx, e);
      }
      JS_FreeValue(ctx, a);
    };
    read("matrix", v.colour, 9);
    read("offset", v.offset, 3);
    v.blur = float(num(ctx, f, "blur"));
    JS_FreeValue(ctx, f);
  }
  JS_FreeValue(ctx, r);
  return v;
}

double Script::look(const std::string& name) {
  JSValue look = JS_GetPropertyStr(impl_->ctx, impl_->game, "look");
  const double v = num(impl_->ctx, look, name.c_str());
  JS_FreeValue(impl_->ctx, look);
  return v;
}

std::string Script::text(const std::string& name) { return str(impl_->ctx, impl_->game, name.c_str()); }

std::unordered_map<std::string, uint32_t> Script::coverColours() {
  JSContext* ctx = impl_->ctx;
  std::unordered_map<std::string, uint32_t> out;
  JSValue look = JS_GetPropertyStr(ctx, impl_->game, "look");
  JSValue cover = JS_GetPropertyStr(ctx, look, "COVER_COLOURS");
  JSPropertyEnum* props = nullptr;
  uint32_t n = 0;
  if (JS_GetOwnPropertyNames(ctx, &props, &n, cover, JS_GPN_STRING_MASK | JS_GPN_ENUM_ONLY) == 0) {
    for (uint32_t k = 0; k < n; k++) {
      const char* name = JS_AtomToCString(ctx, props[k].atom);
      JSValue v = JS_GetProperty(ctx, cover, props[k].atom);
      double d = 0;
      JS_ToFloat64(ctx, &d, v);
      out[name] = uint32_t(d);
      JS_FreeValue(ctx, v);
      JS_FreeCString(ctx, name);
      JS_FreeAtom(ctx, props[k].atom);
    }
    js_free(ctx, props);
  }
  JS_FreeValue(ctx, cover);
  JS_FreeValue(ctx, look);
  return out;
}


// The original logic bundle did not export material properties.
static float surfaceValue(JSContext* ctx, JSValueConst m, const char* name, float fallback) {
  const double v = num(ctx, m, name);
  return std::isfinite(v) ? std::clamp(float(v), 0.f, 1.f) : fallback;
}

// Pattern IDs are discrete. The [0,1] range used for roughness would
// silently turn every patterned surface into cloth.
static float detailKind(JSContext* ctx, JSValueConst m) {
  const double v = num(ctx, m, "detailKind");
  // (10 to 15: LAMPLIGHT's, world/lampPools.ts, and flames' and smoke's, world/fire.ts; 20 to 28, a room's: render/roomShade.ts; 29, a shop's goods: world/goods.ts; 30, turf: world/meadow.ts)
  return ((v >= 1 && v <= 15) || (v >= 20 && v <= 30)) && v == std::floor(v) ? float(v) : 0.f;
}

void Script::moversFrame(std::vector<MoverShape>& added, std::vector<MoverDraw>& draws, float camX, float camZ, std::vector<int>* removed, std::vector<MoverSkin>* skins, float* turf) {
  JSContext* ctx = impl_->ctx;
  JSValue args[2] = {JS_NewFloat64(ctx, camX), JS_NewFloat64(ctx, camZ)};
  JSValue r = callMethod(ctx, impl_->game, "moversFrame", 2, args);
  JSValue a = JS_GetPropertyStr(ctx, r, "added");
  for (int k = 0, n = int(num(ctx, a, "length")); k < n; k++) {
    JSValue m = JS_GetPropertyUint32(ctx, a, uint32_t(k));
    added.push_back({int(num(ctx, m, "id")), {readArrays(ctx, m), uint32_t(num(ctx, m, "hex")), float(num(ctx, m, "glow")), surfaceValue(ctx, m, "roughness", 1), surfaceValue(ctx, m, "metalness", 0), detailKind(ctx, m), num(ctx, m, "twoSided") > 0.5}, str(ctx, m, "look"), str(ctx, m, "name"), typedArray<uint8_t>(ctx, m, "bone"), typedArray<float>(ctx, m, "share")});
    JS_FreeValue(ctx, m);
  }
  JS_FreeValue(ctx, a);
  if (skins) {
    JSValue s = JS_GetPropertyStr(ctx, r, "skins");
    for (int k = 0, n = int(num(ctx, s, "length")); k < n; k++) {
      JSValue m = JS_GetPropertyUint32(ctx, s, uint32_t(k));
      skins->push_back({int(num(ctx, m, "id")), typedArray<float>(ctx, m, "matrices")});
      JS_FreeValue(ctx, m);
    }
    JS_FreeValue(ctx, s);
  }
  if (removed) {
    JSValue rm = JS_GetPropertyStr(ctx, r, "removed");
    for (int k = 0, n = int(num(ctx, rm, "length")); k < n; k++) {
      JSValue v = JS_GetPropertyUint32(ctx, rm, uint32_t(k));
      int32_t id = 0;
      JS_ToInt32(ctx, &id, v);
      removed->push_back(id);
      JS_FreeValue(ctx, v);
    }
    JS_FreeValue(ctx, rm);
  }
  if (turf) {
    JSValue t = JS_GetPropertyStr(ctx, r, "turf");  // (your feet in the grass, and how far off there's any)
    for (uint32_t k = 0; k < 4 && JS_IsObject(t); k++) {
      JSValue v = JS_GetPropertyUint32(ctx, t, k);
      double n = 0;
      if (!JS_ToFloat64(ctx, &n, v) && std::isfinite(n)) turf[k] = float(n);
      JS_FreeValue(ctx, v);
    }
    JS_FreeValue(ctx, t);
  }
  for (auto& w : walked.draws)
    if (!w.matrices.empty()) draws.push_back({w.id, std::move(w.matrices), std::move(w.colours), w.alpha, w.unlit});
  JSValue d = JS_GetPropertyStr(ctx, r, "draws");
  for (int k = 0, n = int(num(ctx, d, "length")); k < n; k++) {
    JSValue m = JS_GetPropertyUint32(ctx, d, uint32_t(k));
    JSValue un = JS_GetPropertyStr(ctx, m, "unlit");
    const double al = num(ctx, m, "alpha");
    draws.push_back({int(num(ctx, m, "id")), typedArray<float>(ctx, m, "matrices"), typedArray<float>(ctx, m, "colours"), std::isnan(al) ? 1.0f : float(al), bool(JS_ToBool(ctx, un))});
    JS_FreeValue(ctx, un);
    JS_FreeValue(ctx, m);
  }
  JS_FreeValue(ctx, d);
  JS_FreeValue(ctx, r);
}

Script::ThrongFrame Script::throngFrame() {
  JSContext* ctx = impl_->ctx;
  ThrongFrame f;
  JSValue r = callMethod(ctx, impl_->game, "throngFrame", 0, nullptr);
  const auto each = [&](const char* name, auto&& take) {
    JSValue list = JS_GetPropertyStr(ctx, r, name);
    for (int k = 0, n = int(num(ctx, list, "length")); k < n; k++) {
      JSValue m = JS_GetPropertyUint32(ctx, list, uint32_t(k));
      take(m);
      JS_FreeValue(ctx, m);
    }
    JS_FreeValue(ctx, list);
  };
  if (JS_IsObject(r)) {
    f.bones = int(num(ctx, r, "bones"));
    f.moving = typedArray<float>(ctx, r, "moving");
    f.hidden = num(ctx, r, "hidden") > 0;
    each("added", [&](JSValueConst m) {
      f.added.push_back({int(num(ctx, m, "of")), int(num(ctx, m, "level")), {int(num(ctx, m, "id")), {readArrays(ctx, m), 0xffffff, 0, surfaceValue(ctx, m, "roughness", 1), surfaceValue(ctx, m, "metalness", 0), detailKind(ctx, m)}, "", "", typedArray<uint8_t>(ctx, m, "bone"), typedArray<float>(ctx, m, "share")}});
    });
    each("strides", [&](JSValueConst m) { f.strides.push_back({int(num(ctx, m, "of")), typedArray<float>(ctx, m, "rows")}); });
    each("draws", [&](JSValueConst m) { f.draws.push_back({int(num(ctx, m, "id")), typedArray<float>(ctx, m, "matrices"), typedArray<float>(ctx, m, "poses"), typedArray<float>(ctx, m, "cloth")}); });
  }
  JS_FreeValue(ctx, r);
  return f;
}

int Script::setSolids(const std::vector<uint8_t>& bytes, float tileSize) {
  JSContext* ctx = impl_->ctx;
  JSValue args[2] = {JS_NewArrayBufferCopy(ctx, bytes.data(), bytes.size()), JS_NewFloat64(ctx, tileSize)};
  JSValue r = callMethod(ctx, impl_->game, "setSolids", 2, args);
  int32_t n = 0;
  JS_ToInt32(ctx, &n, r);
  JS_FreeValue(ctx, r);
  return n;
}

int Script::setSectors(const std::string& json, float radius) {
  JSContext* ctx = impl_->ctx;
  JSValue args[2] = {JS_NewString(ctx, json.c_str()), JS_NewFloat64(ctx, radius)};
  JSValue r = callMethod(ctx, impl_->game, "setSectors", 2, args);
  int32_t n = 0;
  JS_ToInt32(ctx, &n, r);
  JS_FreeValue(ctx, r);
  return n;
}

void Script::nativeVideo(bool& eryri, int& textures, float& distance, int& fps, FarReach& reach) {
  JSContext* ctx = impl_->ctx;
  JSValue r = callMethod(ctx, impl_->game, "nativeVideo", 0, nullptr);
  const char* s = JS_ToCString(ctx, r);
  const nlohmann::json j = nlohmann::json::parse(s ? s : "{}", nullptr, false);
  JS_FreeCString(ctx, s);
  JS_FreeValue(ctx, r);
  eryri = j.is_object() && j.value("engine", std::string()) == "eryri";
  distance = j.is_object() ? j.value("distance", 1.f) : 1.f;
  textures = j.is_object() ? j.value("textures", 1) : 1;
  fps = j.is_object() ? std::clamp(j.value("fps", 0), 0, 240) : 0;
  reach = {};
  if (j.is_object()) reach = {j.value("clouds", true), j.value("everything", false), std::clamp(j.value("wide", 1.f), 1.f, 8.f), std::clamp(j.value("blocks", 1.f), 1.f, 8.f)};
}

void Script::nativeEryriFailed(const std::string& reason) {
  JSValue args[1] = {JS_NewString(impl_->ctx, reason.c_str())};
  JS_FreeValue(impl_->ctx, callMethod(impl_->ctx, impl_->game, "nativeEryriFailed", 1, args));
}

std::string Script::travelPending() {
  JSContext* ctx = impl_->ctx;
  JSValue r = callMethod(ctx, impl_->game, "travelPending", 0, nullptr);
  const char* s = JS_ToCString(ctx, r);
  std::string out = s ? s : "";
  JS_FreeCString(ctx, s);
  JS_FreeValue(ctx, r);
  return out;
}

bool Script::arrive(const std::string& text) {
  JSContext* ctx = impl_->ctx;
  JSValue args[1] = {JS_NewString(ctx, text.c_str())};
  JSValue r = callMethod(ctx, impl_->game, "arrive", 1, args);  // (its arguments freed by callMethod)
  const bool ok = JS_ToBool(ctx, r) > 0;
  JS_FreeValue(ctx, r);
  return ok;
}

bool Script::groundCut(float out[7]) {
  JSContext* ctx = impl_->ctx;
  JSValue r = callMethod(ctx, impl_->game, "groundCut", 0, nullptr);
  const char* s = JS_ToCString(ctx, r);
  const std::string text = s ? s : "";
  JS_FreeCString(ctx, s);
  JS_FreeValue(ctx, r);
  if (text.empty()) return false;
  return std::sscanf(text.c_str(), "%f,%f,%f,%f,%f,%f,%f", &out[0], &out[1], &out[2], &out[3], &out[4], &out[5], &out[6]) == 7;
}

std::vector<float> Script::roomLight(float x, float y, float z) {
  JSContext* ctx = impl_->ctx;
  JSValue args[3] = {JS_NewFloat64(ctx, x), JS_NewFloat64(ctx, y), JS_NewFloat64(ctx, z)};
  JSValue r = callMethod(ctx, impl_->game, "roomLightAt", 3, args);
  std::vector<float> out;
  if (JS_IsObject(r)) out = typedArrayOf<float>(ctx, r);
  JS_FreeValue(ctx, r);
  return out;
}

std::string Script::sectorUpdate(float x, float z) {
  JSContext* ctx = impl_->ctx;
  JSValue args[2] = {JS_NewFloat64(ctx, x), JS_NewFloat64(ctx, z)};
  JSValue r = callMethod(ctx, impl_->game, "sectorUpdate", 2, args);
  const char* s = JS_ToCString(ctx, r);
  std::string out = s ? s : "";
  JS_FreeCString(ctx, s);
  JS_FreeValue(ctx, r);
  return out;
}

void Script::addSector(const std::string& key, const std::vector<uint8_t>& solids, const std::string& decks, const std::string& roads, const std::string& buildings, float x, float z) {
  JSContext* ctx = impl_->ctx;
  JSValue args[7] = {JS_NewString(ctx, key.c_str()), JS_NewArrayBufferCopy(ctx, solids.data(), solids.size()), JS_NewString(ctx, decks.c_str()), JS_NewString(ctx, roads.c_str()), JS_NewString(ctx, buildings.c_str()), JS_NewFloat64(ctx, x), JS_NewFloat64(ctx, z)};
  JS_FreeValue(ctx, callMethod(ctx, impl_->game, "addSector", 7, args));
}

void Script::setJoins(const std::string& json) {
  JSValue args[1] = {JS_NewString(impl_->ctx, json.c_str())};
  JS_FreeValue(impl_->ctx, callMethod(impl_->ctx, impl_->game, "setJoins", 1, args));
}

void Script::setLand(const std::vector<int>& runs, float tileSize) {
  JSContext* ctx = impl_->ctx;
  JSValue args[2] = {JS_NewString(ctx, nlohmann::json(runs).dump().c_str()), JS_NewFloat64(ctx, tileSize)};
  JS_FreeValue(ctx, callMethod(ctx, impl_->game, "setLand", 2, args));
}

std::string Script::joined(const std::string& kind, const std::string& text, const std::vector<Joined>& others) {
  if (others.empty()) return text;
  nlohmann::json list = nlohmann::json::array();
  for (const Joined& o : others) {
    list.push_back({{"x", o.x}, {"z", o.z}, {"text", o.text}});
    if (o.island) list.back()["island"] = true;
  }
  JSContext* ctx = impl_->ctx;
  JSValue args[3] = {JS_NewString(ctx, kind.c_str()), JS_NewString(ctx, text.c_str()), JS_NewString(ctx, list.dump().c_str())};
  JSValue r = callMethod(ctx, impl_->game, "joined", 3, args);
  const char* s = JS_ToCString(ctx, r);
  std::string out = s ? s : "";
  JS_FreeCString(ctx, s);
  JS_FreeValue(ctx, r);
  return out;
}

void Script::dropSector(const std::string& key) {
  JSContext* ctx = impl_->ctx;
  JSValue args[1] = {JS_NewString(ctx, key.c_str())};
  JS_FreeValue(ctx, callMethod(ctx, impl_->game, "dropSector", 1, args));
}

void Script::relayerSectors(float tileSize) {
  JSContext* ctx = impl_->ctx;
  JSValue args[1] = {JS_NewFloat64(ctx, tileSize)};
  JS_FreeValue(ctx, callMethod(ctx, impl_->game, "relayerSectors", 1, args));
}

size_t Script::heapBytes() const {
  JSMemoryUsage u;
  JS_ComputeMemoryUsage(impl_->rt, &u);
  return size_t(u.malloc_size);
}

// (asked by the engine every few thousand steps, wherever it's got to: never told to stop, which isn't safe in the middle
// of a generator: tailor.cpp)
static int stillStarting(JSContext*, void*) {
  static auto last = std::chrono::steady_clock::now();
  if (const auto now = std::chrono::steady_clock::now(); now - last > std::chrono::milliseconds(200)) {
    mapfiles::stillWaiting();
    last = std::chrono::steady_clock::now();
  }
  return 0;
}
void Script::starting(bool on) { JS_SetInterruptHandler(impl_->rt, on ? stillStarting : nullptr, nullptr); }

void Script::cleanUpAt(size_t bytes) { JS_SetGCThreshold(impl_->rt, bytes); }

size_t Script::cleanUpDueAt() const { return JS_GetGCThreshold(impl_->rt); }

std::string Script::heapReport() const {
  JSMemoryUsage u;
  JS_ComputeMemoryUsage(impl_->rt, &u);
  char out[320];
  std::snprintf(out, sizeof out, "objects %lldk (%lld MB), strings %lldk (%lld MB), arrays %lldk with %lldk elements, binary %lld MB, props %lld MB, shapes %lld MB",
                (long long)u.obj_count / 1000, (long long)u.obj_size >> 20, (long long)u.str_count / 1000, (long long)u.str_size >> 20, (long long)u.array_count / 1000,
                (long long)u.fast_array_elements / 1000, (long long)u.binary_object_size >> 20, (long long)u.prop_size >> 20, (long long)u.shape_size >> 20);
  return out;
}

bool Script::sectorWork(double ms) {
  JSContext* ctx = impl_->ctx;
  JSValue args[1] = {JS_NewFloat64(ctx, ms)};
  JSValue r = callMethod(ctx, impl_->game, "sectorWork", 1, args);
  const bool ready = JS_ToBool(ctx, r) > 0;
  JS_FreeValue(ctx, r);
  return ready;
}

int Script::setBuildings(const std::string& json) {
  JSContext* ctx = impl_->ctx;
  JSValue v = JS_ParseJSON(ctx, json.c_str(), json.size(), "buildings.json");
  check(ctx, v, "buildings.json");
  JSValue args[1] = {v};
  JSValue r = callMethod(ctx, impl_->game, "setBuildings", 1, args);
  int32_t n = 0;
  JS_ToInt32(ctx, &n, r);
  JS_FreeValue(ctx, r);
  return n;
}

int Script::setWater(const std::string& json) {
  JSContext* ctx = impl_->ctx;
  JSValue v = JS_ParseJSON(ctx, json.c_str(), json.size(), "water.json");
  check(ctx, v, "water.json");
  JSValue args[1] = {v};
  JSValue r = callMethod(ctx, impl_->game, "setWater", 1, args);
  int32_t n = 0;
  JS_ToInt32(ctx, &n, r);
  JS_FreeValue(ctx, r);
  return n;
}

int Script::setAirfield(const std::string& json) {
  JSContext* ctx = impl_->ctx;
  JSValue v = JS_ParseJSON(ctx, json.c_str(), json.size(), "airfield.json");
  check(ctx, v, "airfield.json");
  JSValue args[1] = {v};
  JSValue r = callMethod(ctx, impl_->game, "setAirfield", 1, args);
  int32_t n = 0;
  JS_ToInt32(ctx, &n, r);
  JS_FreeValue(ctx, r);
  return n;
}

int Script::createTrains(const std::string& railJson) {
  JSContext* ctx = impl_->ctx;
  JSValue rail = JS_ParseJSON(ctx, railJson.c_str(), railJson.size(), "railway-built.json");
  check(ctx, rail, "railway-built.json");
  JSValue args[2] = {rail, JS_NewCFunction(ctx, floorAtJs, "floorAt", 2)};
  JSValue r = callMethod(ctx, impl_->game, "createTrains", 2, args);
  int32_t n = 0;
  JS_ToInt32(ctx, &n, r);
  JS_FreeValue(ctx, r);
  return n;
}

int Script::joinRailway(const std::string& railJson, float x, float z) {
  JSContext* ctx = impl_->ctx;
  JSValue rail = JS_ParseJSON(ctx, railJson.c_str(), railJson.size(), "railway-built.json");
  check(ctx, rail, "railway-built.json");
  JSValue args[4] = {rail, JS_NewCFunction(ctx, floorAtJs, "floorAt", 2), JS_NewFloat64(ctx, x), JS_NewFloat64(ctx, z)};
  JSValue r = callMethod(ctx, impl_->game, "joinRailway", 4, args);
  int32_t n = 0;
  JS_ToInt32(ctx, &n, r);
  JS_FreeValue(ctx, r);
  return n;
}

void Script::setDecks(const std::string& decksJson) {
  JSContext* ctx = impl_->ctx;
  JSValue decks = JS_ParseJSON(ctx, decksJson.c_str(), decksJson.size(), "decks.json");
  check(ctx, decks, "decks.json");
  JS_FreeValue(ctx, callMethod(ctx, impl_->game, "setDecks", 1, &decks));
}

void Script::createTown(const std::string& roadsJson) {
  JSContext* ctx = impl_->ctx;
  JSValue roads = JS_ParseJSON(ctx, roadsJson.c_str(), roadsJson.size(), "roads-public.json");
  check(ctx, roads, "roads-public.json");
  auto wooded = [](JSContext* c, JSValueConst, int count, JSValueConst* values) -> JSValue {
    auto* self = static_cast<Script*>(JS_GetContextOpaque(c));
    double x=0, z=0;
    if (count<2 || JS_ToFloat64(c,&x,values[0]) || JS_ToFloat64(c,&z,values[1])) return JS_FALSE;
    return JS_NewBool(c,self->wooded && self->wooded(float(x),float(z),count > 2 && JS_ToBool(c,values[2])));
  };
  auto field = [](JSContext* c, JSValueConst, int count, JSValueConst* values) -> JSValue {
    auto* self = static_cast<Script*>(JS_GetContextOpaque(c));
    double x=0, z=0;
    if (count<2 || JS_ToFloat64(c,&x,values[0]) || JS_ToFloat64(c,&z,values[1])) return JS_UNDEFINED;
    const int is = self->field ? self->field(float(x),float(z)) : -1;
    return is < 0 ? JS_UNDEFINED : JS_NewBool(c, is == 1);
  };
  JSValue args[4] = {roads, JS_NewCFunction(ctx, floorAtJs, "floorAt", 2), JS_NewCFunction(ctx, wooded, "wooded", 2), JS_NewCFunction(ctx, field, "field", 2)};
  JS_FreeValue(ctx, impl_->town);
  impl_->town = callMethod(ctx, impl_->game, "createTown", 4, args);
}

Script::Foliage Script::foliage() {
  JSContext* ctx = impl_->ctx;
  Foliage out;
  JSValue r = callMethod(ctx, impl_->game, "plantShapes", 0, nullptr);
  const int n = int(num(ctx, r, "length"));
  for (int k = 0; k < n; k++) {
    JSValue m = JS_GetPropertyUint32(ctx, r, uint32_t(k));
    out.shapes.push_back(readArrays(ctx, m));
    JS_FreeValue(ctx, m);
  }
  JS_FreeValue(ctx, r);
  JSValue greens = callMethod(ctx, impl_->game, "plantGreens", 0, nullptr);
  out.greens = typedArrayOf<uint32_t>(ctx, greens);
  JS_FreeValue(ctx, greens);
  JSValue leaves = callMethod(ctx, impl_->game, "leafAtlas", 0, nullptr);
  out.leaves = typedArrayOf<uint8_t>(ctx, leaves);
  JS_FreeValue(ctx, leaves);
  out.size = int(num(ctx, impl_->game, "LEAF_ATLAS"));
  JSValue reach = JS_GetPropertyStr(ctx, impl_->game, "PLANT_REACH");
  for (uint32_t k = 0; k < 3; k++) {
    JSValue v = JS_GetPropertyUint32(ctx, reach, k);
    double d = 0;
    JS_ToFloat64(ctx, &d, v);
    JS_FreeValue(ctx, v);
    out.reach.push_back(float(d));
  }
  JS_FreeValue(ctx, reach);
  return out;
}

std::vector<Script::Shape> Script::townShapes() {
  JSContext* ctx = impl_->ctx;
  JSValue r = callMethod(ctx, impl_->town, "shapes", 0, nullptr);
  std::vector<Shape> out;
  const int n = int(num(ctx, r, "length"));
  for (int k = 0; k < n; k++) {
    JSValue m = JS_GetPropertyUint32(ctx, r, uint32_t(k));
    out.push_back({readArrays(ctx, m), uint32_t(num(ctx, m, "hex")), float(num(ctx, m, "glow")), surfaceValue(ctx, m, "roughness", 1), surfaceValue(ctx, m, "metalness", 0), detailKind(ctx, m), num(ctx, m, "twoSided") > 0.5});
    JS_FreeValue(ctx, m);
  }
  JS_FreeValue(ctx, r);
  return out;
}

std::vector<Script::Instances> Script::stepTown(float x, float z, float dt, float minutes, float camX, float camZ, bool lampsOn) {
  JSContext* ctx = impl_->ctx;
  JSValue args[7] = {JS_NewFloat64(ctx, x), JS_NewFloat64(ctx, z), JS_NewFloat64(ctx, dt), JS_NewFloat64(ctx, minutes),
                     JS_NewFloat64(ctx, camX), JS_NewFloat64(ctx, camZ), JS_NewBool(ctx, lampsOn)};
  JSValue r = callMethod(ctx, impl_->town, "step", 7, args);
  std::vector<Instances> out;
  const int n = int(num(ctx, r, "length"));
  for (int k = 0; k < n; k++) {
    JSValue m = JS_GetPropertyUint32(ctx, r, uint32_t(k));
    out.push_back({typedArray<float>(ctx, m, "matrices"), typedArray<float>(ctx, m, "colours")});
    JS_FreeValue(ctx, m);
  }
  JS_FreeValue(ctx, r);
  return out;
}

std::string Script::loadingLine(float seconds, int start, const std::string& lang) {
  JSContext* ctx = impl_->ctx;
  JSValue args[3] = {JS_NewFloat64(ctx, seconds), JS_NewInt32(ctx, start), JS_NewString(ctx, lang.c_str())};
  JSValue r = callMethod(ctx, impl_->game, "loadingLine", 3, args);
  const char* s = JS_ToCString(ctx, r);
  std::string out = s ? s : "";
  JS_FreeCString(ctx, s);
  JS_FreeValue(ctx, r);
  return out;
}

namespace {
nlohmann::json jsonFrom(JSContext* ctx, JSValue r, const char* none) {
  const char* s = JS_ToCString(ctx, r);
  nlohmann::json j = nlohmann::json::parse(s ? s : none, nullptr, false);
  JS_FreeCString(ctx, s);
  JS_FreeValue(ctx, r);
  return j.is_discarded() ? nlohmann::json::parse(none) : j;
}

std::vector<Script::Mark> marksFrom(const nlohmann::json& j) {
  std::vector<Script::Mark> out;
  out.reserve(j.size());
  for (const auto& m : j) out.push_back({m[0].get<float>(), m[1].get<float>(), m[3].get<float>(), m[2].get<uint32_t>(), m[4].get<std::string>(), m[5].get<std::string>()});
  return out;
}
}  // namespace

std::vector<Script::Mark> Script::mapMarks() { return marksFrom(jsonFrom(impl_->ctx, callMethod(impl_->ctx, impl_->game, "mapMarks", 0, nullptr), "[]")); }
std::vector<Script::Mark> Script::mapMarks(float x, float z) {
  JSValue args[2] = {JS_NewFloat64(impl_->ctx, x), JS_NewFloat64(impl_->ctx, z)};
  return marksFrom(jsonFrom(impl_->ctx, callMethod(impl_->ctx, impl_->game, "mapMarks", 2, args), "[]"));
}

std::vector<Script::Mark> Script::shopMarks() { return marksFrom(jsonFrom(impl_->ctx, callMethod(impl_->ctx, impl_->game, "shopMarks", 0, nullptr), "[]")); }

Script::MapKey Script::mapKey() {
  const nlohmann::json j = jsonFrom(impl_->ctx, callMethod(impl_->ctx, impl_->game, "mapKey", 0, nullptr), "{}");
  MapKey k;
  k.open = j.value("open", false);
  k.at = j.value("at", -1);
  k.title = j.value("title", std::string());
  k.found = j.value("found", std::string());
  if (j.contains("rows"))
    for (const auto& r : j["rows"]) k.rows.push_back({r[0].get<std::string>(), r[2].get<std::string>(), r[1].get<uint32_t>(), r[3].get<bool>()});
  return k;
}

void Script::mapKeyDo(const std::string& command, int row) {
  JSValue args[2] = {JS_NewString(impl_->ctx, command.c_str()), JS_NewInt32(impl_->ctx, row)};
  JS_FreeValue(impl_->ctx, callMethod(impl_->ctx, impl_->game, "mapKeyDo", 2, args));
}

bool Script::mapKeyNext(int dir, float& x, float& z) {
  JSValue args[3] = {JS_NewInt32(impl_->ctx, dir), JS_NewFloat64(impl_->ctx, x), JS_NewFloat64(impl_->ctx, z)};
  const nlohmann::json j = jsonFrom(impl_->ctx, callMethod(impl_->ctx, impl_->game, "mapKeyNext", 3, args), "[]");
  if (j.size() != 2) return false;
  x = j[0].get<float>();
  z = j[1].get<float>();
  return true;
}

Script::Crossing Script::crossingFrame(float t, float width) {
  JSValue args[2] = {JS_NewFloat64(impl_->ctx, t), JS_NewFloat64(impl_->ctx, width)};
  JSValue r = callMethod(impl_->ctx, impl_->game, "crossingFrame", 2, args);
  const char* s = JS_ToCString(impl_->ctx, r);
  const nlohmann::json j = nlohmann::json::parse(s ? s : "{}");
  JS_FreeCString(impl_->ctx, s);
  JS_FreeValue(impl_->ctx, r);
  Crossing c;
  c.black = j.value("black", 0.0f);
  c.scene = j.value("scene", 0.0f);
  c.go = j.value("go", false);
  c.dir = j.value("dir", 1.0f);
  c.since = j.value("since", 0.0f);
  c.text = j.value("text", "");
  for (const auto& v : j.value("clouds", nlohmann::json::array())) c.clouds.push_back(v.get<float>());
  return c;
}

void Script::waypointAt(float x, float z, float near) {
  JSValue args[3] = {JS_NewFloat64(impl_->ctx, x), JS_NewFloat64(impl_->ctx, z), JS_NewFloat64(impl_->ctx, near)};
  JS_FreeValue(impl_->ctx, callMethod(impl_->ctx, impl_->game, "waypointAt", 3, args));
}

void Script::castleAt(float x0, float z0, float x1, float z1) {
  JSValue args[4] = {JS_NewFloat64(impl_->ctx, x0), JS_NewFloat64(impl_->ctx, z0), JS_NewFloat64(impl_->ctx, x1), JS_NewFloat64(impl_->ctx, z1)};
  JS_FreeValue(impl_->ctx, callMethod(impl_->ctx, impl_->game, "castleAt", 4, args));
}

Script::Way Script::mapWay() {
  JSValue r = callMethod(impl_->ctx, impl_->game, "mapWay", 0, nullptr);
  const char* s = JS_ToCString(impl_->ctx, r);
  const nlohmann::json j = nlohmann::json::parse(s ? s : "{}");
  JS_FreeCString(impl_->ctx, s);
  JS_FreeValue(impl_->ctx, r);
  Way w;
  if (j.contains("at") && j["at"].is_array()) {
    w.set = true;
    w.x = j["at"][0].get<float>();
    w.z = j["at"][1].get<float>();
    for (const auto& v : j.value("route", nlohmann::json::array())) w.route.push_back(v.get<float>());
  }
  return w;
}

std::vector<Script::RoadLabel> Script::mapRoadLabels(float cx, float cz, float range, float size, float letter) {
  JSValue args[5] = {JS_NewFloat64(impl_->ctx, cx), JS_NewFloat64(impl_->ctx, cz), JS_NewFloat64(impl_->ctx, range), JS_NewFloat64(impl_->ctx, size), JS_NewFloat64(impl_->ctx, letter)};
  JSValue r = callMethod(impl_->ctx, impl_->game, "mapRoadLabels", 5, args);
  const char* s = JS_ToCString(impl_->ctx, r);
  const nlohmann::json j = nlohmann::json::parse(s ? s : "[]");
  JS_FreeCString(impl_->ctx, s);
  JS_FreeValue(impl_->ctx, r);
  std::vector<RoadLabel> out;
  for (const auto& l : j) out.push_back({l[0].get<std::string>(), l[4].get<std::string>(), l[1].get<float>(), l[2].get<float>(), l[3].get<float>()});
  return out;
}

std::string Script::loadSettings() {
  JSValue r = callMethod(impl_->ctx, impl_->game, "loadSettings", 0, nullptr);
  const char* s = JS_ToCString(impl_->ctx, r);
  const std::string out = s ? s : "en";
  JS_FreeCString(impl_->ctx, s);
  JS_FreeValue(impl_->ctx, r);
  return out;
}

void Script::regionStart(float& x, float& z) {
  JSValue r = callMethod(impl_->ctx, impl_->game, "regionStart", 0, nullptr);  // [x, z]
  x = float(num(impl_->ctx, r, "0"));
  z = float(num(impl_->ctx, r, "1"));
  JS_FreeValue(impl_->ctx, r);
}

bool Script::loadGame(float& x, float& z) {
  JSValue r = callMethod(impl_->ctx, impl_->game, "loadGame", 0, nullptr);
  const bool ok = JS_IsObject(r);  // [x, z], or null
  if (ok) {
    x = float(num(impl_->ctx, r, "0"));
    z = float(num(impl_->ctx, r, "1"));
  }
  JS_FreeValue(impl_->ctx, r);
  return ok;
}

std::vector<float> Script::soundFrame(float dt, bool paused, bool away) {
  JSContext* ctx = impl_->ctx;
  JSValue args[3] = {JS_NewFloat64(ctx, dt), JS_NewBool(ctx, paused), JS_NewBool(ctx, away)};
  JSValue r = callMethod(ctx, impl_->game, "soundFrame", 3, args);
  std::vector<float> out = typedArrayOf<float>(ctx, r);
  JS_FreeValue(ctx, r);
  return out;
}

bool Script::wantsConsole() {
  JSValue r = callMethod(impl_->ctx, impl_->game, "wantsConsole", 0, nullptr);
  const bool b = JS_ToBool(impl_->ctx, r);
  JS_FreeValue(impl_->ctx, r);
  return b;
}

bool Script::carriesOn() {
  JSValue r = callMethod(impl_->ctx, impl_->game, "carriesOn", 0, nullptr);
  const bool b = JS_ToBool(impl_->ctx, r);
  JS_FreeValue(impl_->ctx, r);
  return b;
}

std::string Script::chatTab(const std::string& line, bool back) {
  JSValue args[2] = {JS_NewStringLen(impl_->ctx, line.data(), line.size()), JS_NewBool(impl_->ctx, back)};
  JSValue r = callMethod(impl_->ctx, impl_->game, "chatTab", 2, args);
  const char* s = JS_ToCString(impl_->ctx, r);
  const std::string out = s ? s : line;
  JS_FreeCString(impl_->ctx, s);
  JS_FreeValue(impl_->ctx, r);
  return out;
}

std::string Script::chatOffers(const std::string& line) {
  JSValue args[1] = {JS_NewStringLen(impl_->ctx, line.data(), line.size())};
  JSValue r = callMethod(impl_->ctx, impl_->game, "chatOffers", 1, args);
  const char* s = JS_ToCString(impl_->ctx, r);
  const std::string out = s ? s : "";
  JS_FreeCString(impl_->ctx, s);
  JS_FreeValue(impl_->ctx, r);
  return out;
}

void Script::chatTyping() { JS_FreeValue(impl_->ctx, callMethod(impl_->ctx, impl_->game, "chatTyping", 0, nullptr)); }

std::string Script::command(const std::string& line) {
  JSValue args[1] = {JS_NewStringLen(impl_->ctx, line.data(), line.size())};
  JSValue r = callMethod(impl_->ctx, impl_->game, "command", 1, args);
  const char* s = JS_ToCString(impl_->ctx, r);
  const std::string out = s ? s : "";
  JS_FreeCString(impl_->ctx, s);
  JS_FreeValue(impl_->ctx, r);
  return out;
}

std::string Script::toOthers(float dt) {
  JSValue args[1] = {JS_NewFloat64(impl_->ctx, dt)};
  JSValue r = callMethod(impl_->ctx, impl_->game, "toOthers", 1, args);
  const char* s = JS_ToCString(impl_->ctx, r);
  const std::string out = s ? s : "";
  JS_FreeCString(impl_->ctx, s);
  JS_FreeValue(impl_->ctx, r);
  return out;
}

void Script::othersSaid(int status, const std::string& text) {
  JSValue args[2] = {JS_NewInt32(impl_->ctx, status), JS_NewStringLen(impl_->ctx, text.data(), text.size())};
  JS_FreeValue(impl_->ctx, callMethod(impl_->ctx, impl_->game, "othersSaid", 2, args));
}

void Script::sayToAll(const std::string& line) {
  JSValue args[1] = {JS_NewStringLen(impl_->ctx, line.data(), line.size())};
  JS_FreeValue(impl_->ctx, callMethod(impl_->ctx, impl_->game, "sayToAll", 1, args));
}

std::vector<std::pair<std::string, unsigned>> Script::newLines() {
  JSValue r = callMethod(impl_->ctx, impl_->game, "newLines", 0, nullptr);
  const char* s = JS_ToCString(impl_->ctx, r);
  const std::string text = s ? s : "";
  JS_FreeCString(impl_->ctx, s);
  JS_FreeValue(impl_->ctx, r);
  std::vector<std::pair<std::string, unsigned>> out;
  if (!text.empty())
    for (const auto& l : nlohmann::json::parse(text)) out.emplace_back(l[0], l[1]);
  return out;
}

void Script::saveGame() { JS_FreeValue(impl_->ctx, callMethod(impl_->ctx, impl_->game, "saveGame", 0, nullptr)); }

std::string Script::keymap() {
  JSValue r = callMethod(impl_->ctx, impl_->game, "keymap", 0, nullptr);
  const char* s = JS_ToCString(impl_->ctx, r);
  std::string out = s ? s : "[]";
  JS_FreeCString(impl_->ctx, s);
  JS_FreeValue(impl_->ctx, r);
  return out;
}

std::vector<Script::Board> Script::boards(float x, float z) {
  JSValue args[2] = {JS_NewFloat64(impl_->ctx, x), JS_NewFloat64(impl_->ctx, z)};
  JSValue r = callMethod(impl_->ctx, impl_->game, "boards", 2, args);
  const char* s = JS_ToCString(impl_->ctx, r);
  const nlohmann::json j = nlohmann::json::parse(s ? s : "[]");
  JS_FreeCString(impl_->ctx, s);
  JS_FreeValue(impl_->ctx, r);
  std::vector<Board> out;
  for (const auto& b : j) {
    Board bd{b[0].get<float>(), b[1].get<float>(), b[2].get<float>(), b[3].get<std::string>(), b[4].get<float>(), {}};
    for (const auto& row : b[5]) bd.rows.push_back({row[0].get<std::string>(), row[1].get<std::string>(), row[2].get<std::string>(), row[3].get<bool>()});
    out.push_back(std::move(bd));
  }
  return out;
}

std::vector<Script::ShopSign> Script::shopSigns(float x, float z) {
  JSValue args[2] = {JS_NewFloat64(impl_->ctx, x), JS_NewFloat64(impl_->ctx, z)};
  JSValue r = callMethod(impl_->ctx, impl_->game, "shopSigns", 2, args);
  const char* s = JS_ToCString(impl_->ctx, r);
  const nlohmann::json j = nlohmann::json::parse(s ? s : "[]");
  JS_FreeCString(impl_->ctx, s);
  JS_FreeValue(impl_->ctx, r);
  std::vector<ShopSign> out;
  for (const auto& b : j)
    out.push_back({b[0].get<float>(), b[1].get<float>(), b[2].get<float>(), b[3].get<float>(), b[4].get<std::string>(), b[5].get<uint32_t>(), b[6].get<uint32_t>(), b[7].get<uint32_t>(), b[8].get<float>()});
  return out;
}

void Script::face(float heading) {
  JSValue args[1] = {JS_NewFloat64(impl_->ctx, heading)};
  JS_FreeValue(impl_->ctx, callMethod(impl_->ctx, impl_->game, "face", 1, args));
}

void Script::teleport(float x, float z) {
  JSValue args[2] = {JS_NewFloat64(impl_->ctx, x), JS_NewFloat64(impl_->ctx, z)};
  JS_FreeValue(impl_->ctx, callMethod(impl_->ctx, impl_->game, "teleport", 2, args));
}

HudView Script::hud(float dt) {
  JSValue args[] = {JS_NewFloat64(impl_->ctx, dt)};
  JSValue r = callMethod(impl_->ctx, impl_->game, "hud", 1, args);
  const char* s = JS_ToCString(impl_->ctx, r);
  const nlohmann::json j = nlohmann::json::parse(s ? s : "{}");
  JS_FreeCString(impl_->ctx, s);
  JS_FreeValue(impl_->ctx, r);
  HudView h;
  h.scale = j.value("hudScale", 1.f);
  if (j.contains("flight")) {
    const auto& f = j["flight"];
    h.pitch = f.value("pitch",0.f);
    h.roll = f.value("roll",0.f);
    h.speed = f.value("speed","");
    h.altitude = f.value("altitude","");
    h.heading = f.value("heading","");
    h.climb = f.value("climb","");
    h.flightGear = f.value("gear","");
    h.flightMode = f.value("mode","");
    h.flightStatus = f.value("status","");
    h.flightAlert = f.value("alert",false);
  }
  if (j.contains("bars"))
    for (const auto& b : j["bars"]) h.bars.push_back({b.value("label", ""), b.value("text", ""), b.value("share", 1.f), b.value("trail", 1.f), b.value("colour", 0u), b.value("alarm", false)});
  h.debugInfo = j.value("debugInfo", true);
  if (j.contains("players")) {
    const auto& p = j["players"];
    h.title = p.value("title", "");
    h.head = p.value("head", std::vector<std::string>{});
    for (const auto& row : p["rows"]) h.players.push_back({row.value("cells", std::vector<std::string>{}), row.value("note", ""), row.value("you", false)});
  }
  h.wanted = j.value("wanted", 0);
  h.maxWanted = j.value("maxWanted", 5);
  h.violent = j.value("violent", false);
  h.cash = j.value("cash", "");
  h.held = j.value("held", "");
  h.ammo = j.value("ammo", "");
  h.word = j.value("word", "");
  h.cause = j.value("cause", "");
  h.waypoint = j.value("waypoint", "");
  return h;
}

void Script::createMenu(const std::string& about, const std::string& worlds) {
  JSValue args[2] = {JS_NewString(impl_->ctx, about.c_str()), JS_NewString(impl_->ctx, worlds.c_str())};
  JS_FreeValue(impl_->ctx, impl_->menu);
  impl_->menu = callMethod(impl_->ctx, impl_->game, "createMenu", 2, args);
}

float Script::turnPreview(float travel, float x, float y, float dt) {
  auto* ctx = impl_->ctx;
  JSValue args[] = {JS_NewFloat64(ctx, travel), JS_NewFloat64(ctx, x), JS_NewFloat64(ctx, y), JS_NewFloat64(ctx, dt)};
  JSValue result = callMethod(ctx, impl_->menu, "turn", 4, args);
  double zoom = 0;
  JS_ToFloat64(ctx, &zoom, result);
  JS_FreeValue(ctx, result);
  return float(zoom);
}

void Script::menuCommand(const std::string& name) {
  JSValue args[1] = {JS_NewString(impl_->ctx, name.c_str())};
  JS_FreeValue(impl_->ctx, callMethod(impl_->ctx, impl_->menu, "command", 1, args));
}

MenuView Script::menuView() {
  JSValue r = callMethod(impl_->ctx, impl_->menu, "view", 0, nullptr);
  const char* s = JS_ToCString(impl_->ctx, r);
  const nlohmann::json j = nlohmann::json::parse(s ? s : "{}");
  JS_FreeCString(impl_->ctx, s);
  JS_FreeValue(impl_->ctx, r);
  MenuView v;
  v.open = j.value("open", false);
  v.quit = j.value("quit", false);
  v.atTitle = j.value("atTitle", false);
  v.logo = j.value("logo", false);
  v.restart = j.value("restart", "");
  v.portrait = j.value("portrait", 0);
  v.portraitZoom = j.value("zoom", 0.f);
  v.h1 = j.value("h1", false);
  v.grid = j.value("grid", false);
  v.title = j.value("title", "");
  for (const auto& i : j.value("items", nlohmann::json::array())) {
    MenuView::Item it;
    it.kind = i.value("kind", "");
    it.text = i.value("text", "");
    it.keys = i.value("keys", "");
    it.pad = i.value("pad", "");
    it.disabled = i.value("disabled", false);
    it.wide = i.value("wide", false);
    it.done = i.value("done", false);
    it.focused = i.value("focused", false);
    it.at = i.value("at", -1.0f);
    v.items.push_back(std::move(it));
  }
  return v;
}

void Script::createSky() {
  JS_FreeValue(impl_->ctx, impl_->sky);
  impl_->sky = callMethod(impl_->ctx, impl_->game, "createSky", 0, nullptr);
}




namespace {
Sky skyFrom(JSContext* ctx, JSValue r) {
  Sky s;
  s.minutes = float(num(ctx, r, "minutes"));
  s.sunStrength = float(num(ctx, r, "sunStrength"));
  s.ambient = float(num(ctx, r, "ambient"));
  s.fog = float(num(ctx, r, "fog"));
  s.rain = float(num(ctx, r, "rain"));
  const double cover = num(ctx, r, "cover");
  s.cover = cover >= 0 && cover <= 1 ? float(cover) : s.rain;
  s.night = float(num(ctx, r, "night"));
  s.floodRise = float(num(ctx, r, "floodRise"));
  s.fogBeta = float(num(ctx, r, "fogBeta"));
  s.fogHeight = float(num(ctx, r, "fogHeight"));
  s.quake = float(num(ctx, r, "quake"));
  s.groundQuake = float(num(ctx, r, "groundQuake"));
  s.whiteout = float(num(ctx, r, "whiteout"));
  {
    JSValue l = JS_GetPropertyStr(ctx, r, "lightning");
    s.lightning = JS_ToBool(ctx, l);
    JS_FreeValue(ctx, l);
  }
  JSValue lamps = JS_GetPropertyStr(ctx, r, "lampsOn");
  s.lampsOn = JS_ToBool(ctx, lamps);
  JS_FreeValue(ctx, lamps);
  JSValue sun = JS_GetPropertyStr(ctx, r, "sun");
  s.sunX = float(num(ctx, sun, "x"));
  s.sunY = float(num(ctx, sun, "y"));
  s.sunZ = float(num(ctx, sun, "z"));
  JS_FreeValue(ctx, sun);
  s.time = str(ctx, r, "time");
  s.date = str(ctx, r, "date");
  s.weather = str(ctx, r, "weather");
  s.moon = str(ctx, r, "moon");
  JS_FreeValue(ctx, r);
  return s;
}
}  // namespace

Sky Script::tickSky(float dt) {
  JSValue args[1] = {JS_NewFloat64(impl_->ctx, dt)};
  return skyFrom(impl_->ctx, callMethod(impl_->ctx, impl_->sky, "tick", 1, args));
}

Sky Script::titleSky() { return skyFrom(impl_->ctx, callMethod(impl_->ctx, impl_->sky, "title", 0, nullptr)); }

void Script::titleView(float t, float eye[3], float look[3]) {
  JSContext* ctx = impl_->ctx;
  JSValue args[1] = {JS_NewFloat64(ctx, t)};
  JSValue r = callMethod(ctx, impl_->game, "titleView", 1, args);
  for (uint32_t k = 0; k < 6; k++) {
    JSValue v = JS_GetPropertyUint32(ctx, r, k);
    double n = 0;
    JS_ToFloat64(ctx, &n, v);
    JS_FreeValue(ctx, v);
    (k < 3 ? eye[k] : look[k - 3]) = float(n);
  }
  JS_FreeValue(ctx, r);
}

void Script::setTime(float minutes) {
  JSValue args[1] = {JS_NewFloat64(impl_->ctx, minutes)};
  JS_FreeValue(impl_->ctx, callMethod(impl_->ctx, impl_->sky, "setTime", 1, args));
}
