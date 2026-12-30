#include "signed.h"

#include <algorithm>
#include <cstring>
#include <vector>

namespace {
constexpr uint32_t K[64] = {
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74,
    0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d,
    0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e,
    0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5,
    0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2};
uint32_t turned(uint32_t x, int by) { return x >> by | x << (32 - by); }

/** A number as long as the key, its lowest 32 bits first. */
using Number = std::vector<uint32_t>;

Number number(const std::string& bytes) {  // (the highest byte's first)
  Number n((bytes.size() + 3) / 4, 0);
  for (size_t k = 0; k < bytes.size(); k++) n[k / 4] |= uint32_t(static_cast<unsigned char>(bytes[bytes.size() - 1 - k])) << (k % 4 * 8);
  return n;
}
bool less(const Number& a, const Number& b) {
  for (size_t k = a.size(); k-- > 0;)
    if (a[k] != b[k]) return a[k] < b[k];
  return false;
}
/** a += b, or a = 2a: what's carried past its end. */
uint32_t add(Number& a, const Number& b) {
  uint64_t c = 0;
  for (size_t k = 0; k < a.size(); k++) c += uint64_t(a[k]) + b[k], a[k] = uint32_t(c), c >>= 32;
  return uint32_t(c);
}
void take(Number& a, const Number& b) {
  int64_t c = 0;
  for (size_t k = 0; k < a.size(); k++) c += int64_t(a[k]) - b[k], a[k] = uint32_t(c), c >>= 32;
}
/** a × b, less as many n as go: a bit at a time, which is slow and simple. (17 of them, for one signature.) */
Number times(const Number& a, const Number& b, const Number& n) {
  Number r(n.size(), 0);
  for (size_t bit = n.size() * 32; bit-- > 0;) {
    const Number was = r;
    if (add(r, was) || !less(r, n)) take(r, n);
    if (b[bit / 32] >> (bit % 32) & 1)
      if (add(r, a) || !less(r, n)) take(r, n);
  }
  return r;
}
}  // namespace

void signedby::Sha256::block(const unsigned char* p) {
  uint32_t w[64], v[8];
  for (int k = 0; k < 16; k++) w[k] = uint32_t(p[k * 4]) << 24 | uint32_t(p[k * 4 + 1]) << 16 | uint32_t(p[k * 4 + 2]) << 8 | p[k * 4 + 3];
  for (int k = 16; k < 64; k++)
    w[k] = w[k - 16] + (turned(w[k - 15], 7) ^ turned(w[k - 15], 18) ^ w[k - 15] >> 3) + w[k - 7] + (turned(w[k - 2], 17) ^ turned(w[k - 2], 19) ^ w[k - 2] >> 10);
  std::memcpy(v, h_, sizeof v);
  for (int k = 0; k < 64; k++) {
    const uint32_t a = v[7] + (turned(v[4], 6) ^ turned(v[4], 11) ^ turned(v[4], 25)) + ((v[4] & v[5]) ^ (~v[4] & v[6])) + K[k] + w[k];
    const uint32_t b = (turned(v[0], 2) ^ turned(v[0], 13) ^ turned(v[0], 22)) + ((v[0] & v[1]) ^ (v[0] & v[2]) ^ (v[1] & v[2]));
    std::memmove(v + 1, v, 7 * sizeof v[0]);
    v[4] += a;
    v[0] = a + b;
  }
  for (int k = 0; k < 8; k++) h_[k] += v[k];
}

void signedby::Sha256::add(const void* bytes, size_t size) {
  const auto* p = static_cast<const unsigned char*>(bytes);
  while (size) {
    const size_t at = size_t(size_ % 64), n = std::min(size, 64 - at);
    size_ += n;
    if (n == 64) block(p);
    else {
      std::memcpy(left_ + at, p, n);
      if (at + n == 64) block(left_);
    }
    p += n, size -= n;
  }
}

std::string signedby::Sha256::done() {
  const uint64_t bits = size_ * 8;
  const unsigned char one = 0x80, none = 0;
  add(&one, 1);
  while (size_ % 64 != 56) add(&none, 1);
  unsigned char end[8];
  for (int k = 0; k < 8; k++) end[k] = static_cast<unsigned char>(bits >> (56 - k * 8));
  add(end, 8);
  std::string out;
  for (const uint32_t h : h_)
    for (int k = 24; k >= 0; k -= 8) out += char(h >> k & 255);
  return out;
}

std::string signedby::hex(const std::string& bytes) {
  std::string out;
  for (const unsigned char c : bytes) out += "0123456789abcdef"[c >> 4], out += "0123456789abcdef"[c & 15];
  return out;
}

std::string signedby::unhex(const std::string& text) {
  const auto digit = [](char c) { return c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : -1; };
  std::string out;
  if (text.size() % 2) return out;
  for (size_t k = 0; k < text.size(); k += 2) {
    const int a = digit(text[k]), b = digit(text[k + 1]);
    if (a < 0 || b < 0) return "";
    out += char(a << 4 | b);
  }
  return out;
}

bool signedby::good(const std::string& modulus, const std::string& text, const std::string& sig) {
  const std::string m = unhex(modulus), s = unhex(sig);
  if (m.size() < 256 || m.size() % 4 || s.size() != m.size()) return false;
  const Number n = number(m), a = number(s);
  if (!less(a, n)) return false;
  Number r = a;  // a^65537
  for (int k = 0; k < 16; k++) r = times(r, r, n);
  r = times(r, a, n);
  // what it must come to, all of it: 0 1 ff…ff 0, that it's a SHA-256, and the hash
  Sha256 h;
  h.add(text.data(), text.size());
  static const unsigned char KIND[] = {0x30, 0x31, 0x30, 0x0d, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x01, 0x05, 0x00, 0x04, 0x20};
  std::string want(1, '\0');
  want += '\1';
  want.append(m.size() - 3 - sizeof KIND - 32, '\xff');
  want += '\0';
  want.append(reinterpret_cast<const char*>(KIND), sizeof KIND);
  want += h.done();
  return r == number(want);
}
