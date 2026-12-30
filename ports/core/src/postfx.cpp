#include "postfx.h"

#include <algorithm>
#include <cmath>

#include "gl.h"

namespace {

const char* VS = R"(layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
)";

const char* FS = R"(in vec2 vUv;
uniform sampler2D uScene;
uniform mat3 uMatrix;
uniform vec3 uOffset;
uniform vec2 uSharpen;
uniform vec2 uTexel;  // one pixel, in texture units, times the blur radius
out vec4 outColour;
void main() {
  vec3 c = texture(uScene, vUv).rgb;
  if (uTexel.x > 0.0) {
    // a small blur: the pixel and eight round it, weighted to the middle
    vec3 sum = c * 4.0;
    sum += (texture(uScene, vUv + vec2(uTexel.x, 0.0)).rgb + texture(uScene, vUv - vec2(uTexel.x, 0.0)).rgb +
            texture(uScene, vUv + vec2(0.0, uTexel.y)).rgb + texture(uScene, vUv - vec2(0.0, uTexel.y)).rgb) * 2.0;
    sum += texture(uScene, vUv + uTexel).rgb + texture(uScene, vUv - uTexel).rgb +
           texture(uScene, vUv + vec2(uTexel.x, -uTexel.y)).rgb + texture(uScene, vUv + vec2(-uTexel.x, uTexel.y)).rgb;
    c = sum / 16.0;
  }
  if (uSharpen.x > 0.0 && uTexel.x == 0.0) {
    vec3 l = texture(uScene, vUv - vec2(uSharpen.x, 0.0)).rgb;
    vec3 r = texture(uScene, vUv + vec2(uSharpen.x, 0.0)).rgb;
    vec3 t = texture(uScene, vUv + vec2(0.0, uSharpen.y)).rgb;
    vec3 b = texture(uScene, vUv - vec2(0.0, uSharpen.y)).rgb;
    c += clamp((4.0 * c - l - r - t - b) * 0.12, vec3(-0.045), vec3(0.045));
  }
  outColour = vec4(clamp(uMatrix * c + uOffset, 0.0, 1.0), 1.0);
}
)";

// out of focus: a wide soft blur, a way at a time, over a copy a quarter the size; then onto the screen, darker
// towards the edges
const char* SOFT = R"(in vec2 vUv;
uniform sampler2D uScene;
uniform vec2 uStep;     // the way it's blurred, one pixel of what's read; (0, 0): neither, only copied
uniform float uShade;   // 1: onto the screen
out vec4 outColour;
void main() {
  vec3 c;
  if (uStep.x + uStep.y > 0.0) {
    c = texture(uScene, vUv).rgb * 0.1964826;
    c += (texture(uScene, vUv + uStep * 1.4117647).rgb + texture(uScene, vUv - uStep * 1.4117647).rgb) * 0.2969069;
    c += (texture(uScene, vUv + uStep * 3.2941176).rgb + texture(uScene, vUv - uStep * 3.2941176).rgb) * 0.0944704;
    c += (texture(uScene, vUv + uStep * 5.1764706).rgb + texture(uScene, vUv - uStep * 5.1764706).rgb) * 0.0103814;
  } else c = texture(uScene, vUv).rgb;
  vec2 d = vUv - 0.5;
  if (uShade > 0.5) c *= 0.86 - 0.7 * dot(d, d);
  outColour = vec4(c, 1.0);
}
)";

