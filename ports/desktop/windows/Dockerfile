# The Windows game built on Linux: LLVM-MinGW (a Windows compiler that runs here), CMake and Node.
# The same LLVM-MinGW release is made for Windows too, for building on a PC.
FROM node:lts-trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates cmake git ninja-build xz-utils \
 && rm -rf /var/lib/apt/lists/*
ADD --checksum=sha256:7f4e94c4c3a22644d55d161c15c3c0cb4aae2373a83af87e460bb8c0af7058be \
    https://github.com/mstorsjo/llvm-mingw/releases/download/20261215/llvm-mingw-20261215-ucrt-ubuntu-22.04-x86_64.tar.xz /tmp/llvm-mingw.tar.xz
RUN mkdir /opt/llvm-mingw && tar -xJf /tmp/llvm-mingw.tar.xz -C /opt/llvm-mingw --strip-components=1 && rm /tmp/llvm-mingw.tar.xz
ENV PATH="/opt/llvm-mingw/bin:${PATH}"
WORKDIR /work
