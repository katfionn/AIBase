# =========================================================================
# AIbase 前后端一体生产容器（Node 22 Alpine 多阶段构建）
# =========================================================================

# Stage 1: 构建前端生产静态资源 (dist/)
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* bun.lock* ./
RUN npm install --no-audit --no-fund

COPY . .
RUN npm run build

# Stage 2: 精简生产运行镜像（Express + dist/ + 持久化数据卷）
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV DATA_DIR=/app/data

# 仅安装后端运行所需依赖
COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund

# 复制编译产物与服务端运行文件
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/src/app/data/seedDatabase.ts ./src/app/data/seedDatabase.ts
COPY --from=builder /app/src/app/types/platform.ts ./src/app/types/platform.ts

# 创建非 root 运行用户与持久化目录
RUN mkdir -p /app/data && chown -R node:node /app
USER node

EXPOSE 3000
VOLUME ["/app/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "server.ts"]
