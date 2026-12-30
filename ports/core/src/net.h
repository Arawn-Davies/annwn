// Asking a web server for something (https), with what each system already has: WinHTTP on Windows, libcurl on a Mac
// and on Linux, and on the Switch (over the console's own https). A call waits for its answer: never on the thread that draws.
#pragma once
#include <string>

namespace net {

struct Reply {
  int status = 0;        // the server's (200, 404 ...), or 0: there was no answer
  std::string body;
  bool squeezed = false; // the body's as it was sent, gzipped
  std::string error;     // no answer: why
};

/** Whether this build can (a Linux one without libcurl can't). */
bool able();
/** What's at `url`, gzipped if the server likes. */
Reply get(const std::string& url, const std::string& key);
/** Send `body` (JSON) to `url`, and what it answers. */
Reply post(const std::string& url, const std::string& key, const std::string& body);
/** Give up on whatever's being asked now, and answer nothing more, till it's called off (libcurl's: on Windows one that's
 * being asked goes on till it's answered). For a program that's closing. */
void stop(bool on);
/** Close the connection this thread keeps from one question to the next (libcurl's). The main thread's must be before a
 * console's network is let go: left for the end of the program, it was closed on a network that had gone, and crashed. */
void hangUp();

}  // namespace net
