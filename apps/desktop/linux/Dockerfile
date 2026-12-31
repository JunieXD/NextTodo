# Where linux.sh builds the Linux app (docs/desktop.md#构建), on the Ubuntu it gives: what is built
# needs that one's glibc or newer.
ARG UBUNTU
FROM ubuntu:$UBUNTU
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
      build-essential libclang-dev curl wget file ca-certificates pkg-config git xz-utils \
      libwebkit2gtk-4.1-dev libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev \
    && rm -rf /var/lib/apt/lists/*
ARG TARGETARCH
# The Rust and Tauri CLI the Mac builds the other apps with, from linux.sh.
ARG RUST
ARG TAURI_CLI
RUN curl -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain "$RUST"
# Node only runs the Tauri CLI.
RUN node=$([ "$TARGETARCH" = arm64 ] && echo arm64 || echo x64) \
    && curl -fsSL "https://nodejs.org/dist/v24.11.1/node-v24.11.1-linux-$node.tar.xz" | tar -xJ -C /usr/local --strip-components=1 \
    && npm install -g "@tauri-apps/cli@$TAURI_CLI"
# What makes the AppImage, so that a build doesn't fail when GitHub breaks off: the tools Tauri downloads to this
# cache unless they are there already, by the names Tauri CLI 2.12.4 gives them, and the runtime put in front of
# the image. The linuxdeploy ones are AppImages themselves, marked as such in bytes 8 to 10 of their ELF header,
# which keeps the x86_64 emulation on an Apple chip from taking them for x86_64 programs: zeroed here, as Tauri
# does with the one it downloads. Nor can they mount themselves without FUSE: they extract instead.
RUN arch=$([ "$TARGETARCH" = arm64 ] && echo aarch64 || echo x86_64) \
    && cache=/root/.cache/tauri tauri=https://github.com/tauri-apps/binary-releases/releases/download && mkdir -p "$cache" \
    && curl -fsSL -o "$cache/AppRun-$arch" "$tauri/apprun-old/AppRun-$arch" \
    && curl -fsSL -o "$cache/linuxdeploy-07333c6-$arch.AppImage" "$tauri/linuxdeploy-07333c6/linuxdeploy-$arch.AppImage" \
    && curl -fsSL -o "$cache/linuxdeploy-plugin-appimage.AppImage" "https://github.com/linuxdeploy/linuxdeploy-plugin-appimage/releases/download/continuous/linuxdeploy-plugin-appimage-$arch.AppImage" \
    && curl -fsSL -o /usr/local/lib/appimage-runtime "https://github.com/AppImage/type2-runtime/releases/download/continuous/runtime-$arch" \
    && chmod +x "$cache"/* \
    && for tool in "$cache"/linuxdeploy-*.AppImage; do dd if=/dev/zero of="$tool" bs=1 seek=8 count=3 conv=notrunc; done
ENV PATH=/root/.cargo/bin:$PATH APPIMAGE_EXTRACT_AND_RUN=1 LDAI_RUNTIME_FILE=/usr/local/lib/appimage-runtime
