// The game's sounds through SDL: the takes the build rendered from the web game's own (src/audio/render.ts, by
// ports/core/js/sounds.ts), mixed on SDL's audio thread (core/src/mixer.h).
#pragma once

#include <SDL.h>

#include <memory>
#include <string>

#include "mixer.h"
#ifdef __SWITCH__
#include <atomic>
#include <mutex>

#include "threads.h"
#endif

class Audio {
 public:
  /** `dir` holds sounds.json and sounds.pcm. Without them, or an audio device, it's silent. */
  explicit Audio(const std::string& dir);
  ~Audio();
  Audio(const Audio&) = delete;
  Audio& operator=(const Audio&) = delete;
  /** What should be sounding from now (the rules' soundFrame, `count` voices). */
  void want(const float* voices, size_t count);
 private:
  static void callback(void* self, Uint8* stream, int len);
  SDL_AudioDeviceID device_ = 0;  // (not on a Switch: audio.cpp)
#ifdef __SWITCH__
  void play();
  std::mutex lock_;  // the mixer's
  std::atomic<bool> over_{false};
  Worker out_;
#endif
  std::unique_ptr<Mixer> mixer_;  // (the audio thread's, once it's going: SDL_LockAudioDevice)
};
