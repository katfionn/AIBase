#!/bin/sh
set -eu

# AIbase 容器内置 docker-entrypoint.sh 会在启动时自动修正 ./data 权限并降权为 node (UID 1000) 运行；
# 此处仍提前创建目录并赋权，确保在任何 1Panel v1/v2 宿主机环境均可直接写入。
mkdir -p ./data
chown -R 1000:1000 ./data 2>/dev/null || true
chmod 755 ./data 2>/dev/null || true
