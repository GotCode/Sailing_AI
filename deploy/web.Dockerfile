# syntax=docker/dockerfile:1
#
# Sailing AI web front-end (Expo web export served by nginx).
# Build from the REPOSITORY ROOT:
#   docker build -f deploy/web.Dockerfile \
#     --build-arg EXPO_PUBLIC_GOOGLE_MAPS_API_KEY=... -t sailing-ai-web .

########## build stage ##########
FROM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
# npm workspace: npm ci needs each workspace's package.json
COPY packages/shared/package.json ./packages/shared/
RUN npm ci --legacy-peer-deps

COPY . .

# Public, build-time configuration (inlined into the JS bundle - never put secrets here).
# The web key must be restricted by HTTP referrer in Google Cloud Console.
ARG EXPO_PUBLIC_API_URL=/api
ARG EXPO_PUBLIC_DEMO_MODE=false
ARG EXPO_PUBLIC_GOOGLE_MAPS_API_KEY=
ARG EXPO_PUBLIC_GOOGLE_MAPS_MAP_ID=
ARG EXPO_PUBLIC_DEFAULT_MAP_TYPE=hybrid
ENV EXPO_PUBLIC_API_URL=$EXPO_PUBLIC_API_URL \
    EXPO_PUBLIC_DEMO_MODE=$EXPO_PUBLIC_DEMO_MODE \
    EXPO_PUBLIC_GOOGLE_MAPS_API_KEY=$EXPO_PUBLIC_GOOGLE_MAPS_API_KEY \
    EXPO_PUBLIC_GOOGLE_MAPS_MAP_ID=$EXPO_PUBLIC_GOOGLE_MAPS_MAP_ID \
    EXPO_PUBLIC_DEFAULT_MAP_TYPE=$EXPO_PUBLIC_DEFAULT_MAP_TYPE

RUN npx expo export --platform web --output-dir dist-web

########## runtime stage ##########
FROM nginx:1.27-alpine AS runtime
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist-web /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1/ >/dev/null || exit 1
