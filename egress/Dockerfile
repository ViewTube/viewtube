# Build from the repository root: docker build -f egress/Dockerfile .
FROM node:26-bookworm-slim AS deps
WORKDIR /repo
RUN npm install -g pnpm@12.31.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY egress/package.json ./egress/
RUN CI=true pnpm install --frozen-lockfile --prod --ignore-scripts --filter ./egress

FROM node:26-bookworm-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends wireguard-tools iproute2 tini \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app/egress
COPY --from=deps /repo/node_modules /app/node_modules
COPY --from=deps /repo/egress/node_modules ./node_modules
COPY egress/package.json ./
COPY egress/src ./src
RUN mkdir -p /config /state /logs
ENV NODE_ENV=production LOG_DIR=/logs
# Root, because creating the WireGuard device and its routes needs NET_ADMIN.
# A new pool has no exit until one passes its benchmark, which can take several minutes.
HEALTHCHECK --interval=30s --timeout=10s --start-period=10m --start-interval=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.EGRESS_HTTP_PORT || 8080) + '/v1/status').then(r => r.json()).then(s => process.exit(s.ready ? 0 : 1), () => process.exit(1))"
EXPOSE 8080 1080
ENTRYPOINT ["tini", "--", "node", "src/daemon.ts"]
