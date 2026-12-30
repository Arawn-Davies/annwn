// Whether something was signed with the key this program knows (RSA, PKCS #1 v1.5 with SHA-256: what server/release.ts
// makes). Only checking is here, which needs no secret; the same few lines on every system, so they're all checked by one
// test against node's (server/release.test.ts).
#pragma once
#include <cstddef>
#include <cstdint>
#include <string>

namespace signedby {

/** SHA-256, a piece at a time. */
class Sha256 {
 public:
  void add(const void* bytes, size_t size);
  /** Its 32 bytes. Nothing's added after. */
  std::string done();

 private:
  void block(const unsigned char* p);
  uint32_t h_[8] = {0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19};
  unsigned char left_[64] = {};
  uint64_t size_ = 0;
};

std::string hex(const std::string& bytes);
/** The bytes that hex says, or "" if it isn't hex. */
std::string unhex(const std::string& text);

/** Whether `sig` (hex) is `text` signed by the key whose modulus (hex) this is, its exponent 65537. */
bool good(const std::string& modulus, const std::string& text, const std::string& sig);

}  // namespace signedby
