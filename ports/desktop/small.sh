#!/bin/sh
# The game to give to a friend: small, one thing to open, and its map played from a server (server/README.md), for
# each system there's a build of here. Neither has a server's address or a key in it: the server puts those in each
# friend's own copy.
#   ports/desktop/small.sh            ports/desktop/out/small/Annwn-mac.zip  (on a Mac: built now, Apple's and Intel's)
#                                     ports/desktop/out/small/Annwn.exe      (if ports/desktop/windows/build.sh has been run)
set -e
cd "$(dirname "$0")/../.."
out=ports/desktop/out/small
mkdir -p "$out"
if [ "$(uname -s)" = Darwin ]; then
  ports/desktop/angle.sh
  ports/desktop/native.sh --any-mac
  ditto -c -k --norsrc --noextattr --keepParent ports/desktop/out/package-any-mac/Annwn.app "$out/Annwn-mac.zip"
fi
if [ -f ports/desktop/out/package-windows/Annwn/Annwn.exe ]; then
  node server/onefile.ts ports/desktop/out/package-windows/Annwn "$out/Annwn.exe"
fi
ls -l "$out"