// Where things stand against each other in a room: the shade in its corners, under its tables and round whoever's in it,
// from how much of what's close by each point has over it (its depth, and its neighbours').
const char* NEAR = R"(in vec2 vUv;
uniform highp sampler2D uDepth;
uniform mat4 uInverse;  // from the screen to metres from the camera
uniform vec2 uSize;     // the picture this is drawn to
out vec4 outColour;
vec3 at(vec2 uv) {
  vec2 full = vec2(textureSize(uDepth, 0));
  uv = (floor(uv * full) + 0.5) / full;  // (where that depth was drawn, or flat walls come out ridged)
  vec4 p = uInverse * vec4(vec3(uv, textureLod(uDepth, uv, 0.0).r) * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
void main() {
  vec3 p = at(vUv);
  float off = length(p);
  if (off > 40.0) { outColour = vec4(1.0, 1.0, 0.0, 1.0); return; }
  vec2 one = 1.0 / uSize;
  // (which way it faces, from whichever of its neighbours is on the same thing)
  vec3 a = at(vUv + vec2(one.x, 0.0)) - p, b = p - at(vUv - vec2(one.x, 0.0));
  vec3 c = at(vUv + vec2(0.0, one.y)) - p, d = p - at(vUv - vec2(0.0, one.y));
  vec3 n = normalize(cross(dot(a, a) < dot(b, b) ? a : b, dot(c, c) < dot(d, d) ? c : d));
  if (dot(n, p) > 0.0) n = -n;
  float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
  // two reaches: what a thing stands on, close to; and the room's corners
  float shade = 0.0;
  for (int k = 0; k < 14; k++) {
    float wide = k < 7 ? 0.16 : 0.75, t = (float(k < 7 ? k : k - 7) + 0.6) / 7.0;
    float angle = turn + float(k) * 2.3999632, r = min(wide * t * uSize.y * 0.8 / off, uSize.y * 0.28);
    vec3 v = at(vUv + vec2(cos(angle), sin(angle)) * r * one) - p;
    float d2 = dot(v, v);
    float over = max(0.0, dot(v, n) - 0.016 - 0.006 * off) / (d2 + 0.0025) * (1.0 - smoothstep(wide * 0.6, wide * 1.6, sqrt(d2)));
    shade += over * (k < 7 ? 0.055 : 0.19);
  }
  outColour = vec4(clamp(1.0 - shade * 0.62, 0.0, 1.0), min(off / 40.0, 1.0), 0.0, 1.0);
}
)";
// smoothed over the 4 by 4 its samples are turned round in, only across what's as far off
const char* NEAR_SMOOTH = R"(in vec2 vUv;
uniform sampler2D uScene;
uniform vec2 uStep;
out vec4 outColour;
void main() {
  vec2 here = texture(uScene, vUv).rg, sum = vec2(0.0);
  for (int j = -2; j < 2; j++)
    for (int i = -2; i < 2; i++) {
      vec2 s = texture(uScene, vUv + (vec2(float(i), float(j)) + 0.5) * uStep).rg;
      float w = max(0.02, 1.0 - abs(s.g - here.g) * 160.0);
      sum += vec2(s.r * w, w);
    }
  // (the picture's already as the screen has it: darker by the same, there)
  outColour = vec4(vec3(pow(sum.x / sum.y, 0.62)), 1.0);
}
)";

unsigned compile(unsigned kind, const char* src) {
  unsigned s = glCreateShader(kind);
  const char* parts[2] = {shaderHeader(), src};
  glShaderSource(s, 2, parts, nullptr);
  glCompileShader(s);
  return s;
}

}  // namespace

PostFX::~PostFX() {
  if (fbo_) glDeleteFramebuffers(1, &fbo_);
  if (colour_) glDeleteTextures(1, &colour_);
  if (depth_) glDeleteTextures(1, &depth_);
  if (nearProgram_) glDeleteProgram(nearProgram_);
  if (smoothProgram_) glDeleteProgram(smoothProgram_);
  if (near_[0]) glDeleteTextures(2, near_);
  if (nearFbo_[0]) glDeleteFramebuffers(2, nearFbo_);
  if (vbo_) glDeleteBuffers(1, &vbo_);
  if (vao_) glDeleteVertexArrays(1, &vao_);
  if (program_) glDeleteProgram(program_);
  if (softProgram_) glDeleteProgram(softProgram_);
  if (soft_[0]) glDeleteTextures(2, soft_);
  if (softFbo_[0]) glDeleteFramebuffers(2, softFbo_);
}

void PostFX::makeSoft() {
  if (!softProgram_) {
    softProgram_ = glCreateProgram();
    glAttachShader(softProgram_, compile(GL_VERTEX_SHADER, VS));
    glAttachShader(softProgram_, compile(GL_FRAGMENT_SHADER, SOFT));
    glLinkProgram(softProgram_);
    glGenTextures(2, soft_);
    glGenFramebuffers(2, softFbo_);
  }
  // (by the scene's height, so it's as far out of focus on any screen)
  const int h = 270, w = std::max(1, int(std::lround(double(w_) * h / std::max(1, h_))));
  if (w == softW_ && h == softH_) return;
  softW_ = w;
  softH_ = h;
  for (int k = 0; k < 2; k++) {
    glBindTexture(GL_TEXTURE_2D, soft_[k]);
    glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA8, w, h, 0, GL_RGBA, GL_UNSIGNED_BYTE, nullptr);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
    glBindFramebuffer(GL_FRAMEBUFFER, softFbo_[k]);
    glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, soft_[k], 0);
  }
}

void PostFX::quad() {
  glBindVertexArray(vao_);
  glDrawArrays(GL_TRIANGLES, 0, 6);
  glBindVertexArray(0);
}

