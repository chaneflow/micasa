# Stage 1: Build Vue 3 + Naive UI admin static assets on native build platform
FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS admin-builder
WORKDIR /build/admin
COPY admin/package.json admin/package-lock.json* ./
RUN npm ci
COPY admin/ ./
RUN npm run build

# Stage 2: Runtime server (Debian slim for prebuilt better-sqlite3 & sharp)
FROM node:22-bookworm-slim AS runtime
WORKDIR /app

LABEL org.opencontainers.image.title="Mi Casa" \
      org.opencontainers.image.description="欢迎来到我家 · Mi Casa 自托管家庭聚会点菜与待客系统" \
      org.opencontainers.image.source="https://github.com/chaneflow/micasa" \
      org.opencontainers.image.licenses="MIT"

ENV NODE_ENV=production
ENV TZ=Asia/Shanghai
ENV PORT=7002
ENV DATA_DIR=/app/data
ENV TRUST_PROXY=1

COPY server/package.json server/package-lock.json* ./server/
RUN cd server && npm ci --omit=dev

COPY server/ ./server/
COPY --from=admin-builder /build/admin/dist ./admin/dist

RUN mkdir -p /app/data/uploads

EXPOSE 7002

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 7002) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server/src/index.js"]
