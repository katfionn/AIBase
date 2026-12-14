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

# 安装 su-exec 以在启动时自动修复宿主机挂载目录 ./data 权限并安全降权为非 root 用户 node 运行
RUN apk add --no-cache su-exec

# 复制生产前端编译产物与完整服务端运行代码（严禁复制 demo/ 或 seedDatabase.ts）
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/src/server ./src/server
COPY --from=builder /app/src/app/data/productionBootstrap.ts ./src/app/data/productionBootstrap.ts
COPY --from=builder /app/src/app/types ./src/app/types
COPY --from=builder /app/src/app/utils ./src/app/utils
COPY --from=builder /app/deploy/sql ./deploy/sql
COPY --from=builder /app/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

# 创建持久化数据卷目录并授权
RUN chmod +x /usr/local/bin/docker-entrypoint.sh && mkdir -p /app/data && chown -R node:node /app

EXPOSE 3000
VOLUME ["/app/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "server.ts"]