void PostFX::endSoft(int width, int height) {
  makeSoft();
  glDisable(GL_DEPTH_TEST);
  glDisable(GL_CULL_FACE);
  glDisable(GL_BLEND);
  glUseProgram(softProgram_);
  glUniform1i(glGetUniformLocation(softProgram_, "uScene"), 0);
  glActiveTexture(GL_TEXTURE0);
  const int step = glGetUniformLocation(softProgram_, "uStep"), shade = glGetUniformLocation(softProgram_, "uShade");
  glUniform1f(shade, 0);
  glViewport(0, 0, softW_, softH_);
  // down to size (by halves: read straight across, far roofs and fences glitter), then across and up and down, twice over
  unsigned from = colour_;
  glBindTexture(GL_TEXTURE_2D, colour_);
  glGenerateMipmap(GL_TEXTURE_2D);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR_MIPMAP_LINEAR);
  for (int pass = 0; pass < 5; pass++) {
    glBindFramebuffer(GL_FRAMEBUFFER, softFbo_[pass % 2]);
    glBindTexture(GL_TEXTURE_2D, from);
    if (pass == 0) glUniform2f(step, 0, 0);
    else glUniform2f(step, pass % 2 ? 1.0f / softW_ : 0.0f, pass % 2 ? 0.0f : 1.0f / softH_);
    quad();
    from = soft_[pass % 2];
    if (pass) continue;
    glBindTexture(GL_TEXTURE_2D, colour_);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
  }
  glBindFramebuffer(GL_FRAMEBUFFER, 0);
  glViewport(0, 0, width, height);
  glBindTexture(GL_TEXTURE_2D, from);
  glUniform2f(step, 0, 0);
  glUniform1f(shade, 1);
  quad();
  glEnable(GL_DEPTH_TEST);
  glEnable(GL_CULL_FACE);
}

void PostFX::make(int width, int height) {
  if (!program_) {
    program_ = glCreateProgram();
    glAttachShader(program_, compile(GL_VERTEX_SHADER, VS));
    glAttachShader(program_, compile(GL_FRAGMENT_SHADER, FS));
    glLinkProgram(program_);
    const float quad[12] = {-1, -1, 1, -1, -1, 1, 1, -1, 1, 1, -1, 1};
    glGenVertexArrays(1, &vao_);
    glBindVertexArray(vao_);
    glGenBuffers(1, &vbo_);
    glBindBuffer(GL_ARRAY_BUFFER, vbo_);
    glBufferData(GL_ARRAY_BUFFER, sizeof(quad), quad, GL_STATIC_DRAW);
    glEnableVertexAttribArray(0);
    glVertexAttribPointer(0, 2, GL_FLOAT, GL_FALSE, 0, nullptr);
    glBindVertexArray(0);
  }
  if (fbo_ && width == w_ && height == h_) return;
  if (fbo_) {
    glDeleteFramebuffers(1, &fbo_);
    glDeleteTextures(1, &colour_);
    glDeleteTextures(1, &depth_);
  }
  w_ = width;
  h_ = height;
  glGenTextures(1, &colour_);
  glBindTexture(GL_TEXTURE_2D, colour_);
  glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA8, width, height, 0, GL_RGBA, GL_UNSIGNED_BYTE, nullptr);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
  // (a picture, not only a buffer: a room's shade is worked out from it, `shadeRoom`)
  glGenTextures(1, &depth_);
  glBindTexture(GL_TEXTURE_2D, depth_);
  glTexImage2D(GL_TEXTURE_2D, 0, GL_DEPTH_COMPONENT24, width, height, 0, GL_DEPTH_COMPONENT, GL_UNSIGNED_INT, nullptr);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_NEAREST);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_NEAREST);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
  glGenFramebuffers(1, &fbo_);
  glBindFramebuffer(GL_FRAMEBUFFER, fbo_);
  glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, colour_, 0);
  glFramebufferTexture2D(GL_FRAMEBUFFER, GL_DEPTH_ATTACHMENT, GL_TEXTURE_2D, depth_, 0);
  glBindFramebuffer(GL_FRAMEBUFFER, 0);
}

