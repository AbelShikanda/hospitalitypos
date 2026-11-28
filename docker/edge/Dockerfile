FROM node:24-bookworm-slim AS build

RUN corepack enable
WORKDIR /app

COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @hpos/web build

FROM node:24-bookworm-slim AS runtime

WORKDIR /app
ENV NODE_ENV=production \
    PORT=4000 \
    DATABASE_URL=file:/app/apps/edge/data/pos.db

COPY --from=build --chown=node:node /app /app
RUN mkdir -p /app/apps/edge/data && chown -R node:node /app/apps/edge/data

USER node
EXPOSE 4000
VOLUME ["/app/apps/edge/data"]

HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=6 \
  CMD node -e "fetch('http://127.0.0.1:4000/api/health').then((r) => { if (!r.ok) process.exit(1); }).catch(() => process.exit(1));"

CMD ["/app/node_modules/.bin/tsx", "apps/edge/src/index.ts"]
