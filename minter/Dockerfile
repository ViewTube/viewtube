# Build from the repository root: docker build -f minter/Dockerfile .
FROM node:26-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends chromium xvfb fonts-liberation tini tzdata \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /home/app

RUN npm install -g pnpm@12.31.0

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY minter/package.json ./minter/

RUN CI=true pnpm --filter=./minter install --frozen-lockfile --prod --ignore-scripts

COPY minter ./minter

RUN mkdir /logs && chown node:node /logs
USER node
WORKDIR /home/app/minter

ENV NODE_ENV=production
# In UTC, the default in a container, YouTube refuses the browser's tokens without any error.
ENV TZ=Europe/Zurich
ENV LOG_DIR=/logs

HEALTHCHECK --interval=30s --timeout=10s --start-period=120s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.MINTER_PORT || 8080) + '/v1/status').then(r => r.json()).then(s => process.exit(s.ready ? 0 : 1), () => process.exit(1))"
EXPOSE 8080

ENTRYPOINT ["tini", "--", "node", "src/daemon.ts"]
