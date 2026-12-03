ARG BASE_REGISTRY=docker.io
# cargo-chef 分层构建（与 api.Dockerfile 同构；见该文件头注释）
FROM ${BASE_REGISTRY}/library/rust:1.97-slim-bookworm AS chef
WORKDIR /build
RUN cargo install cargo-chef --locked
# cargo 源可覆盖：默认官方 crates.io（CI 海外直连最稳；rsproxy 三连 504
# 拖垮三次发版后翻转，0520）。国内自建机反向覆盖：
# --build-arg CARGO_REGISTRY=sparse+https://rsproxy.cn/index/
# 覆盖为非官方源时走 sed 替换 replace-with 行（自引用炸构建，dev.73 实测）。
ARG CARGO_REGISTRY=sparse+https://index.crates.io/
COPY docker/cargo-config.toml /tmp/cargo-config.toml
RUN case "$CARGO_REGISTRY" in \
      *index.crates.io*) \
        sed "/^replace-with/d" /tmp/cargo-config.toml \
          > /usr/local/cargo/config.toml ;; \
      *) \
        sed "s|sparse+https://rsproxy.cn/index/|${CARGO_REGISTRY}|" \
          /tmp/cargo-config.toml > /usr/local/cargo/config.toml ;; \
    esac && rm /tmp/cargo-config.toml

FROM chef AS planner
COPY Cargo.toml Cargo.lock ./
COPY apps ./apps
COPY crates ./crates
RUN cargo chef prepare --recipe-path recipe.json

FROM chef AS builder
COPY --from=planner /build/recipe.json recipe.json
RUN cargo chef cook --release --recipe-path recipe.json
COPY Cargo.toml Cargo.lock ./
COPY apps ./apps
COPY crates ./crates
RUN cargo build --release -p flux-tracker \
    && cp target/release/flux-tracker /usr/local/bin/flux-tracker

FROM ${BASE_REGISTRY}/library/debian:bookworm-slim
ARG APT_MIRROR=deb.debian.org
RUN sed -i s/deb.debian.org/${APT_MIRROR}/g /etc/apt/sources.list.d/debian.sources 2>/dev/null; sed -i s/deb.debian.org/${APT_MIRROR}/g /etc/apt/sources.list 2>/dev/null; apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
# 非 root 运行（审计 P1）：专用用户 uid/gid 1000
RUN useradd --system --uid 1000 --create-home flux
COPY --from=builder /usr/local/bin/flux-tracker /usr/local/bin/flux-tracker
EXPOSE 7070
USER flux
ENTRYPOINT ["flux-tracker"]
