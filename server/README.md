# Annwn's server

One small program that lets a friend play the whole map from one file, and puts whoever's playing in each other's world.

- **The maps** (73 GB) stay here. A game asks for the pieces it needs as it goes and keeps them on its own disk (6 GB at
  most, or less if the disk's nearly full).
- **Playing with others**: everyone on the server is in one world, on Windows, the Mac, Linux, a Switch and the web alike. What's
  happened to it is only kept in memory: it's gone ten minutes after the last player leaves. (Restarted while they're
  playing, the server's told it all again by their games.)
- **The web game**, if it's given one.

It needs Docker (or Node 24 or later on its own: `node annwn.ts`), read-only access to the maps, and an address with
HTTPS in front of it. It only ever reads the maps and the game.

## Setting it up

```sh
cp example.env .env         # and put the folders in it
mkdir -p data game web && chmod 700 data
docker compose up -d --build
docker compose logs         # "Annwn's server: port 8080, maps in /maps"
```

`game/` needs `Annwn.exe` (the one-file one, from `node server/onefile.ts`) for Windows and `Annwn-mac.zip` (from
`sh ports/desktop/small.sh`) for the Mac; either on its own will do. For a modded Switch, `ports/switch/out/ardudwy.nro` goes
in as `Annwn.nro`.

Then a reverse proxy with a certificate, sending a name of its own (not a folder of another site) to port 8080:

- **HTTPS only.** Everyone's key goes with everything they ask for.
- **No buffering, caching or squeezing by the proxy**, and leave the `X-Annwn-Key` header alone. In nginx:
  `proxy_buffering off; proxy_read_timeout 120s;`. Caddy's and Traefik's own settings will do.
- **No login page of the proxy's own** (Authelia, Authentik, Cloudflare Access) in front of it: the game can't fill it in.
  Nobody without a key gets anything but `/healthz` and, with the web game, the page that says so.
- **Not through a CDN**: this is gigabytes of game data. With Cloudflare, make the name "DNS only".
- **No rate limit** on this name, or a very high one, and nothing like CrowdSec banning on how often it's asked: going
  somewhere new is thousands of small requests in a few seconds, and each player says where they are ten times a second.
- Don't have it write the `X-Annwn-Key` or `Cookie` headers in its logs.

A game asks for up to 12 pieces at once, 1 MB at most each. The first start is about 360 MB; after that it's what's new
where you go.

## The launcher

A small program for each system, put on a machine once (`ports/launcher`). Every time it's opened it asks this server for
the latest build of the game, fetches it if it's new, checks it, and starts it. With the server off it starts the one it has.
It keeps the last two: holding Shift (L on a Switch) as it opens starts the one before.

It only starts what's been signed, on the machine the game's built on, with a key that's never on the server:

```sh
node server/release.ts key              # once: makes ~/.annwn/signing-key.pem, and says its public half
node server/release.ts game abc1234     # each new build: signs what's in game/, and puts it up as abc1234
node server/release.ts game abc1234 restart     # …and has anyone playing an older one on a Switch start again for it
```

The public half goes in `ports/launcher/publickey.h` before the launchers are built. Keep a copy of the key: without it no
launcher that's been given out will take another build. `release.ts` leaves alone whatever hasn't changed, so nobody's sent
the same build twice. The server needn't be restarted.

`sh ports/desktop/small.sh` makes `Annwn Launcher-mac.zip` and `Annwn Launcher.exe`; `ports/switch/build.sh` makes
`launcher.nro`. Each needs `server.txt` (the server's address, and on the next line a key) in the same folder. If that
folder has the maps in it too, the game's played from those, and the server is for playing with others.

## Friends

```sh
docker compose exec annwn node annwn.ts friend "Dai" https://annwn.example.org/
docker compose exec annwn node annwn.ts friends
docker compose exec annwn node annwn.ts remove "Dai"
```

`friend` makes, in `data/friends/`, with a key of their own in each:

| file | for |
| --- | --- |
| `Annwn-Dai.exe` | Windows: the whole game in one file. Windows says it doesn't know who made it: More info, Run anyway |
| `Annwn-Dai-mac.zip` | a Mac (macOS 11 or later). Open it once, then System Settings, Privacy & Security, Open Anyway |
| `Annwn-Dai.nro` | a Switch with homebrew: `sd:/switch/ardudwy/ardudwy.nro` ([how](../ports/switch/README.md)) |
| `Annwn-Dai-server.txt` | a game that has the maps already: put beside it, called `server.txt`, it's for playing with others |
| `Annwn-Dai-web.txt` | a link to the web game, if there is one |

A key is a password: whoever has the file can play as Dai. Send each only to who it's for. Only a key's fingerprint is
kept here (`data/keys.json`), so a lost copy can't be made again: remove them, and make a new one. Their name is what's
over their head. A name on the list plays until it's removed, straight away, without a restart.

A new version of the game: put it in `game/` and sign it ([the launcher](#the-launcher)), and everyone with the launcher has
it the next time they open it. Friends with a copy of their own need it made again.

## What's shared

Where everyone is, how they look, what they hold, ride, drive and fly, and what they say (T). `/tp NAME` goes to someone.
So are the people, the traffic, the police, the weather, the time and what's been damaged, and players can hurt each other
([more](../docs/gameplay.md)). Planes, and the people inside shops, are each game's own.

## Changing the maps

The server looks at the folder again each time a game opens the map. A game that's already on says the map's been changed,
and to start it again. No need to stop the server.

## What it answers

| | |
| --- | --- |
| `GET /healthz` | `ok`, to anyone |
| `GET /map/index.json` | every file: its size and stamp |
| `GET /map/NAME?v=STAMP&from=N&size=N` | a file, or a piece of it. 409: it's changed |
| `POST /together` | how a player is; the answer is how the rest are (`together.ts`) |
| `POST /enter` | the web game's: a key swapped for a cookie |

All but the first need `X-Annwn-Key` (or the cookie).
