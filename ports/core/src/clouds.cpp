#include "clouds.h"

#include "gl.h"
#include "render.h"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <glm/gtc/type_ptr.hpp>
#include <stdexcept>

namespace {
/** How far the clouds go before they repeat, metres (their gathering; the shapes, 10 times in that). */
constexpr double TILE = 48000;
/** The wind they drift on, metres a second. */
constexpr double WIND_X = 11, WIND_Z = 4.2;
constexpr int SHAPE = 64, WISPS = 32;

const char* VS = R"(
void main() {
  gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 1.0, 1.0);
}
)";

// The light that reaches you along each line of sight through the layer, a step at a time.
const char* MARCH = R"(
precision highp sampler3D;
layout(location = 0) out vec4 outColour; // light, and how much of what's behind shows through
layout(location = 1) out vec2 outFar;    // where it begins and ends, km
uniform mat4 uInverse;
uniform vec2 uSize, uPick;   // the whole picture's size; which pixel of each four this frame's
uniform vec3 uAt;            // the eye: across and along the clouds' tile, and metres above the sea
uniform vec4 uLayer;         // base, top, cover, overcast
uniform vec3 uSun, uSunlight, uSkylight, uHorizon;
uniform float uTurn;
uniform sampler2D uMap;
uniform sampler3D uShape, uWisps;
const float TILE = 48000.0, ROUND = 1.0 / (2.0 * 6371000.0), THICK = 0.042;

float gathered(vec2 p) {
  float g = textureLod(uMap, p / TILE, 1.0).r * 0.6 + textureLod(uMap, p.yx / (TILE / 3.0), 1.0).r * 0.4; // (no mip chosen for it: in a loop it is by pairs of rows)
  return clamp(uLayer.z + (g - 0.5) * 2.2 * (1.0 - 0.5 * uLayer.w), 0.0, 1.0);
}
/** How thick it is at `p`, `h` of the way up the layer, where they've gathered `c`. */
float density(vec3 p, float h, float c, bool fine) {
  float tall = mix(0.3, 1.0, smoothstep(0.2, 0.75, c)), y = h / tall;
  if (y <= 0.0 || y >= 1.0) return 0.0;
  float swell = smoothstep(0.0, 0.09, y) * (1.0 - 0.75 * smoothstep(0.3, 1.0, y));
  float s = textureLod(uShape, p / (TILE / 10.0), 0.0).r;
  float d = clamp((s - (1.0 - c * swell)) * 3.0, 0.0, 1.0);
  d *= mix(1.0, clamp(s * 2.4 - 0.6, 0.12, 1.0), uLayer.w); // (a lid of it isn't the same all through)
  if (d <= 0.0 || !fine) return d;
  // the edges bitten into: round heads on top, wisps hanging under
  float w = textureLod(uWisps, p / (TILE / 80.0), 0.0).r;
  return clamp((d - (1.0 - 0.75 * d) * mix(w, 1.0 - w, smoothstep(0.05, 0.3, y)) * 0.8) * 2.2, 0.0, 1.0);
}
float around(float c, float g) { return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5); }

