// The game in one file: what it reads (its rules, sounds, font, logo) inside the program itself, after its end, and for
// a friend's copy the server it plays from and their key (server/onefile.ts puts them there). Read as "own:/logic.js".
#pragma once
#include <string>

namespace onefile {

/** Where this program is, or "" if the system won't say (or ARDUDWY_ONE: a check, of another's insides). */
std::string program();
/** Look inside the program at `path`: whether it has its files with it. */
bool open(const std::string& path);
bool has(const std::string& name);
std::string read(const std::string& name);
/** The server this copy plays from, and its key there ("" if it hasn't one). */
const std::string& server();
const std::string& key();

}  // namespace onefile
