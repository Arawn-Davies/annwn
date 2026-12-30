# The PC VR port (Oculus Quest 2): what it needs

A note, not a full plan. Nothing's been started. It sits beside the Xbox port ([`ports/xbox/`](../xbox/README.md)), which
is a plan only too.

## The idea

The game runs on the PC, as it does now, and the headset shows it. The Quest 2 sends back where your head and hands are,
over Wi-Fi or a USB cable. Nothing of ours is installed on the headset, and no map goes on it.

We wouldn't write the streaming. The game talks to a VR runtime on the PC, and these already carry that to a Quest 2:

| Link | Wi-Fi | USB | Cost |
|---|---|---|---|
| ALVR (with SteamVR) | yes | yes | free, open source: the one to aim at first |
| Steam Link (with SteamVR) | yes | check | free |
| Meta's Air Link and Quest Link | yes | yes | free |
| Virtual Desktop | yes | no | paid: not needed |

## Decided

- **OpenXR**, the open standard, and not OpenVR (SteamVR's own, older interface). SteamVR, Meta's PC software and Virtual
  Desktop all have runtimes for it, so one build works with any of the links above.
- **The Quest 2 and its two Touch controllers** are the only headset and controllers it's made for and tested on. OpenXR
  has a standard set of names for the Touch controllers' buttons, sticks, triggers and grips.

## What the game would need

- **A way in:** a `--vr` option on `Annwn.exe`, or a small launcher that starts it so. Without a headset it's the
  same game as now.
- **A picture for each eye:** the renderer draws one view, its camera made in `ports/core/src/app.cpp`. It'd need two,
  each with the headset's own lens shape and size, drawn into the runtime's images and not the window's.
- **Speed: the hardest part.** The Quest 2 shows 72 pictures a second or more, each drawn twice. A town on the PC runs
  at about 40 to 60 now, drawn once. The script and the streaming should run once a picture and both eyes be drawn
  together, with lighter settings of its own.
- **Your own eyes:** the game's played from behind the player. VR wants first person, with the head hidden and the body
  still there, and seats in every vehicle.
- **Hands:** the Touch controllers' positions and buttons for steering, doors, weapons and aiming.
- **Comfort:** turning in steps, a darkened edge when moving fast, no camera shake or rolling, and a seated mode.
- **The HUD, map and menus:** flat on the screen now. They'd go on a panel in the world or on the wrist.
- **Sound:** follows the head, and comes out of the headset.

## To check before any of it

- That the chosen runtime takes OpenGL on Windows, which the game uses there. If not, ANGLE (ES on Direct3D 11), as the Xbox plan has.
- What Meta still supports on a Quest 2, and which of the links above work over USB today.
- Which graphics card it needs, measured on the PC that'll run it.

## A first step, when it's wanted

Stand in one town with a picture for each eye, moving with the Touch controllers' sticks, and measure the speed. The rest depends
on what that shows.
