#include "together.h"

#include <condition_variable>
#include <mutex>
#include <thread>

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
  std::thread([s = shared_] {
    std::unique_lock<std::mutex> g(s->lock);
    for (;;) {
      s->changed.wait(g, [&] { return s->asked || s->over; });
      if (s->over) return;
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