void main() {
  vec2 at = (floor(gl_FragCoord.xy) * 2.0 + uPick + 0.5) / uSize;
  vec3 d = normalize((uInverse * vec4(at * 2.0 - 1.0, 0.0, 1.0)).xyz);
  outColour = vec4(0.0, 0.0, 0.0, 1.0);
  // where the line of sight's in the layer, the Earth's curve and all: up by d.y, and by the square of how far
  float k = max((1.0 - d.y * d.y) * ROUND, 1e-12), below = uAt.y - uLayer.x, above = uAt.y - uLayer.y;
  float t0 = 0.0, t1 = 0.0;
  float dipBase = d.y * d.y - 4.0 * k * below, dipTop = d.y * d.y - 4.0 * k * above;
  if (below < 0.0) {
    if (d.y < -0.012) { outFar = vec2(60.0); return; } // (the ground's in the way)
    t0 = -2.0 * below / (d.y + sqrt(dipBase));
    t1 = -2.0 * above / (d.y + sqrt(dipTop));
  } else {
    if (above > 0.0) {
      if (d.y >= 0.0 || dipTop <= 0.0) { outFar = vec2(60.0); return; }
      t0 = 2.0 * above / (-d.y + sqrt(dipTop));
    }
    t1 = d.y < 0.0 && dipBase > 0.0 ? 2.0 * below / (-d.y + sqrt(dipBase)) : (-d.y + sqrt(max(dipTop, 0.0))) / (2.0 * k);
  }
  outFar = vec2(t0, min(t1, t0 + 4000.0)) * 0.001;
  if (t0 > 60000.0) return;
  t1 = min(t1, 70000.0);

  float toward = dot(d, uSun), through = 1.0, first = -1.0, last = t0;
  float glow[3];
  for (int i = 0; i < 3; i++) {
    float g = pow(0.6, float(i));
    glow[i] = mix(around(toward, 0.72 * g), around(toward, -0.25 * g), 0.45);
  }
  vec3 light = vec3(0.0);
  float jitter = fract(fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) + uTurn);
  float stride = 45.0 + t0 * 0.011, t = t0 + stride * jitter;
  for (int i = 0; i < 72 && t < t1; i++) {
    stride = 45.0 + t * 0.011;
    vec3 p = vec3(uAt.x + d.x * t, uAt.y + d.y * t + k * t * t, uAt.z + d.z * t);
    float deep = uLayer.y - uLayer.x, h = (p.y - uLayer.x) / deep, c = gathered(p.xz);
    float here = c > 0.05 ? density(p, h, c, t < 16000.0) : 0.0;
    if (here > 0.004) {
      if (first < 0.0) first = t;
      // how much cloud there is between here and the sun
      float shade = 0.0, reach = 40.0;
      vec3 q = p;
      for (int j = 0; j < 5; j++) {
        q += uSun * reach;
        shade += density(q, (q.y - uLayer.x) / deep, c, j < 2) * reach;
        reach *= 1.9;
      }
      shade *= THICK;
      // straight from the sun, and handed on from drop to drop: each time further round corners and less from one side
      float lit = exp(-shade) * glow[0] + 0.6 * exp(-0.3 * shade) * glow[1] + 0.36 * exp(-0.09 * shade) * glow[2];
      // the sky's own light, less of it under more cloud
      float over = density(p + vec3(0.0, 240.0, 0.0), h + 240.0 / deep, c, false);
      vec3 from = uSunlight * lit + uSkylight * (0.45 + 0.65 * h) * (1.2 - 0.65 * over);
      from = 1.04 * (1.0 - exp(-1.3 * from));
      float left = exp(-here * THICK * stride);
      light += through * (1.0 - left) * from;
      through *= left;
      last = t + stride;
      if (through < 0.02) { through = 0.0; break; }
      t += stride;
    } else t += stride * 1.5;
  }
  if (first >= 0.0) outFar = vec2(first, last) * 0.001;
  // the air between: far ones pale into the horizon
  float middle = first < 0.0 ? t0 : 0.5 * (first + last), haze = 1.0 - exp(-middle / 24000.0);
  float fade = smoothstep(62000.0, 38000.0, middle);
  through = mix(1.0, through, fade);
  outColour = vec4(mix(light * fade, uHorizon * (1.0 - through), haze), through);
}
)";

