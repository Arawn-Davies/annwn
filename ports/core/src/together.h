// Playing with others (src/shared/together.ts): what the rules have to say to the server, taken there and its answer
// brought back, one at a time on a thread of its own, so a slow line never holds a frame up.
#pragma once
#include <memory>
#include <string>

#include "net.h"

class Mail {
 public:
  /** To the server at `url` (ending in '/'), which knows you by `key`. */
  Mail(const std::string& url, const std::string& key);
  /** (Doesn't wait for an answer still to come.) */
  ~Mail();
  Mail(const Mail&) = delete;
  Mail& operator=(const Mail&) = delete;
  void send(std::string body);
  /** The answer to the last sent, once. */
  bool answered(net::Reply& out);

 private:
  struct Shared;
  std::shared_ptr<Shared> shared_;
};
