# The Switch port (homebrew)

A native build for a Switch running homebrew (the Homebrew Menu). It's the same game as the browser
version, its rules run in QuickJS. See `ports/README.md`.

**State, 2026-12-30:** it plays the whole joined map on a console, streamed from a [server](../../server/README.md), with
everyone else who's on it and the web game's photographs and surface detail. All at the console's ordinary speed: nothing
here needs it overclocked, and nothing's to.

**It's slow:** about 24 frames a second in one spot on foot, drawn at 896 × 504, and about 100 seconds to start. That
was 9 to 11 frames and nearly three minutes on the first run. The graphics chip is what limits it now, at 41 ms of a 41
ms frame, and triangles cost it more than pixels do. The newest build sends it 0.63 million of them in the same view,
not 1.5 million (counted in a Mac copy held to a console's limits), and hasn't been run on a console yet.

**Not checked on a console:** whether you hear anything since the sound was given its own way out, coming round after dying
(it used to stop for half a minute), flying, and going into buildings.

Nintendo can ban a modded console that goes online from its own services. The game talks only to the server you give it,
but the console's own software may not.

## Build

```sh
ports/switch/build.sh   # ports/switch/out/ardudwy.nro (and ardudwy.elf, its symbols)
```

This builds in Docker with devkitPro's toolchain (libnx, SDL2, Mesa, curl). It bakes the world first if it
has changed (`ports/bake.sh`), renders the sound effects, and repacks the `.nro` every time. CI builds
the `.nro` on every pull request too (the "Switch port (.nro)" job, artifact `annwn-nro`), without
the world.

## Put it on the SD card

```
sd:/switch/ardudwy/ardudwy.nro    ports/switch/out/ardudwy.nro
sd:/switch/ardudwy/server.txt     the server's address on one line, your key on the next
```

Or put the **launcher** there once, and never copy a build again: `ports/switch/out/launcher.nro` as
`sd:/switch/ardudwy/ardudwy.nro`, with `server.txt` beside it. Each time it's opened it fetches the latest build from the
server if there's a new one, checks it's signed, and starts it ([how builds are put up](../../server/README.md)). The builds
are in `sd:/switch/ardudwy/builds/`, the last two of them; hold L as it opens for the one before. What it had to say is in
`launcher.log`.

For trying one build after another, put each up with `restart` (`node server/release.ts game abc1234 restart`). A game the
launcher started asks the server for one every ten seconds. When there is, it says so, saves, closes, and opens the launcher,
which fetches the new build and starts it. That one goes straight back into the game, not to its title. It does that once
for each build. One put up without `restart` leaves everybody playing, and started by hand it's the title as ever.

A copy made for you by the server (`Annwn-NAME.nro`) has both inside it already, and needs no `server.txt`. The console
has to be on Wi-Fi.

The game makes the rest itself, in `sd:/switch/ardudwy/`:

- `map/`: the pieces of the map it's been sent, so they're only sent once. 4 GB at most, or half of what's free on the
  card if that's less; the ones used longest ago go first. The first start is about 320 MB at Harlech and 420 in Leicester.
- `save/`: your save, settings and God Mode.
- `ardudwy.log`: what it had to say. The server's key is never in it.

**With no server**, the map can be on the card instead: `world/` from `ports/build/world-switch/` (Gogledd Cymru, the
ground beyond the towns at half the detail). Pack it as one file and unpack it on the card's side:
`COPYFILE_DISABLE=1 tar -czf ardudwy-world.tar.gz -C ports/build world-switch`, then rename `world-switch` to `world`. (One
file also keeps macOS's `._` files off a network share.) With both, the map's read from the card and the server is for
playing with others.

To send a new `.nro` without taking the card out, start the Homebrew Menu's netloader (Y) and run
`nxlink -a <switch-ip> ports/switch/out/ardudwy.nro`. `nxlink` comes with devkitPro, or run it from
the build image.

Launch it from the Homebrew Menu through a game, not the Album: hold R while starting any game. The
Album runs homebrew with only a few hundred MB of memory.

## What a console does differently

`ARDUDWY_CONSOLE` (a CMake option, always on for the Switch) keeps to a console's memory and processor. Everything else is
the desktop's code. With `-DARDUDWY_CONSOLE=ON` a Mac or Linux build keeps to the same limits, which is how they're tested.

- It starts on Classic, as the web game does, drawn to 0.7 of the distance. Video Settings has both; ERYRI's scans are
  loaded at a quarter of their size.
- Points and triangles take 24 and 6 bytes on the graphics card, not 40 and 12.
- Of the ground out to the horizon, only the squares near enough to be seen are kept, and the counties' own ground is drawn
  to 12 km rather than 20.
- The map's roads, buildings and solid things are held to 2 km rather than 4, the scanned skins and the shops' goods are
  half the size, and four threads read the map rather than sixteen.
- The rules work out the next frame on the second core while the first draws the last one (`ports/core/src/apart.h`); a
  desktop does one and then the other. `ARDUDWY_APART=0` or `1` says which, to compare them. What the rules look at (the
  ground, the roads, the woods) is changed only between the two.
- Its memory's shared out by the game itself (`ports/core/src/fastheap.h`): the console's own has one lock for every thread.
- The nearest 40 people are walked and drawn, not 80: posing them is most of what the town costs a processor.
- You're drawn with as many triangles as one of the crowd, not 150,000 (`ports/core/src/lighter.h`), and railways and
  platforms only to 3 km.
- Its sound goes straight to the console (`ports/sdl/audio.cpp`), not through SDL, which stuck for good once it was late.

## Controls

The same list is in the game, under Controls in the pause menu. Joy-Cons attached, or a Pro
Controller.

| | |
|---|---|
| Left stick | move |
| Right stick | look |
| L-stick click (hold) | run |
| A | jump |
| B | talk; in a conversation, D-pad and A choose; at the bar, order |
| Y | use: a door, your car, a bike, an aircraft, a train, the reservoir gate; buy from a dealer; take a car from the traffic |
| ZR (on foot) | punch or shoot |
| ZL (on foot, a gun in hand) | aim down the sights |
| L (hold) | the weapon wheel (time slows): right stick points, D-pad changes the weapon |
| D-pad left / right | the previous or next weapon |
| R | choose what to take |
| X | take it, on foot or driving (on foot with a gun in hand: reload, unless R has just chosen) |
| X / R (flying) | landing gear up or down / a jump jet's hover or jet mode |
| ZR / ZL (driving) | accelerate / brake and reverse |
| Left stick (driving) | steer; A: handbrake (on a BMX, hold and let go to hop; R for a quick hop; in the air the stick spins and flips it) |
| ZR / ZL (flying) | throttle up / down |
| Left stick (flying) | back lifts the nose; left and right roll |
| Y (flying) | climb out, or bail out if it's moving, in the air or on the ground; under a parachute, cut it away |
| A (falling after bailing out) | open the parachute (it opens itself in the end) |
| Y (moving, in a car or on a bike) | jump out: you're thrown clear |
| R-stick click | bring your car to the nearest road (in it: out you get; on a bike: off it first); a written-off car: the garage's offer |
| D-pad up | the large map: left stick moves it, D-pad left / right zoom, A back to you, X go there, B close |
| D-pad down | the timetable for the nearest station or bus stop |
| L (hold), then D-pad up | chat to everyone on the server, on the Switch's keyboard (`/` first for a command) |
| L and D-pad down (hold both) | who's on the server |
| Jetpack | on and off in God Mode; hold A to rise, left stick to steer |
| − | fly freely; again, walk from right there |
| A / B (flying freely) | up / down; L-stick click: fast |
| + | the pause menu (Options, God Mode, Command console…, Controls, About, Quit) |

The command console (pause menu → Command console…) types on the Switch's own keyboard; the commands
are the web game's (see `docs/controls.md`).

## Debugging on the Switch

**The log.** Everything the game prints goes to `sdmc:/switch/ardudwy/ardudwy.log`. Its first line gives the memory the game got and how it was launched. Applet mode (from the album) gives far too little memory, so launch it as a title: from a forwarder, or by holding R over a game.

**Frame times.** The stats box top left shows frames a second, triangles, draw calls, and the CPU time of each part of the frame: the script's step, the town, the rest of the script, the world's draw calls, the movers and the HUD. The same line is written to the log every five seconds, and the log also breaks the town's step into people, traffic, combat, trains, the airfield, the rest and the instance upload. Every thirty seconds or so it says what the memory's gone on, too (a line that starts `memory:`).

**What the graphics chip takes** is on the lines that start `graphics chip:`: milliseconds and thousands of triangles a frame for the ground, the roads, the buildings and so on, and the size it's drawn at (`ports/core/src/gputime.h`). When the chip's the slow one, the wait for it is counted in the processor's figures under the HUD.

**Slow frames** are on lines that start `hitch:`, and the time each part of starting took on ones that start `start:`. The log of the time before is kept as `ardudwy-before.log`.

**A live debugger.** Atmosphère has a GDB stub built in, and `debug.sh` runs devkitPro's GDB against it in Docker, so nothing is installed on your computer.

1. On the SD card, in `atmosphere/config/system_settings.ini` (create it if it isn't there), add:
   ```ini
   [atmosphere]
   enable_htc = u8!0x0
   enable_standalone_gdbstub = u8!0x1
   ```
   Reboot. The stub listens on port 22225 whenever the Switch is on Wi-Fi.
2. Build with `ports/switch/build.sh` and put that build's `.nro` on the card. The script keeps the matching symbols in `ports/switch/out/ardudwy.elf`. They must come from the same build.
3. Run `ports/switch/debug.sh <switch-ip>` (the IP is in System Settings → Internet), then start the game on the Switch.
4. GDB attaches as the game starts, loads its symbols at the address it was loaded at, and lets it run. A crash, or a C++ error being thrown, stops it:
   - `bt` shows the call stack
   - `frame N` and `info locals` show the variables
   - `continue` carries on

**Where the time goes.** `ports/switch/sample.sh <switch-ip> [N]` attaches to the running game N times, takes each thread's stack and detaches straight away: a rough profile with the game left running.

If the attach or the symbols step can't make sense of what the stub replied, it prints that reply and says what to type. To do it by hand: `attach <id>`, then `ardudwy-symbols`. Turn the stub off again with `enable_standalone_gdbstub = u8!0x0`.
