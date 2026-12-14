# AIbase — 企业级 AI 能力统筹平台

AIbase 是一套面向企业的 AI 能力统筹与运维平台，统一收敛**业务线授权与开放 API 网关、应用编排（简单应用 / DAG 工作流 / 管道流 / 对话型）、AI 能力中心（文本 / 生图 / 音频 / 视频 / 预设 / 安全规则）、知识库 RAG 与数据集、模型与云端 Linux GPU 算力全生命周期管理（模型与渠道 / 算力节点 / 模型训练 / 模型部署 / 模型评测）以及数据报表**。

---

## 一、双部署形态架构（严格隔离、功能同步）

仓库内置两套完全解耦的交付形态，共享同一套 `src/app/` 业务界面代码，确保后续功能迭代双端同步演进：

| 对比维度 | 生产全栈形态（Production） | 独立静态 Demo 形态（`/demo/`） |
|---|---|---|
| **定位与用途** | 企业真实服务器 / Docker / K8s 生产部署 | 产品演示、功能评审、AI Studio 预览、纯本地体验 |
| **后端依赖** | 完整 Express 服务端 (`server.ts` + `src/server/`) | **零后端依赖**，纯静态 HTML/JS/CSS 托管于 `/demo/` |
| **CI/CD 与容器** | **唯一进入 `.github/workflows/` 与 `Dockerfile` 的发布目标** | 严格排除在生产 Docker 镜像与 CI 构建之外 (`paths-ignore: demo/**`) |
| **数据与真实性** | 零模拟兜底、零演示假数据；支持 SQLite / PG / MySQL / MongoDB + 向量库 + Redis | 内置丰富示例数据；支持浏览器 IndexedDB 与**本机目录持久化** (`aibase-demo-db.json`) |
| **开放 API (`/v1/*`)** | 服务端真实鉴权、安全规则拦截、RAG 检索与上游模型转发 | 浏览器内本地开放 API 引擎（支持页面联调台与 `window.aibaseLocalApi.request`） |
| **模型部署 / 节点 / 训练** | 真实 Linux SSH2 运维、Agent 心跳、vLLM/SGLang/Ollama 启动与 LLaMA-Factory 训练 | 浏览器本地沙箱演练 |

---

## 二、可插拔多引擎数据库与向量存储架构

AIbase 生产服务端将持久化按**服务域解耦**，每个服务域均可独立选择数据库引擎，并同时支持**跟随本地一键部署（默认）**与**连接企业已有外部数据库**：

| 服务域 | 默认引擎（零配置开箱即用） | 可选多引擎 | 本地伴随部署 (`local`) | 连接外部已有库 (`external`) |
|---|---|---|---|---|
| **1. 主业务与配置库**（19 张实体表） | **SQLite**（Node 22 原生内置，零依赖） | `sqlite` / `postgres` / `mysql` / `mongodb` | `--profile postgres` / `pgvector` / `mysql` / `mongo` | 填入云 RDS / PolarDB / Atlas 连接串并开启 SSL |
| **2. 审计与任务日志库**（4 张高频表） | **跟随主业务库** (`follow_biz`) | `follow_biz` / `sqlite` / `postgres` / `mysql` / `mongodb` | 默认与主库同库分表 | 可独立拆库到专用 PG / MySQL / MongoDB 读写分离 |
| **3. 知识库向量检索库**（RAG） | **本地向量索引** (`local`) | `local` / `pgvector` / `qdrant` / `milvus` | `--profile pgvector` / `qdrant` / `milvus` | 填入 Qdrant Cloud / Zilliz / 外部 pgvector 地址与密钥 |
| **4. 会话与限流缓存** | **本地加密会话** (`local`) | `local` / `redis` | `--profile redis` | 填入外部托管 Redis 连接串（多副本扩容推荐） |

### 自动建表与数据库迁移机制

1. **自动幂等建表（默认开启：`AIBASE_DB_AUTO_MIGRATE=true`）**：
   - 服务首次启动连接目标数据库后，自动按所选引擎创建 19 张业务表 + 4 张日志表 + `aibase_schema_migrations` 迁移记录表 + `aibase_meta_kv` 元数据表及核心索引（MongoDB 自动建集合与唯一索引，Qdrant/Milvus 自动建 Collection，pgvector 自动执行 `CREATE EXTENSION IF NOT EXISTS vector`）。
   - 若检测到旧版 `data/aibase-prod-db.json`，会自动迁移入库并备份原文件为 `.migrated.bak`。
2. **DBA 预审与手工建表模式（`AIBASE_DB_AUTO_MIGRATE=false`）**：
   - 如生产数据库账号不允许应用持有 DDL 权限，可关闭自动建表，直接使用仓库内置的标准建表脚本提前初始化：
     - PostgreSQL / pgvector：`deploy/sql/postgres.sql`
     - MySQL 8 / MariaDB：`deploy/sql/mysql.sql`

---

## 三、生产环境快速部署（Docker Compose）

### 1. 准备环境变量文件

```bash
cp deploy/.env.production.example .env.production
# 生成随机主加密密钥并填入 AIBASE_MASTER_KEY
openssl rand -hex 32
```

### 2. 按需选择部署组合一键启动

```bash
# 方案 A（默认最轻量）：内置 SQLite + 本地向量索引 + 本地加密会话（单容器开箱即用）
docker compose --env-file .env.production up -d

# 方案 B（推荐中小型生产）：本地 PostgreSQL(含 pgvector 业务+向量二合一) + Redis
docker compose --env-file .env.production --profile pgvector --profile redis up -d

# 方案 C（MySQL 生态）：本地 MySQL 8 + Qdrant 向量库 + Redis
docker compose --env-file .env.production --profile mysql --profile qdrant --profile redis up -d

# 方案 D（文档库生态）：本地 MongoDB 7 + Milvus 向量库
docker compose --env-file .env.production --profile mongo --profile milvus up -d

# 方案 E（连接企业已有外部云数据库 / RDS / Qdrant Cloud / 云 Redis）：
# 在 .env.production 中将对应 *_MODE 设为 external 并填入连接串，直接启动主容器即可（无需加任何 profile）
docker compose --env-file .env.production up -d
```

