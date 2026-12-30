#include "tailor.h"

#include <algorithm>
#include <cstdio>

#include "quickjs.h"

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#elif defined(__APPLE__)
#include <pthread/qos.h>
#endif

namespace {

// what logic.js looks for as it loads: nothing said, nothing kept
const char* const ALONE =
    "globalThis.console={log(){},info(){},warn(){},error(){}};"
    "globalThis.localStorage={getItem(){return null},setItem(){},removeItem(){}};";

void quietly() {
#ifdef _WIN32
  SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
#elif defined(__APPLE__)
  pthread_set_qos_class_self_np(QOS_CLASS_UTILITY, 0);
#endif
}

void complain(JSContext* ctx, const char* what) {
  JSValue e = JS_GetException(ctx);
  const char* s = JS_ToCString(ctx, e);
  std::printf("tailor: %s: %s\n", what, s ? s : "(unknown)");
  JS_FreeCString(ctx, s);
  JS_FreeValue(ctx, e);
}

bool read(JSContext* ctx, JSValueConst sent, Tailor::Clothes& out) {
  JSValue plan = JS_GetPropertyStr(ctx, sent, "plan"), arrays = JS_GetPropertyStr(ctx, sent, "arrays"), length = JS_GetPropertyStr(ctx, arrays, "length");
  size_t size = 0;
  const char* s = JS_ToCStringLen(ctx, &size, plan);
  uint32_t n = 0;
  bool good = s && JS_ToUint32(ctx, &n, length) == 0 && n > 0;
  if (s) out.plan.assign(s, size);
  for (uint32_t k = 0; good && k < n; k++) {
    JSValue a = JS_GetPropertyUint32(ctx, arrays, k);
    const uint8_t* bytes = JS_GetArrayBuffer(ctx, &size, a);
    if (bytes) out.arrays.emplace_back(bytes, bytes + size);
    else good = false;
    JS_FreeValue(ctx, a);
  }
  JS_FreeCString(ctx, s);
  JS_FreeValue(ctx, length);
  JS_FreeValue(ctx, arrays);
  JS_FreeValue(ctx, plan);
  return good;
}

}  // namespace

Tailor::Tailor(std::string logic) : logic_(std::move(logic)) { thread_ = Worker(Work::Sew, [this] { run(); }, 1024 * 1024); }

Tailor::~Tailor() {
  {
    std::lock_guard<std::mutex> hold(lock_);
    stop_ = true;
  }
  asked_.notify_all();
  thread_.join();
}

Tailor::Answer Tailor::take(int id, const std::string& look, Clothes& out) {
  std::lock_guard<std::mutex> hold(lock_);
  if (const auto it = done_.find(id); it != done_.end()) {
    out = std::move(it->second);
    done_.erase(it);
    return Answer::Ready;
  }
  if (failed_ || std::find(refused_.begin(), refused_.end(), id) != refused_.end()) return Answer::Never;
  if (std::find(wanted_.begin(), wanted_.end(), id) == wanted_.end()) {
    if (look.empty()) wanted_.push_back(id);
    else looks_[id] = look, wanted_.insert(wanted_.begin(), id);
    asked_.notify_one();
  }
  return Answer::NotYet;
}

void Tailor::run() {
  quietly();
  JSRuntime* rt = JS_NewRuntime();
  JS_SetMaxStackSize(rt, 256 * 1024);  // (a thread's own stack is small: 512 KB on macOS)
  JSContext* ctx = JS_NewContext(rt);
  JSValue ran = JS_Eval(ctx, ALONE, std::char_traits<char>::length(ALONE), "alone.js", JS_EVAL_TYPE_GLOBAL);
  JS_FreeValue(ctx, ran);
  ran = JS_Eval(ctx, logic_.c_str(), logic_.size(), "logic.js", JS_EVAL_TYPE_GLOBAL);
  bool good = !JS_IsException(ran);
  if (!good) complain(ctx, "logic.js");
  JS_FreeValue(ctx, ran);
  std::string().swap(logic_);
  JSValue global = JS_GetGlobalObject(ctx), game = JS_GetPropertyStr(ctx, global, "Game"), make = JS_GetPropertyStr(ctx, game, "tailorJob");
  if (good && !JS_IsFunction(ctx, make)) {
    std::printf("tailor: logic.js has no tailorJob\n");
    good = false;
  }
  if (good) {
    // all of them, before they're near enough to be asked for
    JSValue looks = JS_GetPropertyStr(ctx, game, "TAILORED"), length = JS_GetPropertyStr(ctx, looks, "length");
    int32_t n = 0;
    JS_ToInt32(ctx, &n, length);
    JS_FreeValue(ctx, length);
    std::lock_guard<std::mutex> hold(lock_);
    for (int k = 0; k < n; k++) {
      int32_t id = 0;
      JSValue one = JS_GetPropertyUint32(ctx, looks, uint32_t(k));
      JS_ToInt32(ctx, &id, one);
      JS_FreeValue(ctx, one);
      if (std::find(wanted_.begin(), wanted_.end(), id) == wanted_.end()) wanted_.push_back(id);
    }
    JS_FreeValue(ctx, looks);
  }
  while (good) {
    int id = 0;
    std::string look;
    {
      std::unique_lock<std::mutex> hold(lock_);
      asked_.wait(hold, [this] { return stop_ || !wanted_.empty(); });
      if (stop_) break;
      id = wanted_.front();
      if (const auto it = looks_.find(id); it != looks_.end()) look = std::move(it->second), looks_.erase(it);
    }
    // (a piece at a time: the game closing doesn't wait for the whole of it. Not by the engine's own way of being cut off,
    // JS_SetInterruptHandler: in the middle of a generator that's a crash now and then, as it frees an array)
    JSValue args[2] = {JS_NewInt32(ctx, id), look.empty() ? JS_UNDEFINED : JS_NewStringLen(ctx, look.data(), look.size())};
    JSValue job = JS_Call(ctx, make, game, 2, args), next = JS_GetPropertyStr(ctx, job, "next"), sent = JS_UNDEFINED;
    for (bool done = false; !done && !stop_;) {
      JSValue step = JS_Call(ctx, next, job, 0, nullptr), ended = JS_GetPropertyStr(ctx, step, "done");
      done = JS_IsException(step) || JS_ToBool(ctx, ended) != 0;
      if (done) sent = JS_IsException(step) ? JS_EXCEPTION : JS_GetPropertyStr(ctx, step, "value");
      JS_FreeValue(ctx, ended);
      JS_FreeValue(ctx, step);
    }
    JS_FreeValue(ctx, next);
    JS_FreeValue(ctx, job);
    JS_FreeValue(ctx, args[1]);
    if (stop_) {
      JS_FreeValue(ctx, sent);
      break;
    }
    Clothes clothes;
    const bool made = !JS_IsException(sent) && read(ctx, sent, clothes);
    if (!made) complain(ctx, "tailorJob");
    JS_FreeValue(ctx, sent);
    std::lock_guard<std::mutex> hold(lock_);
    wanted_.erase(std::remove(wanted_.begin(), wanted_.end(), id), wanted_.end());
    if (made) done_[id] = std::move(clothes);
    else refused_.push_back(id);
  }
  {
    std::lock_guard<std::mutex> hold(lock_);
    failed_ = true;
  }
  JS_FreeValue(ctx, make);
  JS_FreeValue(ctx, game);
  JS_FreeValue(ctx, global);
  JS_FreeContext(ctx);
  JS_FreeRuntime(rt);
}
