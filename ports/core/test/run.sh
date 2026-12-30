#!/bin/sh
# The native core's own checks (no window, no world): ports/core/test/run.sh
set -e
cd "$(dirname "$0")/../../.."
mkdir -p ports/build/tests
c++ -std=c++17 -O1 -Wall -Wextra -o ports/build/tests/mixer ports/core/test/mixer_test.cpp ports/core/src/mixer.cpp
ports/build/tests/mixer
c++ -std=c++17 -O1 -Wall -Wextra -o ports/build/tests/pace ports/core/test/pace_test.cpp
ports/build/tests/pace
c++ -std=c++17 -O1 -Wall -Wextra -o ports/build/tests/cover ports/core/test/cover_test.cpp
ports/build/tests/cover
c++ -std=c++17 -O1 -Wall -Wextra -o ports/build/tests/captured ports/core/test/captured_test.cpp
ports/build/tests/captured
c++ -std=c++17 -O1 -Wall -Wextra -DARDUDWY_CONSOLE -o ports/build/tests/threads ports/core/test/threads_test.cpp ports/core/src/threads.cpp
ports/build/tests/threads
c++ -std=c++17 -O1 -Wall -Wextra -o ports/build/tests/apart ports/core/test/apart_test.cpp ports/core/src/apart.cpp ports/core/src/threads.cpp -lpthread
ports/build/tests/apart
c++ -std=c++17 -O1 -Wall -Wextra -DARDUDWY_CONSOLE -o ports/build/tests/apart ports/core/test/apart_test.cpp ports/core/src/apart.cpp ports/core/src/threads.cpp -lpthread
ports/build/tests/apart
c++ -std=c++17 -O1 -Wall -Wextra -o ports/build/tests/fastheap ports/core/test/fastheap_test.cpp ports/core/src/fastheap.cpp -lpthread
ports/build/tests/fastheap
# (glm as a build here fetched it)
glm=$(find ports/desktop/out -maxdepth 2 -name CMakeCache.txt -exec sed -n 's/^glm_SOURCE_DIR:STATIC=//p' {} + 2>/dev/null | head -1)
if [ -n "$glm" ]; then
  c++ -std=c++17 -O1 -Wall -Wextra -isystem "$glm" -o ports/build/tests/underfoot ports/core/test/underfoot_test.cpp ports/core/src/underfoot.cpp
  ports/build/tests/underfoot
  c++ -std=c++17 -O1 -Wall -Wextra -isystem "$glm" -o ports/build/tests/distant ports/core/test/distant_test.cpp ports/core/src/distant.cpp
  ports/build/tests/distant
  c++ -std=c++17 -O1 -Wall -Wextra -isystem "$glm" -o ports/build/tests/lighter ports/core/test/lighter_test.cpp ports/core/src/lighter.cpp
  ports/build/tests/lighter
  c++ -std=c++17 -O1 -Wall -Wextra -isystem "$glm" -o ports/build/tests/blocks ports/core/test/blocks_test.cpp ports/core/src/blocks.cpp
  ports/build/tests/blocks
  c++ -std=c++17 -O1 -Wall -Wextra -isystem "$glm" -o ports/build/tests/waste ports/core/test/waste_test.cpp
  ports/build/tests/waste
  c++ -std=c++17 -O1 -Wall -Wextra -isystem "$glm" -o ports/build/tests/underpass ports/core/test/underpass_test.cpp ports/core/src/underpass.cpp
  ports/build/tests/underpass
  c++ -std=c++17 -O1 -Wall -Wextra -isystem "$glm" -o ports/build/tests/clouds ports/core/test/clouds_test.cpp ports/core/src/cloudnoise.cpp
  ports/build/tests/clouds
  c++ -std=c++17 -O1 -Wall -Wextra -isystem "$glm" -o ports/build/tests/sites ports/core/test/sites_test.cpp
  ports/build/tests/sites
fi
c++ -std=c++17 -O1 -Wall -Wextra -isystem ports/core/third_party -o ports/build/tests/mapfiles ports/core/test/mapfiles_test.cpp ports/core/src/mapfiles.cpp ports/core/src/net.cpp ports/core/src/onefile.cpp ports/core/src/together.cpp -lz -lpthread
ports/build/tests/mapfiles
c++ -std=c++17 -O1 -Wall -Wextra -isystem ports/core/third_party -o ports/build/tests/pictures ports/core/test/pictures_test.cpp ports/core/src/pictures.cpp ports/core/src/mapfiles.cpp ports/core/src/net.cpp ports/core/src/onefile.cpp -lz -lpthread
ports/build/tests/pictures
# (and the script engine, likewise)
qjs=$(find ports/desktop/out -maxdepth 4 -path "*native*" -name libqjs.a 2>/dev/null | head -1)
if [ -n "$qjs" ]; then
  c++ -std=c++17 -O1 -Wall -Wextra -isystem "$(dirname "$qjs")/../quickjs-src" -o ports/build/tests/moverwalk ports/core/test/moverwalk_test.cpp ports/core/src/moverwalk.cpp "$qjs"
  ports/build/tests/moverwalk
fi
