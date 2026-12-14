# =========================================================================
# AIbase 生产全栈容器（Node 22 Alpine 多阶段构建，严格不含 /demo 静态演示产物）
# =========================================================================

# Stage 1: 构建生产前端静态资源 (dist/)
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* bun.lock* ./
RUN npm install --no-audit --no-fund

COPY . .
RUN npm run build

# Stage 2: 精简生产运行镜像（Express + dist/ + 服务端加密存储与真实引擎）
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV DATA_DIR=/app/data

# 仅安装服务端运行所需依赖
COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund

# 复制生产前端编译产物与完整服务端运行代码（严禁复制 demo/ 或 seedDatabase.ts）
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/src/server ./src/server
COPY --from=builder /app/src/app/data/productionBootstrap.ts ./src/app/data/productionBootstrap.ts
COPY --from=builder /app/src/app/types ./src/app/types
COPY --from=builder /app/src/app/utils ./src/app/utils
COPY --from=builder /app/deploy/sql ./deploy/sql

# 创建非 root 运行用户与持久化数据卷目录
RUN mkdir -p /app/data && chown -R node:node /app
USER node

EXPOSE 3000
VOLUME ["/app/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "server.ts"]
