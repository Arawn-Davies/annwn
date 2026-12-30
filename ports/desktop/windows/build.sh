#!/bin/sh
# Build the Windows game (x64) in Docker, on Linux or a Mac: nothing installed on either.
#   ports/desktop/windows/build.sh    ports/desktop/out/package-windows/Annwn/  (Annwn.exe and its data), and launcher/ beside it
# The world isn't included: put a baked one in Annwn/world/, or start the game with --world DIR/.
# (On Windows itself: ports/desktop/native.sh, under Git Bash.)
set -e
cd "$(dirname "$0")/../../.."
docker build --platform linux/amd64 -q -t annwn-windows ports/desktop/windows > /dev/null
# (Linux's own node_modules, in a volume: the ones here may be another system's)
docker run --rm --platform linux/amd64 -v "$PWD":/work -v annwn-windows-modules:/work/node_modules annwn-windows sh -ec '
  [ node_modules/.package-lock.json -nt package-lock.json ] || npm ci --no-audit --no-fund
  npx vite build --config ports/core/js/vite.config.ts > /dev/null
  node ports/core/js/sounds.ts ports/build/sounds/ > /dev/null
  build=ports/desktop/out/cmake-windows
  cmake -S ports -B $build -G Ninja -DCMAKE_BUILD_TYPE=Release -Wno-dev \
    -DCMAKE_TOOLCHAIN_FILE=/work/ports/desktop/windows/toolchain.cmake > /dev/null
  cmake --build $build --target ardudwy launcher
  cmake --install $build --component game --prefix ports/desktop/out/package-windows --strip > /dev/null
  cmake --install $build --component launcher --prefix ports/desktop/out/package-windows --strip > /dev/null
'
echo "built: ports/desktop/out/package-windows/Annwn"
