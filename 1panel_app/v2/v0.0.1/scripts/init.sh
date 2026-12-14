#!/usr/bin/env bash
set -euo pipefail

# AIbase 容器内以非 root 用户 node (UID 1000 / GID 1000) 运行，提前确保持久化挂载目录权限正确
mkdir -p ./data
chown -R 1000:1000 ./data
chmod 750 ./data
