# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS base
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund

FROM base AS build
COPY bundle.mjs runtime.js ./
COPY src ./src
COPY web ./web
RUN mkdir worker && npm run build
COPY local.mjs ./
COPY drizzle ./drizzle
COPY tests ./tests
COPY server ./server
RUN npm test && node tests/volume.mjs

FROM build AS deps
RUN npm prune --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:24-bookworm-slim AS service
WORKDIR /app
ENV NODE_ENV=production PORT=10000
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/package.json ./
COPY --from=build /app/worker ./worker
COPY --from=build /app/server ./server
COPY --from=build /app/drizzle ./drizzle
USER node
EXPOSE 10000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 CMD ["node","-e","fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node","server/index.mjs"]
