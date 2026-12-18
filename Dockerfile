ARG BUILDER_IMAGE_NAME=node:22-alpine
FROM ${BUILDER_IMAGE_NAME} AS builder

# Must be entire project because `prepare` script is run during dependency installation and requires all files.
WORKDIR /app

COPY src/ ./src/
COPY package.json package-lock.json tsconfig.json vite.config.ts vitest.config.ts ./

RUN --mount=type=cache,target=/root/.npm npm ci

RUN npm run build

# Production dependencies are installed in a separate stage so the release image never needs npm.
FROM node:22-alpine AS prod-deps

WORKDIR /app

COPY package.json package-lock.json ./

RUN --mount=type=cache,target=/root/.npm npm ci --ignore-scripts --omit=dev

FROM node:22-alpine AS release

# Upgrade all OS packages to pick up security fixes not yet in the base image (e.g. zlib).
# Remove the npm CLI bundled with the base image: the server runs with `node` only, and npm's own
# dependencies are a recurring source of CVEs in image scans.
RUN apk upgrade --no-cache \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

COPY --from=builder /app/dist /app/dist
COPY skills/ /app/skills/
COPY --from=prod-deps /app/package.json /app/package.json
COPY --from=prod-deps /app/package-lock.json /app/package-lock.json
COPY --from=prod-deps /app/node_modules /app/node_modules

ENV NODE_ENV=production

WORKDIR /app

LABEL org.opencontainers.image.source="https://github.com/SmartBear/smartbear-mcp"
LABEL org.opencontainers.image.description="SmartBear's official MCP Server"
LABEL org.opencontainers.image.licenses=MIT

ENTRYPOINT ["node", "dist/index.js"]
