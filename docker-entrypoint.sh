#!/bin/sh
set -eu

DATA_DIR="${DATA_DIR:-/app/data}"
mkdir -p "$DATA_DIR"

# 在 Docker / 1Panel 挂载宿主机 ./data:/app/data 时，宿主机目录往往默认为 root:root (755)。
# 若容器以 root 启动，先自动修正 DATA_DIR 属主为 node (UID 1000)，再通过 su-exec 降权为非 root 运行进程；
# 若容器本身已由外部指定非 root UID 运行，则直接启动应用。
if [ "$(id -u)" = "0" ]; then
  chown -R node:node "$DATA_DIR" 2>/dev/null || true
  exec su-exec node "$@"
fi

exec "$@"