启动完成后访问 `http://<服务器IP>:3000`，首次打开将自动进入**一次性超级管理员初始化页面**，设定管理员邮箱与密码后即自动锁定并进入控制台。

---

## 四、环境变量完整说明

> **注意**：在 AI Studio 预览中默认运行纯静态 Demo，**无需填写任何环境变量**；以下变量仅在真实服务器部署生产版时按需配置（完整模板见 `deploy/.env.production.example`）。

| 变量名 | 是否必填 | 默认值 | 作用说明 |
|---|---|---|---|
| `PORT` | 否 | `3000` | 生产服务监听端口 |
| `DATA_DIR` | 否 | `./data`（容器内 `/app/data`） | 服务端持久化卷目录，用于保存本地加密凭据文件、内置 SQLite 数据文件与自动生成的本地主密钥 |
| `AIBASE_MASTER_KEY` | 强烈建议（生产） | 留空自动生成 `DATA_DIR/.master.key` | **主加密密钥**（建议 32 位以上随机字符）。服务端使用该密钥通过 AES-256-GCM 静态加密所有模型渠道 API Key、Linux 服务器 SSH 私钥/密码、管理员密码哈希与会话表；容器重建或多实例部署时固定该值可确保历史密文稳定解密 |
| `ADMIN_BOOTSTRAP_PASSCODE` | 否 | 留空（推荐） | 可选的首次部署引导口令。留空时，首次访问生产页面会弹出一次性「初始化超级管理员」表单由你直接设密；仅在需要通过运维脚本预设固定初始化口令时填写 |
| `AIBASE_DB_AUTO_MIGRATE` | 否 | `true` | 启动时是否自动幂等建表与建索引；由 DBA 预建表时设为 `false` |
| `AIBASE_BIZ_DB_TYPE` | 否 | `sqlite` | 主业务库引擎：`sqlite` \| `postgres` \| `mysql` \| `mongodb` |
| `AIBASE_BIZ_DB_MODE` | 否 | `local` | 主业务库模式：`local`（本地/Compose 部署）\| `external`（外部已有库） |
| `AIBASE_BIZ_DB_URL` | 仅非 SQLite 时必填 | 空 | 主业务库连接串（`postgresql://...` / `mysql://...` / `mongodb://...`） |
| `AIBASE_LOG_DB_TYPE` | 否 | `follow_biz` | 日志与审计库引擎：`follow_biz`（同主库）或独立指定 `postgres` / `mysql` / `mongodb` / `sqlite` |
| `AIBASE_LOG_DB_URL` | 仅独立日志库时必填 | 空 | 独立日志库连接串 |
| `AIBASE_VECTOR_DB_TYPE` | 否 | `local` | 知识库向量引擎：`local` \| `pgvector` \| `qdrant` \| `milvus` |
| `AIBASE_VECTOR_DB_URL` | 仅非 local 时必填 | 空 | 向量库连接地址（pgvector 连接串或 Qdrant/Milvus HTTP 地址） |
| `AIBASE_VECTOR_DB_API_KEY` | 外部鉴权时填写 | 空 | 外部 Qdrant Cloud / Zilliz Cloud 鉴权密钥 |
| `AIBASE_CACHE_TYPE` | 否 | `local` | 会话与缓存引擎：`local` \| `redis` |
| `AIBASE_REDIS_URL` | 仅 Redis 时必填 | 空 | Redis 连接串（`redis://...` / `rediss://...`） |

---

## 五、本地开发、构建与独立 Demo 说明

```bash
# 安装依赖
npm install

# 1. 启动纯前端 Demo 预览（端口 3000，零后端，AI Studio 默认使用此命令）
npm run dev

# 2. 启动完整生产全栈本地调试（Express + SQLite/外部库 + 真实 API）
npm run dev:prod

# 3. 同步构建生产版（dist/）与独立静态 Demo（demo/）
npm run build:all

# 4. 仅构建生产前端产物（GitHub Actions 与 Dockerfile 执行）
npm run build

# 5. 仅更新根目录独立静态 Demo（demo/）
npm run build:demo

# 6. 类型检查与单元测试
npm run lint
npm test
```

### 独立运行 `/demo/` 静态演示包

```bash
npx serve demo
# 或
python3 -m http.server 8080 --directory demo
```

---

## 六、1Panel 应用商店部署（支持 1Panel v1 & v2）

仓库根目录 `1panel_app/` 已按 1Panel 官方应用商店规范分别提供 `v1/` 与 `v2/` 两套本地应用包（当前版本 `v0.0.1`，不参与 GitHub Actions 与 Docker 打包）。详细安装与版本升级命令见 `1panel_app/README.md`。

---

## 七、GitHub Actions 自动化发布

仓库 `.github/workflows/build-and-release.yml` 仅针对**生产形态**触发（自动忽略 `demo/**`、`docs/**` 与 `1panel_app/**` 变更）：
1. 自动运行 TypeScript 类型检查 (`npm run lint`)、核心引擎与多库存储单元测试 (`npm test`) 以及生产前端打包 (`npm run build`)；
2. 基于根目录 `Dockerfile` 构建多阶段精简 Node 22 Alpine 镜像（严格排除 `/demo/`、`1panel_app/` 与测试模拟数据）并推送至 GitHub Container Registry (`ghcr.io/<owner>/<repo>`)。
