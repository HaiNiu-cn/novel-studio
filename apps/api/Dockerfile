FROM node:20-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /workspace
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @novel-studio/api db:generate \
    && CLIENT_DIR="$(find /workspace -type d -path '*/.prisma/client' -print -quit)" \
    && test -n "$CLIENT_DIR" \
    && mkdir -p /workspace/generated-prisma \
    && cp -a "$CLIENT_DIR" /workspace/generated-prisma/client
RUN pnpm --filter @novel-studio/api build

FROM node:20-bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
WORKDIR /app
COPY apps/api/package.json ./package.json
RUN npm install --omit=dev \
    && npm install --no-save prisma@6.19.3 @prisma/client@6.19.3 \
    && npm cache clean --force
COPY --from=build /workspace/apps/api/dist ./dist
COPY --from=build /workspace/database ./database
COPY --from=build /workspace/generated-prisma/client ./node_modules/.prisma/client
RUN groupadd --system --gid 10001 app \
    && useradd --system --uid 10001 --gid app --create-home app \
    && chown -R app:app /app
USER app
EXPOSE 4000
CMD ["sh", "-c", "npx prisma migrate deploy --schema ./database/schema.prisma && node ./dist/main.js"]
