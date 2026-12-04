# syntax=docker/dockerfile:1
#
# Sailing AI backend API image.
# Build from the REPOSITORY ROOT (the seed script shares polar data with the app):
#   docker build -f backend/Dockerfile -t sailing-ai-api .

########## build stage ##########
FROM node:22-alpine AS build
WORKDIR /app

# Don't download a MongoDB binary for the test-only in-memory server during image builds
ENV MONGOMS_DISABLE_POSTINSTALL=1

COPY backend/package.json backend/package-lock.json ./backend/
RUN cd backend && npm ci

COPY backend/ ./backend/
# Shared polar data + types used by the default-polar seed script
COPY src/data/ ./src/data/
COPY src/types/ ./src/types/

RUN cd backend \
  && npm run build \
  && npm run build:seed \
  && npm prune --omit=dev

########## runtime stage ##########
FROM node:22-alpine AS runtime
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app

RUN apk add --no-cache tini

COPY --from=build --chown=node:node /app/backend/package.json ./package.json
COPY --from=build --chown=node:node /app/backend/node_modules ./node_modules
COPY --from=build --chown=node:node /app/backend/dist ./dist
COPY --from=build --chown=node:node /app/backend/dist-seed ./dist-seed

# Run as the unprivileged "node" user
USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/api/health >/dev/null || exit 1

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "dist/index.js"]
