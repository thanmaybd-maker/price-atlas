FROM node:24-bookworm-slim
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@11.19.0 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
ARG APP_MODE=live
ENV NEXT_TELEMETRY_DISABLED=1 APP_MODE=${APP_MODE} PORT=3000 ATLAS_DB_PATH=/app/data/atlas.sqlite
RUN pnpm build && mkdir -p /app/data && chown -R node:node /app
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["sh","-c","node node_modules/next/dist/bin/next start apps/web --hostname 0.0.0.0 --port ${PORT:-3000}"]