// This frame's few pixels among those there were already, moved to where they are now.
const char* BLEND = R"(
layout(location = 0) out vec4 outColour;
layout(location = 1) out vec2 outFar;
uniform sampler2D uFew, uFewFar, uLast;
uniform mat4 uInverse, uBefore;
uniform vec3 uMoved;  // how far the eye's gone through the clouds since
uniform vec2 uSize, uPick;
uniform float uFresh; // 1: nothing to build on
void main() {
  ivec2 here = ivec2(gl_FragCoord.xy), few = here / 2, most = textureSize(uFew, 0) - 1;
  vec2 between = (vec2(here) - uPick) * 0.5 + 0.5;
  vec4 soft = texture(uFew, between / vec2(textureSize(uFew, 0)));
  outFar = texture(uFewFar, between / vec2(textureSize(uFew, 0))).rg;
  vec4 lo = vec4(1e3), hi = vec4(-1e3);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec4 c = texelFetch(uFew, clamp(few + ivec2(x, y), ivec2(0), most), 0);
    lo = min(lo, c);
    hi = max(hi, c);
  }
  vec3 d = normalize((uInverse * vec4((vec2(here) + 0.5) / uSize * 2.0 - 1.0, 0.0, 1.0)).xyz);
  vec4 was = uBefore * vec4(d * (outFar.x + outFar.y) * 500.0 + uMoved, 1.0);
  vec2 at = was.xy / max(was.w, 1e-3) * 0.5 + 0.5;
  bool gone = uFresh > 0.5 || was.w <= 0.0 || any(lessThan(at, vec2(0.0))) || any(greaterThan(at, vec2(1.0)));
  if (gone) { outColour = soft; return; }
  vec4 old = clamp(texture(uLast, at), lo, hi);
  bool mine = here - few * 2 == ivec2(uPick);
  outColour = mine ? mix(old, texelFetch(uFew, few, 0), 0.16) : old;
}
)";

// Laid over the scene from up among them: as much of each as there is before what's there.
const char* OVER = R"(
out vec4 outColour;
uniform sampler2D uCloud, uFar, uDepth;
uniform mat4 uInverse;
uniform vec2 uScreen;
uniform float uFlash;
void main() {
  vec2 at = gl_FragCoord.xy / uScreen;
  vec4 c = texture(uCloud, at);
  vec2 far = texture(uFar, at).rg * 1000.0;
  float z = texture(uDepth, at).r;
  float part = 1.0;
  if (z < 1.0) {
    vec4 p = uInverse * vec4(vec3(at, z) * 2.0 - 1.0, 1.0);
    part = clamp((length(p.xyz / p.w) - far.x) / max(far.y - far.x, 30.0), 0.0, 1.0);
  }
  float all = 1.0 - c.a, some = 1.0 - pow(max(c.a, 0.004), part);
  if (all < 0.002 || some < 0.002) discard;
  some = min(some, all);
  outColour = vec4(pow(max(c.rgb / all * uFlash, vec3(0.0)), vec3(1.0 / 2.2)) * some, some);
}
)";

