# syntax=docker/dockerfile:1
# Node 26 (LTS): the built-in node:sqlite module works without any flags.
# The base image is pinned by multi-arch index digest; Dependabot updates it. All three
# FROM lines are literal (not an ARG) so that it can, and must stay identical.

# The SvelteKit output is plain JavaScript, so build it once on the runner's own
# architecture instead of under emulation.
FROM --platform=$BUILDPLATFORM node:26-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY . .
RUN npm run build

# Runtime dependencies are installed for the *target* platform: @resvg/resvg-js
# ships a separate native binary per OS, CPU and libc (here linux, glibc,
# amd64 or arm64), so node_modules must never be copied from another platform.
# Staying on Debian (glibc) rather than Alpine keeps that choice simple.
FROM node:26-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

FROM node:26-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS runtime
# tzdata: station-local day boundaries. Share cards use a bundled font.
RUN apt-get update \
	&& apt-get install -y --no-install-recommends tzdata \
	&& rm -rf /var/lib/apt/lists/*
# Nothing here needs setuid or setgid programs.
RUN find / -xdev -type f -perm /6000 -exec chmod a-s {} +
WORKDIR /app
ENV NODE_ENV=production \
	HOST=0.0.0.0 \
	PORT=3000 \
	DATA_DIR=/data \
	TZ=America/Los_Angeles \
	SHUTDOWN_TIMEOUT=5
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/build ./build
COPY package.json ./
# Created before VOLUME so a new named volume inherits the ownership.
RUN mkdir -p /data && chown node:node /data
VOLUME ["/data"]
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
	CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "build"]
