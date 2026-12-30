#include "audio.h"
#include "mapfiles.h"
#ifdef __SWITCH__
#include "threads.h"

#include <switch.h>
#endif

#include <algorithm>
#include <cstdio>
#include <fstream>
#include <sstream>
#include <utility>
#include <vector>

#include "json.hpp"

namespace {

std::string readAll(const std::string& path) { return mapfiles::read(path); }

#ifdef __SWITCH__
// The console's sound service says when it's ready for more, and SDL's thread waits for that for ever. It can stop saying so
// (it had, 4 seconds in, when a debugger had stopped the game for a moment): then there's no more sound, and closing it waits
// for ever too. Stopped and started, it says so again.
void startAgain() {
  const Result off = audrenStopAudioRenderer(), on = audrenStartAudioRenderer();
  std::printf("sound: it had stopped, started again (%x, %x)\n", off, on);
}
#endif

}  // namespace

Audio::Audio(const std::string& dir) {
  const nlohmann::json j = nlohmann::json::parse(readAll(dir + "sounds.json"), nullptr, false);
  const std::string pcm = readAll(dir + "sounds.pcm");
  if (!j.is_object() || !j.contains("lengths") || pcm.empty()) {
    std::printf("sound: no sounds in %s\n", dir.c_str());
    return;
  }
  std::vector<std::vector<int16_t>> takes;
  size_t at = 0;
  for (const auto& length : j["lengths"]) {
    const size_t n = std::min(length.get<size_t>(), (pcm.size() - at) / 2);  // (a file cut short: what there is of it)
    std::vector<int16_t> s(n);
    std::copy_n(pcm.data() + at, n * 2, reinterpret_cast<char*>(s.data()));
    at += n * 2;
    takes.push_back(std::move(s));
  }
  SDL_AudioSpec want{}, have{};
  want.freq = 48000;
  want.format = AUDIO_F32SYS;
  want.channels = 2;
  want.samples = 512;  // a hundredth of a second
  want.callback = &Audio::callback;
  want.userdata = this;
  device_ = SDL_OpenAudioDevice(nullptr, 0, &want, &have, SDL_AUDIO_ALLOW_FREQUENCY_CHANGE);
  if (!device_) {
    std::printf("sound: no audio device (%s)\n", SDL_GetError());
    return;
  }
  std::printf("sound: %zu takes, out at %d Hz\n", takes.size(), have.freq);
  mixer_ = std::make_unique<Mixer>(std::move(takes), j.value("rate", 32000), have.freq);
  SDL_PauseAudioDevice(device_, 0);
}

Audio::~Audio() { close(); }

bool Audio::close() {
  if (!device_) return true;
  const SDL_AudioDeviceID device = std::exchange(device_, 0);
#ifdef __SWITCH__
  auto over = std::make_shared<std::atomic<bool>>(false);
  Worker(Work::Fetch, [over, device] { SDL_CloseAudioDevice(device), *over = true; }).detach();
  for (int k = 1; k <= 400 && !*over; k++) {
    SDL_Delay(10);
    if (k % 100 == 0) startAgain();
  }
  if (!*over) mixer_.release();  // (still its thread's)
  return *over;
#else
  SDL_CloseAudioDevice(device);
  return true;
#endif
}

void Audio::want(const float* voices, size_t count) {
  if (!device_) return;
#ifdef __SWITCH__
  if (const uint32_t asked = asked_; asked != seen_ || !seenAt_) seen_ = asked, seenAt_ = SDL_GetTicks();
  else if (SDL_GetTicks() - seenAt_ > 2000) startAgain(), seenAt_ = SDL_GetTicks();
#endif
  SDL_LockAudioDevice(device_);
  mixer_->want(voices, count);
  SDL_UnlockAudioDevice(device_);
}

void Audio::callback(void* self, Uint8* stream, int len) {
#ifdef __SWITCH__
  static_cast<Audio*>(self)->asked_++;
#endif
  static_cast<Audio*>(self)->mixer_->mix(reinterpret_cast<float*>(stream), size_t(len) / (2 * sizeof(float)));
}