unsigned compiled(unsigned kind, const char* source) {
  const unsigned s = glCreateShader(kind);
  const char* parts[2] = {shaderHeader(false), source};
  glShaderSource(s, 2, parts, nullptr);
  glCompileShader(s);
  int ok = 0;
  glGetShaderiv(s, GL_COMPILE_STATUS, &ok);
  if (ok) return s;
  char log[1024];
  glGetShaderInfoLog(s, sizeof log, nullptr, log);
  glDeleteShader(s);
  throw std::runtime_error(std::string("clouds: ") + log);
}
unsigned program(const char* fragment) {
  const unsigned vs = compiled(GL_VERTEX_SHADER, VS), fs = compiled(GL_FRAGMENT_SHADER, fragment), p = glCreateProgram();
  glAttachShader(p, vs);
  glAttachShader(p, fs);
  glDeleteShader(vs);
  glDeleteShader(fs);
  glLinkProgram(p);
  int ok = 0;
  glGetProgramiv(p, GL_LINK_STATUS, &ok);
  if (!ok) throw std::runtime_error("clouds: the program didn't link");
  return p;
}
unsigned box(int n, int cells, bool billows) {
  unsigned t = 0;
  glGenTextures(1, &t);
  glBindTexture(GL_TEXTURE_3D, t);
  glTexImage3D(GL_TEXTURE_3D, 0, GL_R8, n, n, n, 0, GL_RED, GL_UNSIGNED_BYTE, cloudNoise(n, cells, billows).data());
  glTexParameteri(GL_TEXTURE_3D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
  glTexParameteri(GL_TEXTURE_3D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
  for (unsigned side : {GL_TEXTURE_WRAP_S, GL_TEXTURE_WRAP_T, GL_TEXTURE_WRAP_R}) glTexParameteri(GL_TEXTURE_3D, side, GL_REPEAT);
  return t;
}
void picture(unsigned t, unsigned inside, unsigned format, int w, int h) {
  glBindTexture(GL_TEXTURE_2D, t);
  glTexImage2D(GL_TEXTURE_2D, 0, int(inside), w, h, 0, format, GL_HALF_FLOAT, nullptr);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
}
void bind(int unit, unsigned kind, unsigned texture) {
  glActiveTexture(GL_TEXTURE0 + unsigned(unit));
  glBindTexture(kind, texture);
}
/**
 * ARDUDWY_CLOUD_MS: how long the card takes over a pass, said once a second or so. It's made to finish what it has
 * before and after, as OpenGL ES (the Mac's) has no timer of its own; that slows those frames, so never otherwise.
 */
struct Timed {
  using Clock = std::chrono::steady_clock;
  const char* pass;
  bool on;
  Clock::time_point from;
  Timed(const char* name, unsigned long frame) : pass(name) {
    static const bool asked = std::getenv("ARDUDWY_CLOUD_MS") != nullptr;
    on = asked && frame % 31 == 30;
    if (!on) return;
    glFinish();
    from = Clock::now();
  }
  ~Timed() {
    if (!on) return;
    glFinish();
    std::printf("clouds: %s %.2f ms\n", pass, std::chrono::duration<double, std::milli>(Clock::now() - from).count());
  }
};
double within(double v) { return v - std::floor(v / TILE) * TILE; }
}  // namespace

Clouds::~Clouds() {
  for (unsigned p : {marchProgram_, blendProgram_, overProgram_}) if (p) glDeleteProgram(p);
  for (unsigned t : {shape_, wisps_, few_, fewFar_, colour_[0], colour_[1], far_[0], far_[1]}) if (t) glDeleteTextures(1, &t);
  for (unsigned f : {fewFbo_, fbo_[0], fbo_[1]}) if (f) glDeleteFramebuffers(1, &f);
  if (vao_) glDeleteVertexArrays(1, &vao_);
}

bool Clouds::make(std::string& why) {
  if (marchProgram_ && overProgram_ && w_) return true;
  try {
    marchProgram_ = program(MARCH);
    blendProgram_ = program(BLEND);
    overProgram_ = program(OVER);
  } catch (const std::exception& e) {
    why = e.what();
    return false;
  }
  glGenVertexArrays(1, &vao_);
  glActiveTexture(GL_TEXTURE0);
  shape_ = box(SHAPE, 4, true);
  wisps_ = box(WISPS, 4, false);
  glBindTexture(GL_TEXTURE_3D, 0);
  glGenTextures(1, &few_);
  glGenTextures(1, &fewFar_);
  glGenTextures(2, colour_);
  glGenTextures(2, far_);
  glGenFramebuffers(1, &fewFbo_);
  glGenFramebuffers(2, fbo_);
  size(64, 64);
  int was = 0;
  glGetIntegerv(GL_FRAMEBUFFER_BINDING, &was);
  bool ok = true;
  for (unsigned f : {fewFbo_, fbo_[0], fbo_[1]}) {
    glBindFramebuffer(GL_FRAMEBUFFER, f);
    ok = ok && glCheckFramebufferStatus(GL_FRAMEBUFFER) == GL_FRAMEBUFFER_COMPLETE;
  }
  glBindFramebuffer(GL_FRAMEBUFFER, unsigned(was));
  if (!ok) why = "clouds: this card can't draw into the pictures they need";
  return ok;
}

void Clouds::size(int width, int height) {
  const int fw = std::max(1, (width + 3) / 4), fh = std::max(1, (height + 3) / 4);
  if (fw == fw_ && fh == fh_) return;
  fw_ = fw, fh_ = fh, w_ = fw * 2, h_ = fh * 2, since_ = 0;
  int was = 0;
  glGetIntegerv(GL_FRAMEBUFFER_BINDING, &was);
  glActiveTexture(GL_TEXTURE0);
  auto into = [&](unsigned fbo, unsigned colour, unsigned far, int w, int h) {
    picture(colour, GL_RGBA16F, GL_RGBA, w, h);
    picture(far, GL_RG16F, GL_RG, w, h);
    glBindFramebuffer(GL_FRAMEBUFFER, fbo);
    glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, colour, 0);
    glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT1, GL_TEXTURE_2D, far, 0);
    const unsigned both[2] = {GL_COLOR_ATTACHMENT0, GL_COLOR_ATTACHMENT1};
    glDrawBuffers(2, both);
  };
  into(fewFbo_, few_, fewFar_, fw_, fh_);
  for (int k = 0; k < 2; k++) into(fbo_[k], colour_[k], far_[k], w_, h_);
  glBindFramebuffer(GL_FRAMEBUFFER, unsigned(was));
}

