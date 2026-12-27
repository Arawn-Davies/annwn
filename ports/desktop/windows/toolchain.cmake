# CMake: building for Windows (x64) on Linux, with LLVM-MinGW (ports/desktop/windows/Dockerfile).
set(CMAKE_SYSTEM_NAME Windows)
set(CMAKE_SYSTEM_PROCESSOR x86_64)
set(_target x86_64-w64-mingw32)
set(CMAKE_C_COMPILER ${_target}-clang)
set(CMAKE_CXX_COMPILER ${_target}-clang++)
set(CMAKE_RC_COMPILER ${_target}-windres)
# headers and libraries from the Windows side only, never the build machine's; programs from the build machine
set(CMAKE_FIND_ROOT_PATH /opt/llvm-mingw/${_target})
set(CMAKE_FIND_ROOT_PATH_MODE_PROGRAM NEVER)
set(CMAKE_FIND_ROOT_PATH_MODE_LIBRARY ONLY)
set(CMAKE_FIND_ROOT_PATH_MODE_INCLUDE ONLY)
set(CMAKE_FIND_ROOT_PATH_MODE_PACKAGE ONLY)
# the C++ runtime linked in: the game needs no DLLs beside it
set(CMAKE_EXE_LINKER_FLAGS_INIT "-static")
