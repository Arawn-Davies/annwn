#include "audio.h"
#include "mapfiles.h"
#ifdef __SWITCH__
#include <switch.h>
#endif

#include <algorithm>
#include <cstdio>
#include <fstream>
#include <sstream>
#include <vector>

#include "json.hpp"

namespace {

std::string readAll(const std::string& path) { return mapfiles::read(path); }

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
#ifdef __SWITCH__
  std::printf("sound: %zu takes, out at 48000 Hz\n", takes.size());
  mixer_ = std::make_unique<Mixer>(std::move(takes), j.value("rate", 32000), 48000);
  out_ = Worker(Work::Sound, [this] { play(); }, 64 * 1024);
#else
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
#endif
}

#ifdef __SWITCH__
// Straight to the console, not through SDL: SDL there hands over a hundredth of a second and then waits to see it playing.
// With the processor busy (it is for a minute and more, starting up) that's played and done before it looks, and it waits
// for ever: no more sound, and no closing the game. Here whatever's been played is filled again, however late.
void Audio::play() {
  constexpr size_t FRAMES = 1024, BUFFERS = 3;  // (a page of memory each, as it has to be; 64 ms in all)
  alignas(0x1000) static int16_t pages[BUFFERS][FRAMES * 2];
  if (R_FAILED(audoutInitialize())) return void(std::printf("sound: the console won't have it\n"));
  AudioOutBuffer buffers[BUFFERS]{};
  float mixed[FRAMES * 2];
  auto fill = [&](AudioOutBuffer* b) {
    {
      std::lock_guard<std::mutex> g(lock_);
      mixer_->mix(mixed, FRAMES);
    }
    int16_t* to = static_cast<int16_t*>(b->buffer);
    for (size_t k = 0; k < FRAMES * 2; k++) to[k] = int16_t(std::clamp(mixed[k], -1.0f, 1.0f) * 32767);
    audoutAppendAudioOutBuffer(b);
  };
  audoutStartAudioOut();
  for (size_t k = 0; k < BUFFERS; k++) {
    buffers[k].buffer = pages[k];
    buffers[k].buffer_size = buffers[k].data_size = sizeof pages[k];
    fill(&buffers[k]);
  }
  while (!over_) {
    AudioOutBuffer* done = nullptr;
    u32 n = 0;
    if (R_FAILED(audoutWaitPlayFinish(&done, &n, 100000000))) continue;  // (a tenth of a second, and then it's asked again)
    while (n && done) {
      fill(done);
      done = nullptr;
      if (R_FAILED(audoutGetReleasedAudioOutBuffer(&done, &n))) break;
    }
  }
  audoutStopAudioOut();
  audoutExit();
}

Audio::~Audio() {
  over_ = true;
  out_.join();
}

void Audio::want(const float* voices, size_t count) {
  if (!mixer_) return;
  std::lock_guard<std::mutex> g(lock_);
  mixer_->want(voices, count);
}
#else
Audio::~Audio() {
  if (device_) SDL_CloseAudioDevice(device_);
}

void Audio::want(const float* voices, size_t count) {
  if (!device_) return;
  SDL_LockAudioDevice(device_);
  mixer_->want(voices, count);
  SDL_UnlockAudioDevice(device_);
}

void Audio::callback(void* self, Uint8* stream, int len) {
  static_cast<Audio*>(self)->mixer_->mix(reinterpret_cast<float*>(stream), size_t(len) / (2 * sizeof(float)));
}
#endif