void Clouds::march(const Frame& f, unsigned map, int width, int height) {
  size(width, height);
  const CloudLayer layer = cloudLayer(f.cover);
  const float up = f.eye.y - f.seaLevel;
  inFront_ = cloudsInFront(up, layer);
  const glm::dvec3 at(double(f.eye.x) + double(f.time) * WIND_X, double(up), double(f.eye.z) + double(f.time) * WIND_Z);
  const glm::dvec3 moved = at - lastAt_;
  if (glm::length(moved) > 400) since_ = 0;  // (somewhere else altogether)
  // which of each four pixels: corner to corner, so any two frames together are spread evenly
  static const float PICK[4][2] = {{0, 0}, {1, 1}, {1, 0}, {0, 1}};
  const float* pick = PICK[frame_ % 4];
  const glm::mat4 inverse = glm::inverse(f.viewProjRel);

  glDisable(GL_DEPTH_TEST);
  glDisable(GL_CULL_FACE);
  glDisable(GL_BLEND);
  glDepthMask(GL_FALSE);
  glBindVertexArray(vao_);

  const Timed timed("march", frame_);
  glUseProgram(marchProgram_);
  auto u = [&](const char* name) { return glGetUniformLocation(marchProgram_, name); };
  const float day = 1 - f.night, overcast = glm::smoothstep(0.0f, 0.75f, f.cover);
  const float storm = glm::smoothstep(0.7f, 0.93f, f.cover);
  const float low = day * (1 - glm::smoothstep(0.03f, 0.4f, f.solar.y));
  // the sun while it's up, else a high moon
  glm::vec3 sun = f.solar.y > -0.06f ? glm::normalize(glm::vec3(f.solar.x, std::max(f.solar.y, 0.06f), f.solar.z)) : glm::normalize(glm::vec3(0.3f, 0.8f, 0.25f));
  const glm::vec3 sunlight = glm::mix(glm::vec3(0.010f, 0.014f, 0.024f), glm::mix(glm::vec3(0.70f, 0.67f, 0.62f), glm::vec3(0.86f, 0.40f, 0.17f), low) * (1 - 0.55f * overcast) * (1 - 0.7f * storm), day);
  const glm::vec3 skylight = glm::mix(glm::vec3(0.005f, 0.008f, 0.016f), glm::mix(glm::mix(glm::vec3(0.25f, 0.33f, 0.45f), glm::vec3(0.24f, 0.21f, 0.27f), low), glm::vec3(0.25f, 0.28f, 0.32f) * (1 - 0.6f * storm), overcast), day);
  glUniformMatrix4fv(u("uInverse"), 1, GL_FALSE, glm::value_ptr(inverse));
  glUniform2f(u("uSize"), float(w_), float(h_));
  glUniform2f(u("uPick"), pick[0], pick[1]);
  glUniform3f(u("uAt"), float(within(at.x)), float(at.y), float(within(at.z)));
  glUniform4f(u("uLayer"), layer.base, layer.top, layer.cover, overcast);
  glUniform3fv(u("uSun"), 1, glm::value_ptr(sun));
  glUniform3fv(u("uSunlight"), 1, glm::value_ptr(sunlight));
  glUniform3fv(u("uSkylight"), 1, glm::value_ptr(skylight));
  glUniform3fv(u("uHorizon"), 1, glm::value_ptr(f.sky));
  glUniform1f(u("uTurn"), float(std::fmod(double(frame_ / 4) * 0.6180339887, 1.0)));
  bind(0, GL_TEXTURE_2D, map);
  bind(1, GL_TEXTURE_3D, shape_);
  bind(2, GL_TEXTURE_3D, wisps_);
  glUniform1i(u("uMap"), 0);
  glUniform1i(u("uShape"), 1);
  glUniform1i(u("uWisps"), 2);
  glBindFramebuffer(GL_FRAMEBUFFER, fewFbo_);
  glViewport(0, 0, fw_, fh_);
  glDrawArrays(GL_TRIANGLES, 0, 3);

  glUseProgram(blendProgram_);
  auto v = [&](const char* name) { return glGetUniformLocation(blendProgram_, name); };
  glUniformMatrix4fv(v("uInverse"), 1, GL_FALSE, glm::value_ptr(inverse));
  glUniformMatrix4fv(v("uBefore"), 1, GL_FALSE, glm::value_ptr(lastView_));
  glUniform3f(v("uMoved"), float(moved.x), float(moved.y), float(moved.z));
  glUniform2f(v("uSize"), float(w_), float(h_));
  glUniform2f(v("uPick"), pick[0], pick[1]);
  glUniform1f(v("uFresh"), since_ ? 0 : 1);
  bind(0, GL_TEXTURE_2D, few_);
  bind(1, GL_TEXTURE_2D, fewFar_);
  bind(2, GL_TEXTURE_2D, colour_[now_]);
  glUniform1i(v("uFew"), 0);
  glUniform1i(v("uFewFar"), 1);
  glUniform1i(v("uLast"), 2);
  now_ = 1 - now_;
  glBindFramebuffer(GL_FRAMEBUFFER, fbo_[now_]);
  glViewport(0, 0, w_, h_);
  glDrawArrays(GL_TRIANGLES, 0, 3);

  bind(2, GL_TEXTURE_2D, 0);
  bind(1, GL_TEXTURE_2D, 0);
  bind(2, GL_TEXTURE_3D, 0);
  bind(1, GL_TEXTURE_3D, 0);
  glActiveTexture(GL_TEXTURE0);
  glBindFramebuffer(GL_FRAMEBUFFER, 0);
  glBindVertexArray(0);
  glDepthMask(GL_TRUE);
  glEnable(GL_DEPTH_TEST);
  glEnable(GL_CULL_FACE);
  lastView_ = f.viewProjRel;
  lastAt_ = at;
  frame_++;
  since_++;
}