void PostFX::shadeRoom(const float inverse[16]) {
  if (!nearProgram_) {
    nearProgram_ = glCreateProgram();
    glAttachShader(nearProgram_, compile(GL_VERTEX_SHADER, VS));
    glAttachShader(nearProgram_, compile(GL_FRAGMENT_SHADER, NEAR));
    glLinkProgram(nearProgram_);
    smoothProgram_ = glCreateProgram();
    glAttachShader(smoothProgram_, compile(GL_VERTEX_SHADER, VS));
    glAttachShader(smoothProgram_, compile(GL_FRAGMENT_SHADER, NEAR_SMOOTH));
    glLinkProgram(smoothProgram_);
    glGenTextures(2, near_);
    glGenFramebuffers(2, nearFbo_);
  }
  const int w = std::max(1, w_ / 2), h = std::max(1, h_ / 2);
  if (w != nearW_ || h != nearH_) {
    nearW_ = w;
    nearH_ = h;
    for (int k = 0; k < 2; k++) {
      glBindTexture(GL_TEXTURE_2D, near_[k]);
      glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA8, w, h, 0, GL_RGBA, GL_UNSIGNED_BYTE, nullptr);
      glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
      glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
      glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
      glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
      glBindFramebuffer(GL_FRAMEBUFFER, nearFbo_[k]);
      glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, near_[k], 0);
    }
  }
  glDisable(GL_DEPTH_TEST);
  glDisable(GL_CULL_FACE);
  glDisable(GL_BLEND);
  glDepthMask(GL_FALSE);
  glActiveTexture(GL_TEXTURE0);
  glViewport(0, 0, w, h);
  glBindFramebuffer(GL_FRAMEBUFFER, nearFbo_[0]);
  glUseProgram(nearProgram_);
  glUniform1i(glGetUniformLocation(nearProgram_, "uDepth"), 0);
  glUniformMatrix4fv(glGetUniformLocation(nearProgram_, "uInverse"), 1, GL_FALSE, inverse);
  glUniform2f(glGetUniformLocation(nearProgram_, "uSize"), float(w), float(h));
  glBindTexture(GL_TEXTURE_2D, depth_);
  quad();
  glUseProgram(smoothProgram_);
  glUniform1i(glGetUniformLocation(smoothProgram_, "uScene"), 0);
  glUniform2f(glGetUniformLocation(smoothProgram_, "uStep"), 1.0f / w, 1.0f / h);
  glBindFramebuffer(GL_FRAMEBUFFER, nearFbo_[1]);
  glBindTexture(GL_TEXTURE_2D, near_[0]);
  quad();
  // over the picture, times it
  glBindFramebuffer(GL_FRAMEBUFFER, fbo_);
  glViewport(0, 0, w_, h_);
  glUseProgram(softProgram_ ? softProgram_ : (makeSoft(), softProgram_));
  glBindFramebuffer(GL_FRAMEBUFFER, fbo_);
  glUniform1i(glGetUniformLocation(softProgram_, "uScene"), 0);
  glUniform2f(glGetUniformLocation(softProgram_, "uStep"), 0, 0);
  glUniform1f(glGetUniformLocation(softProgram_, "uShade"), 0);
  glEnable(GL_BLEND);
  glBlendFunc(GL_ZERO, GL_SRC_COLOR);
  glBindTexture(GL_TEXTURE_2D, near_[1]);
  quad();
  glBlendFunc(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);
  glDisable(GL_BLEND);
  glDepthMask(GL_TRUE);
  glEnable(GL_DEPTH_TEST);
  glEnable(GL_CULL_FACE);
}

void PostFX::begin(int width, int height) {
  make(width, height);
  glBindFramebuffer(GL_FRAMEBUFFER, fbo_);
}

void PostFX::end(const float matrix[9], const float offset[3], float blur, int width, int height) {
  glBindFramebuffer(GL_FRAMEBUFFER, 0);
  glViewport(0, 0, width, height);
  glDisable(GL_DEPTH_TEST);
  glDisable(GL_CULL_FACE);
  glUseProgram(program_);
  // the matrix comes row by row; GL wants columns
  const float columns[9] = {matrix[0], matrix[3], matrix[6], matrix[1], matrix[4], matrix[7], matrix[2], matrix[5], matrix[8]};
  glUniformMatrix3fv(glGetUniformLocation(program_, "uMatrix"), 1, GL_FALSE, columns);
  glUniform2f(glGetUniformLocation(program_, "uSharpen"), width > w_ ? 1.0f / w_ : 0.0f, 1.0f / h_);
  glUniform3f(glGetUniformLocation(program_, "uOffset"), offset[0], offset[1], offset[2]);
  glUniform2f(glGetUniformLocation(program_, "uTexel"), blur / float(w_), blur / float(h_));
  glUniform1i(glGetUniformLocation(program_, "uScene"), 0);
  glActiveTexture(GL_TEXTURE0);
  glBindTexture(GL_TEXTURE_2D, colour_);
  glBindVertexArray(vao_);
  glDrawArrays(GL_TRIANGLES, 0, 6);
  glBindVertexArray(0);
  glEnable(GL_DEPTH_TEST);
  glEnable(GL_CULL_FACE);
}
