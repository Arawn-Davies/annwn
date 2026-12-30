# Annwn: handoff

Brought up to date 2026-12-30. State of the project for whoever picks it up next, human or agent. `README.md` and the
rest of `docs/` cover how to build and play; this covers where things stand, what was decided and why, and what to do
next.

## What this is

An open-world sandbox game set in real places, built from open geodata. It began as Harlech and the Ardudwy coast, in
the browser. It's now all of North Wales, the Marches and Leicestershire, and Avalon, a made-up island, in the browser,
as native macOS and Windows apps, and as a homebrew port for the Switch, and whoever's on the same server plays in one
world, across all of them. It is an original game in the third-person driving-sandbox genre: nothing is taken from any
existing game, and the title must not be patterned on one.

The measure of success is that someone who knows Harlech recognises it.

## Where things stand

| | State |
|---|---|
| **Gogledd Cymru** | All six counties built: 139,025 tiles of 256 m, 615,000 buildings. Ardudwy has hand-made content; elsewhere it's the land, streets, buildings, traffic and people the data gives |
| **Y Gororau** | Built: 63,844 tiles, from Newtown and Welshpool to Shrewsbury, Chester and the Wirral. No content of its own yet |
| **Leicestershire** | Built: 51,920 tiles, 658,000 buildings. The Clock Tower and the city's own mix of house styles, an underpass you can go down into (natively without a bake), a coast of its own. The cathedral, the two stadiums and the market are models drawn as the game runs, with no new bake |
| **Avalon** | A made-up island with towns, mountains, lakes and a railway round it, south of Leicestershire across a channel. Its files are made by code. It's meant to be the whole of an offline game with a small download; the online game has every region |
| **One map** | On everything it runs on: Leicestershire joined on east of Shrewsbury by the A5, Avalon south of it, and sea with a ragged coast wherever no region has ground. Gogledd Cymru's and Avalon's trains run on one line each; Leicestershire's on four and Y Gororau's on three |
| **Playing together** | Built (`server/`, `src/shared/together.ts`): one world for everyone on a server, with the same people, traffic, police, time, weather and damage, and players can hurt each other and take each other's vehicles. Played between a Windows PC and a Mac |
| **Maps from a server** | Built (`ports/core/src/mapfiles.h`): the native games fetch the map as it's needed and keep it. A friend gets one small file; a launcher fetches each new signed build |
| **Buildings and streets** | Scanned brick, stone, render and roofs by place; set-in windows with rooms; kerbs, pavements and markings; interiors by what a building is |
| **The player** | One continuous MakeHuman body, five builds, both sexes, all clothes cut from it, a face with ready-made choices and sliders. Everyone out of doors has the same body, police and army too |
| **macOS app** | The best version: the joined map, about 60 fps at 1280 × 720 in Harlech and Welshpool on an M1 Pro (Classic; ERYRI's held to 30 unless it's told otherwise) |
| **Switch** | Plays on a console: the joined map from a server, other players, and the web game's photographs. Slow: about 24 fps in one spot, 100 seconds to start. The graphics chip is the limit. The latest cut, to well under half the triangles, hasn't been on a console yet (`ports/switch/README.md`) |
| **Windows** | Builds in Docker (`ports/desktop/windows/build.sh`), and CI starts it on Windows. Plays the joined map on a laptop with Intel graphics, from a share or a server. One file to give to a friend (`ports/desktop/small.sh`) |
| **Linux** | Builds in Docker (`ports/desktop/build.sh`). Nothing packaged |
| **Xbox** | The browser version runs in Edge; a native build is only a plan (`ports/xbox/README.md`) |
| **PC VR (Oculus Quest 2)** | Only a note of what it needs (`ports/openxr/README.md`) |
| **A story** | Only written (`STORY_MODE.md`, the owner's own). None of it's built, and it isn't to be until they ask |

The web and native games are meant to have the same maps, vehicles, animals and stops. Two differences are known:

- Volumetric clouds are in the native games only (ERYRI, with a setting to turn them off). The browser keeps its own
  clouds, by the owner's choice.
- About 5,900 long blocks in Leicestershire are split into their houses in the browser and still whole natively. Changing
  that natively takes a bake.

`main` is protected by a ruleset: changes go through pull requests, and CI runs on each (the web game's types, tests and
build; the pipeline's tests; the Switch `.nro`; the macOS app; the Windows game, built and started). Changes to docs
alone don't run it. There are about 2,750 web tests and 370 pipeline and bake tests, and the native code has its own
(`sh ports/core/test/run.sh`).

## How it is put together

```
regions/<id>/               a place: region.toml (origin, bounds, detailed areas, joins), sources.toml (its data),
                            osm/ (snapshots, ODbL), index.ts and content/ (the game's side of it)
  gogledd-cymru/  y-gororau/  leicestershire/     the maps      avalon/   test-dolgellau/   a 5 km² one, for trying things
pipeline/ardudwy_pipeline/  Python and GDAL, run only inside Docker: data in, public/regions/<id>/ out
src/                        the game. src/main.ts is the browser's; src/shared/port.ts the native ports' way in
  region/                   what a region is (api.ts), which one is played, travel and joins
  world/                    loading, terrain, buildings, skins, streets, interiors, water, trains, sky
  npc/                      the player's body and clothes, people, traffic
  player/ air/ boats/       walking, falling, cars; aircraft; boats
  camera/ input/ ui/ game/  the camera; keys and pads; menus and maps; God Mode, the console, saved games
scripts/                    body/ (makes the player's body), headless/ (checks in a real browser), region helpers
  audio/ shared/            the sounds; what every version shares: port.ts, and playing together
ports/                      the bake, the C++ core, a folder per platform, and the launcher (ports/README.md)
server/                     the maps and the other players, for whoever's given a key; signing new builds (server/README.md)
```

**The engine names no place.** Nothing in `src/` may mention a town: that belongs in `regions/<id>/`, and a test
enforces it (`src/region/noPlaceInEngine.test.ts`).

Conventions worth knowing before touching anything:

- **Coordinates:** British National Grid metres minus the region's origin. X east, Y up, **Z south**. Heading 0 faces
  north (−Z); positive turns left. On the joined map Leicestershire is moved by x +131072, z +8192, whole sectors, so
  its files don't change; Avalon by x +131072, z +45056.
- **Heights on disk:** little-endian uint16, `metres = v * 0.02 − 100`. Tiles are 257 × 257 with shared edges.
- **Sectors:** 4096 m squares (16 × 16 tiles). Everything near you is loaded and dropped by sector.
- **`groundHeight` follows the triangles actually drawn** at stride 2, not a smooth blend. Things are draped on that
  surface.
- **Builds are deterministic.** Same inputs, byte-identical outputs; there are tests for it.
- **Generated output (`public/regions/<id>/`, `ports/build/`) and downloads (`data/`) are git-ignored.**
- **The figure:** its front is −Z and its joints turn in the order YXZ. `src/npc/body.ts` is the body and the cutting of
  cloth, `clothes.ts` every garment, `skirt.ts` skirts and dresses, `avatar.ts` puts them on. The web skins it on the
  GPU; the native ports bend it on the CPU (`ports/core/src/body.cpp`).
- **A landmark needs no bake.** One without `baked: true` in its region's `landmarks` is drawn as the game runs, and the
  outlines in its `site` say which of the map's buildings it stands in place of (`src/world/landmarks.ts`,
  `builtOver.ts`, `ports/core/src/sites.h`). A later bake leaves it out of the baked files.
- **QuickJS has no JIT.** What's quick in a browser can be a visible stop natively. A new outfit costs a quarter to
  three quarters of a second there; keep per-frame work out of closures that refer to themselves
  (`docs/desktop-bench.md`).

## Decisions that differ from the first design, and why

- **LiDAR publisher is Welsh Government, not NRW**, with the Environment Agency's in England.
- **OpenStreetMap rather than the OS APIs** for roads and buildings. OS open data has no house-level footprints or
  paths outside its simplified buildings, and OS premium data isn't open-licensed.
- **The OpenStreetMap snapshots are committed**, so builds don't depend on the live map. They stay under ODbL, not the
  repo's MIT licence.
- **The car is a simple kinematic model, not a physics engine.** One module (`src/player/car.ts`).
- **Buildings missing from the map are recovered from LiDAR.** The rule was measured against Harlech's mapped houses:
  it keeps 23 of 27 unmapped houses checked by eye in lower Harlech.
- **Leicestershire is beside Shrewsbury, not at its true distance.** The owner's choice: no Telford or Birmingham, just
  the A5 across a short stretch of country (`docs/superpowers/specs/2026-12-24-one-map-design.md`).
- **Saves belong to the game, not the region.** Money, health and clothes follow you everywhere.
- **No imagery from Google or other map services.** Only CC0 scans, openly licensed data and public-domain plans.

## Places to check after any change

The browser game accepts `?e=&n=&h=&heading=&pitch=` to start the camera anywhere; the native one `--at X Z --yaw R`.

- **Lower Harlech estate:** `?e=258130&n=331760&h=70&heading=40&pitch=-22`. OpenStreetMap has no buildings mapped here;
  they come from LiDAR.
- **The reservoir** (OSM way 331141224): `?e=258400&n=330985&h=125&heading=50&pitch=-22`. It must be drawn, sit in its
  basin, and have no false buildings beside it.
- **The castle from the south-west:** the default start view.
- **The whole map.** After any region build or bake, look at the whole map zoomed out, not only a few towns: missing
  blocks and missing sea have got through town screenshots before.
- **Fences and walls** never cross a road, and every enclosure has a way out.

The owner will judge these first. Do not record why in this repo: it is public, and the design forbids personal details
and named residents.

## Known problems

**The map**
- From high up, specks of sand show through the sea off Harlech.
- Only the A5 is laid across the join. The other roads there (about 18 on Leicestershire's side, 49 on Y Gororau's)
  stop at it, because the places they'd lead to aren't next to each other.
- North and south of the join, where one map reaches further than the other, only the backdrop is drawn.
- How people talk, what's said at a bus stop, and how houses are built go by where you are on the joined map
  (`regionAt` in `src/region/active.ts`). The Welsh words for the screen are still one set for the whole map.
- Trains can still meet head-on where two lines share a road: about 1 km at Syston, and 800 m south of Shrewsbury.
- The new lines' trains have been looked at natively, by day, at Quorn and Leicester. Not tried yet: riding one, one
  turning back at the end of its line, night, and the web game. At Shrewsbury they took 1 ms of script a frame before
  far-off cars' heights were asked for less often, and that hasn't been timed again.
- Region packs' attribution text for buildings' heights names Welsh Government LiDAR even in Leicestershire.

**Buildings and streets**
- Some hedges look like plastic, some shops have no shopfront, pebbledash can come out too dark, and lintels and feet on
  pavements aren't always right.
- The browser's Classic renderer and night haven't been checked with the new surfaces as closely as the native game.

**People**
- The hairline is jagged close up, and long hair can go into a backpack.
- The new body hasn't been checked in the game in every pose: driving, cycling, swimming, parachuting, the jetpack,
  and holding each weapon.
- Bailing out of boats, trains and buses hasn't been tried.

**Playing together**
- Trains and buses can be a few seconds apart between players. Planes, and the people inside shops, are each game's own.
- The server forgets the world ten minutes after the last player leaves.
- A hidden browser tab still stops, so its player stands still for the others.

**The Switch**
- Speed and loading, as above: 98 seconds, of which you and the sky are 21, the town 15, the railways 13 and the map 9.
- Not confirmed on a console: that it's heard, that coming round after dying no longer stops it, flying, and going inside.
- Going into a building stops the game for about 0.15 s in the Mac copy held to a console's limits.
- Memory's been measured only in that copy (2.3 GB in the middle of Leicester, of about 3.2).

**Older, small**
- The car collides as one 1.2 m circle; its nose and tail can sink into walls.
- In the native game a car's rear light clusters are bright pale stripes after dark, not red.
- Streams and drains aren't drawn, and buildings with courtyards are left out.
- The OS Terrain 50 link serves the latest release, so `fetch` fails its checksum after each OS update until the
  checksum is recorded again.
- The castle disappears silently if its outline is remapped as a relation.

## What to do next

The Switch is what's being worked on. The rest waits for the owner's word.

1. **The Switch's speed:** run the latest build on a console and read its `graphics chip:` lines, then cut what's biggest.
   The ground is likeliest (about 290,000 triangles still, in the view it's measured at), then how long it takes to start.
2. **Railways:** finish the lines added with no bake: Leicester's three, the Great Central's steam trains and
   Shrewsbury's three (`regions/*/railways.json` says what runs; `node scripts/rail-lines.mjs <region> <world folder>`
   finds the way through the tracks and writes `lines.json`). What's left is under known problems. A steam engine has no
   sound of its own.
3. **Rebuild time:** a Gogledd Cymru build with nothing changed takes an hour, 39 minutes of it levelling every tile
   across its roads again (`ports/INCREMENTAL.md`).
4. **Bake Gogledd Cymru again** with today's code, and lay more roads over the joins, which can't be done without a
   build. Both take hours: only with the owner's yes to the time.
5. **Rules by place.**
6. **More sound** (`docs/superpowers/specs/2026-12-24-audio-design.md`): the effects are in, all made in code. Still to
   come: recordings where those sound like toys. No music or car radio: the owner doesn't want them. Ask before voices.
7. **The rest of Leicester:** the National Space Centre, the universities, the Golden Mile. The county cricket ground and
   Saffron Lane's stadium are still plain blocks.
8. **The town's frame rate** on the desktops, with a crowd about.

The regions still to come are in the [roadmap](superpowers/specs/2026-12-15-regions-toolkit-roadmap.md).

## Working rules the owner has set

- **Never push without an explicit go-ahead in the same message.** Commit locally as you go.
- **Never merge a pull request, and don't suggest merging.** One branch and one pull request at a time, free of
  conflicts with `main`.
- **No AI attribution** in commits, PR bodies or anywhere else. Commits use the existing global git identity.
- **`[skip ci]` ends the message of a commit that only changes docs,** but never the newest commit of a push that has code in
  it: nothing in that push would be checked. (Docs alone don't run CI on `main`, or in a pull request that's only docs. In
  one with code in it too they do, without this.)
- **Nothing installed on the host.** Docker for the pipeline; `npm ci` inside the project only.
- **No secrets, personal details, addresses of machines or paths on them in the repo.**
- **County-sized builds, bakes and deploys only when asked.**
- **Scope:** build what was asked. Report neighbouring problems; do not fix them unasked.
- **Test first.** Every behaviour change has a failing test before the code. Follow the existing test files for style.
- **Don't run Prettier** over the code; keep the style that's there.
- **The Switch port goes online** as the others do (since 2026-12-30; before that it was to stay offline). It's to be made
  fast enough at the console's ordinary speed, not overclocked.
- **Builds are signed** with a key that's never in the repo or on a server (`server/README.md`).

## Practical notes

- **Pushing:** plain `git push` can fail on the macOS keychain in a non-interactive shell. Use the GitHub CLI's
  credentials for the one command:
  `git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push ...`
- **Overpass is flaky and slow for a county.** Read a Geofabrik extract instead (`ARDUDWY_OSM_EXTRACT`), or point
  `OVERPASS_URL` at a mirror. `scripts/until-done.sh` runs a command till it succeeds.
- **Coordinate conversion needs the OSTN15 grid** (`PROJ_NETWORK=ON`). The refreshes check a control point and refuse to
  run without it.
- **Don't edit `pipeline/` while a build runs,** nor the bake's inputs while a bake does: both read the code as they go.
- **Checking in a browser:** `scripts/headless/README.md`. In development builds `window.ardudwyDebug` exposes the
  pedestrians, their mesh and the camera.
- **Checking the native game:** `--shot FILE.ppm --frames N --at X Z --yaw R --time HH:MM` renders a frame and exits;
  `--press` works the buttons, and `--save DIR/` plays on a copy of a save. `kill -USR1` on a running game writes
  `frame.ppm` to its save folder.
- **Do not run `vitest --root /`.** It scans the whole disk.

### Servers: playing and developing apart

- **5173 (http) and 5443 (https, for controllers on other devices)** serve the built `dist/` with `scripts/serve.mjs`
  (`docs/building.md`). They never reload a player's tab: a running game checks `dist/version.json` every minute and
  shows a quiet note when there's a newer build.
- **5174, for development and headless tests:** `npx vite --port 5174`, with hot reloading. Point test scripts here,
  never at 5173.