void Clouds::over(const Frame& f, unsigned depth) {
  const Timed timed("over", frame_ - 1);  // (march has counted this frame already)
  int view[4];
  glGetIntegerv(GL_VIEWPORT, view);
  // (what's read can't also be what's drawn on)
  glFramebufferTexture2D(GL_FRAMEBUFFER, GL_DEPTH_ATTACHMENT, GL_TEXTURE_2D, 0, 0);
  glDisable(GL_DEPTH_TEST);
  glDisable(GL_CULL_FACE);
  glEnable(GL_BLEND);
  glBlendFunc(GL_ONE, GL_ONE_MINUS_SRC_ALPHA);
  glUseProgram(overProgram_);
  auto u = [&](const char* name) { return glGetUniformLocation(overProgram_, name); };
  const glm::mat4 inverse = glm::inverse(f.viewProjRel);
  glUniformMatrix4fv(u("uInverse"), 1, GL_FALSE, glm::value_ptr(inverse));
  glUniform2f(u("uScreen"), float(view[2]), float(view[3]));
  glUniform1f(u("uFlash"), f.flash);
  bind(2, GL_TEXTURE_2D, depth);
  bind(1, GL_TEXTURE_2D, far_[now_]);
  bind(0, GL_TEXTURE_2D, colour_[now_]);
  glUniform1i(u("uCloud"), 0);
  glUniform1i(u("uFar"), 1);
  glUniform1i(u("uDepth"), 2);
  glBindVertexArray(vao_);
  glDrawArrays(GL_TRIANGLES, 0, 3);
  glBindVertexArray(0);
  bind(2, GL_TEXTURE_2D, 0);
  bind(1, GL_TEXTURE_2D, 0);
  glActiveTexture(GL_TEXTURE0);
  glBlendFunc(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);
  glDisable(GL_BLEND);
  glEnable(GL_DEPTH_TEST);
  glEnable(GL_CULL_FACE);
  glFramebufferTexture2D(GL_FRAMEBUFFER, GL_DEPTH_ATTACHMENT, GL_TEXTURE_2D, depth, 0);
}
