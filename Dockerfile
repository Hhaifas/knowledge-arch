# Satu image untuk api, builder, dan studio (D-048).
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates \
  && rm -rf /var/lib/apt/lists/* && corepack enable
RUN mkdir -p /app /data/workspaces /data/sites && chown -R node:node /app /data
USER node
WORKDIR /app
COPY --chown=node:node . .
RUN pnpm install --frozen-lockfile
# Nilai build-time studio (rewrites, CSP, URL publik dibakar saat next build).
ARG API_ORIGIN=http://api:4000
ARG STUDIO_ORIGIN=http://localhost:3002
ARG NEXT_PUBLIC_PREVIEW_ORIGIN=http://127.0.0.1:3002
ARG NEXT_PUBLIC_READER_URL=http://localhost:8080/{id}
ARG NEXT_PUBLIC_PORTAL_URL=http://localhost:8080/
ENV API_ORIGIN=$API_ORIGIN STUDIO_ORIGIN=$STUDIO_ORIGIN \
  NEXT_PUBLIC_PREVIEW_ORIGIN=$NEXT_PUBLIC_PREVIEW_ORIGIN NEXT_PUBLIC_READER_URL=$NEXT_PUBLIC_READER_URL \
  NEXT_PUBLIC_PORTAL_URL=$NEXT_PUBLIC_PORTAL_URL NODE_OPTIONS=--max-old-space-size=3072
RUN pnpm --filter @knowledge-arch/studio build
ENV NODE_ENV=production NODE_OPTIONS=
WORKDIR /app/apps/api
CMD ["node", "--import", "tsx", "src/server.ts"]
