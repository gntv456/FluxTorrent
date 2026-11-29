ARG BASE_REGISTRY=docker.io
# 默认走官方 npm registry：GitHub Actions 构建机在海外，官方源最稳；此前默认
# npmmirror（国内镜像）在 CI 侧间歇性 500（corepack 拉 pnpm 本体失败 → pnpm
# install 直接 exit 1，2026-11-09 连续两版 web 构建卡在此）。国内构建可传
# --build-arg NPM_REGISTRY=https://registry.npmmirror.com 覆盖。
ARG NPM_REGISTRY=https://registry.npmjs.org
FROM ${BASE_REGISTRY}/library/node:24-slim AS builder
# 全局 ARG（FROM 前声明）在 stage 内不可见，必须在本 stage 重新声明才能
# 被 ENV/RUN 引用——否则 COREPACK_NPM_REGISTRY 落空，corepack 回落
# registry.npmjs.org，在受限网络下 pnpm install 直接失败（实测 exit 1）。
ARG NPM_REGISTRY
WORKDIR /build
# Corepack 下载 pnpm 二进制也走镜像（默认 registry.npmjs.org 在该网络不可达）
ENV COREPACK_NPM_REGISTRY=${NPM_REGISTRY}
RUN corepack enable
# 单阶段：pnpm workspace 符号链接结构在安装与构建之间保持完整
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml turbo.json ./
COPY apps/web/package.json ./apps/web/
COPY packages/domain-types/package.json ./packages/domain-types/
RUN pnpm config set registry "${NPM_REGISTRY:-https://registry.npmjs.org}" \
    && pnpm install --frozen-lockfile
COPY apps/web ./apps/web
COPY packages/domain-types ./packages/domain-types
# gen-dict-chunks.mjs 需要进 builder（pnpm exec next build 不触发 npm
# postbuild 钩子——上版只靠钩子，CI 镜像里清单缺失、preload 静默退化）
COPY scripts/gen-dict-chunks.mjs ./scripts/gen-dict-chunks.mjs
ARG NEXT_PUBLIC_API_URL=
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
# rewrites 在 build 时求值并固化 —— 构建期就要给出容器内可达的 API 地址
ARG API_SERVER_URL=http://api:8080
ENV API_SERVER_URL=$API_SERVER_URL
# SW 缓存版本键（2026-11-29）：NEXT_PUBLIC_* 会被 Next 构建期内联进客户端
# bundle——发版=新 SW scriptURL(?v=)=activate 全量清旧页缓存。升级窗口
# （compose 重启 ~2 分钟 503）不再给老访客回退旧版页面。
ARG BUILD_VERSION=
ENV NEXT_PUBLIC_SW_VERSION=$BUILD_VERSION
# standalone 输出走环境开关（Win 本地默认关——symlink 权限；容器构建必须开）
ENV NEXT_OUTPUT=standalone
WORKDIR /build/apps/web
RUN pnpm exec next build
# 字典 chunk 清单（layout 的 preload 依赖；失败不阻断构建——preload 静默退化）
RUN node ../../scripts/gen-dict-chunks.mjs

FROM ${BASE_REGISTRY}/library/node:24-slim AS runner
WORKDIR /app
ENV NODE_ENV=production HOSTNAME=0.0.0.0
# Next standalone 输出自带最小 node_modules
COPY --from=builder /build/apps/web/.next/standalone ./
# server.js 位于 apps/web/ 下，静态资源须相对它放置（/app/apps/web/.next/static、/app/apps/web/public）
COPY --from=builder /build/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder /build/apps/web/public ./apps/web/public
# 非 root 运行（审计 P1）：node 官方 slim 镜像自带 uid 1000 node 用户
RUN chown -R node:node /app
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
