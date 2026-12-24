FROM node:20-bookworm-slim AS build
WORKDIR /workspace
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @novel-studio/api db:generate
RUN pnpm --filter @novel-studio/api build

FROM node:20-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY apps/api/package.json ./package.json
RUN npm install --omit=dev --ignore-scripts \
    && npm install --no-save --ignore-scripts prisma@6.3.1 \
    && npm cache clean --force
COPY --from=build /workspace/apps/api/dist ./dist
COPY --from=build /workspace/database ./database
COPY --from=build /workspace/node_modules/.prisma ./node_modules/.prisma
RUN groupadd --system --gid 10001 app \
    && useradd --system --uid 10001 --gid app --create-home app \
    && chown -R app:app /app
USER app
EXPOSE 4000
CMD ["sh", "-c", "npx prisma migrate deploy --schema ./database/schema.prisma && node ./dist/main.js"]
