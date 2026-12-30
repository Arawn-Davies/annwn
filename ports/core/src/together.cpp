#include "together.h"

#include <chrono>
#include <condition_variable>
#include <mutex>

#include "json.hpp"
#include "threads.h"

constexpr auto QUIET = std::chrono::milliseconds(2500);  // without a word from the rules: it says so itself
constexpr int WHILE = 120;                               // that many times: a game that's stuck isn't there for ever

std::string stillHere(const std::string& sent) {
  auto j = nlohmann::json::parse(sent, nullptr, false);
  if (!j.is_object() || j.value("bye", false)) return "";
  for (const char* once : {"say", "day", "look", "want"}) j.erase(once);
  if (const auto w = j.find("world"); w != j.end() && w->is_object()) w->erase("tell"), w->erase("old");
  return j.dump();
}

struct Mail::Shared {
  std::mutex lock;
  std::condition_variable changed;
  std::string url, key, body;
  net::Reply reply;
  bool asked = false, ready = false, over = false;
};

Mail::Mail(const std::string& url, const std::string& key) : shared_(std::make_shared<Shared>()) {
  shared_->url = url + "together";
  shared_->key = key;
  // (left to itself as the game closes: it may be in the middle of asking)
  Worker(Work::Talk, [s = shared_] {
    std::unique_lock<std::mutex> g(s->lock);
    std::string last;
    for (int quiet = 0;;) {
      if (!s->changed.wait_for(g, QUIET, [&] { return s->asked || s->over; })) {
        // (its answer's let go: what's news is told again to whoever hasn't heard it)
        if (const std::string still = quiet++ < WHILE ? stillHere(last) : ""; !still.empty()) {
          g.unlock();
          net::post(s->url, s->key, still);
          g.lock();
        }
        continue;
      }
      if (s->over) return;
      quiet = 0;
      last = s->body;
      const std::string body = std::move(s->body);
      s->asked = false;
      g.unlock();
      net::Reply r = net::post(s->url, s->key, body);
      g.lock();
      s->reply = std::move(r);
      s->ready = true;
    }
  }).detach();
}

Mail::~Mail() {
  std::lock_guard<std::mutex> g(shared_->lock);
  shared_->over = true;
  shared_->changed.notify_all();
}

void Mail::send(std::string body) {
  std::lock_guard<std::mutex> g(shared_->lock);
  shared_->body = std::move(body);
  shared_->asked = true;
  shared_->changed.notify_all();
}

bool Mail::answered(net::Reply& out) {
  std::lock_guard<std::mutex> g(shared_->lock);
  if (!shared_->ready) return false;
  out = std::move(shared_->reply);
  shared_->ready = false;
  return true;
}
