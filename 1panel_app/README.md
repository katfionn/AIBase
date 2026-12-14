# AIbase 1Panel 应用商店部署包（支持 1Panel v1 & v2）

本目录严格遵循 1Panel 应用商店本地应用规范组织，且已配置在 `.github/workflows/build-and-release.yml` 与 `.dockerignore` 中**不参与生产镜像与 GitHub Actions 打包**。

## 目录结构与版本管理约定

```text
1panel_app/
├── v1/                  # 适配 1Panel v1 面板规范
│   ├── data.yml         # v1 应用元数据
│   ├── logo.png         # 180×180 应用图标
│   ├── README.md        # 中文应用说明
│   └── v0.0.1/          # 版本目录（后续发版递增 v0.0.2 / v0.1.0 ...）
│       ├── data.yml
│       ├── docker-compose.yml
│       └── scripts/init.sh
└── v2/                  # 适配 1Panel v2 面板规范
    ├── data.yml         # v2 应用元数据（含多语言 description、architectures、memoryRequired）
    ├── logo.png         # 180×180 应用图标
    ├── README.md        # 中文应用说明
    ├── README_en.md     # 英文应用说明
    └── v0.0.1/          # 版本目录（后续发版同步递增 v*.*.*）
        ├── data.yml
        ├── docker-compose.yml
        └── scripts/init.sh
```

> 每次 AIbase 发版更新时，同步在 `1panel_app/v1/v*.*.*` 与 `1panel_app/v2/v*.*.*` 下新增对应版本目录，并更新其中的 `AIBASE_IMAGE` 默认标签即可在 1Panel 中直接识别升级。

---

## 服务器安装到 1Panel 本地应用商店

假设你的 1Panel 安装目录为默认的 `/opt/1panel`（若修改过安装目录请替换为实际路径）：

### 1Panel v1 面板安装命令

```bash
mkdir -p /opt/1panel/resource/apps/local/aibase
cp -rf ./1panel_app/v1/* /opt/1panel/resource/apps/local/aibase/
chmod +x /opt/1panel/resource/apps/local/aibase/v*/scripts/*.sh
```

### 1Panel v2 面板安装命令

```bash
mkdir -p /opt/1panel/resource/apps/local/aibase
cp -rf ./1panel_app/v2/* /opt/1panel/resource/apps/local/aibase/
chmod +x /opt/1panel/resource/apps/local/aibase/v*/scripts/*.sh
```

执行完成后，进入 1Panel 面板 → **应用商店** → 点击右上角 **更新应用列表** → 切换到 **本地应用** 即可看到 **AIbase** 并点击安装。

---

## 安装表单填写说明

1. **容器镜像地址 (`AIBASE_IMAGE`)**：填写你推送到 GitHub Container Registry 的镜像地址（例如 `ghcr.io/<你的GitHub用户名>/<仓库名>:main` 或具体版本标签 `v0.0.1`）；若已在服务器本地 `docker build -t aibase-platform:v0.0.1 .` 构建，可直接填 `aibase-platform:v0.0.1`。
2. **最简开箱即用**：其他数据库与向量库保持默认（`sqlite` + `local`），1Panel 会自动为你生成随机 `AIBASE_MASTER_KEY`，点确定即可一键拉起。
3. **复用 1Panel 已安装的数据库容器**：本模板默认接入 `1panel-network`，若你已在 1Panel 安装了 MySQL / PostgreSQL / MongoDB / Redis，只需在对应连接串中填入容器名（例如 `mysql://aibase:密码@1Panel-mysql-xxxx:3306/aibase`）即可内网直连，无需暴露数据库公网端口。
4. **外网访问方式（重要）**：1Panel 默认不勾选“端口外部访问”（容器端口仅监听 `127.0.0.1`）。若需通过 `http://服务器IP:端口` 直接打开页面，请在安装弹窗的高级设置中勾选 **端口外部访问** 并在云服务器安全组与防火墙放行该端口；生产环境更推荐在 1Panel **网站** 中创建 OpenResty 反向代理指向已安装的 AIbase 应用并配置 HTTPS。
