# AIbase 分阶段超详细任务台账 (Task Ledger)

> 本台账遵循 `superpowers:writing-plans` 规范维护。每条任务明确**目标、涉及文件、核心接口/数据契约、边界条件、验收标准**，支持跨多轮分步实施与逐项核销。

---

## Phase 0：生产形态 vs 根目录 `/demo/` 纯静态形态彻底解耦重构（已完成）

**总目标**：
1. 生产形态（`server.ts` + `src/server/` + `dist/` + `Dockerfile` + `.github/workflows/build-and-release.yml`）100% 真实无掺假：零模拟回包、零演示假节点、AES-256-GCM 凭据加密、管理接口强制会话鉴权与首次管理员认领、真实上游 LLM / DAG 工作流 / 管道流 / 告警 Webhook / SSH 训练与批量评测。
2. 独立 Demo 形态（根目录 `/demo/`）：由共享 `src/app/` 经 `vite.demo.config.ts` (`npm run build:demo`) 产出纯静态独立目录，不进生产 GitHub Actions 与 Docker 镜像，零依赖生产后端；内置丰富示例数据，支持 **IndexedDB + 本地目录持久化（File System Access API）**，并内置**浏览器本地 `/v1/*` 开放 API 引擎**支持本地真实测试调用。

- **Task D1**：`[x]` 生产空库初始化（`src/app/data/productionBootstrap.ts`）、服务端 AES-256-GCM 加密与持久化会话（`src/server/cryptoStore.ts`）、真实上游/工作流/管道/Webhook/SSH训练执行引擎（`src/server/prodEngines.ts`）。
- **Task D2**：`[x]` 生产后端 `server.ts` 与 `src/server/linuxOps.ts` 彻底剔除演示沙盒与模拟兜底，全面加装管理员会话鉴权、首次认领接口与完整真实路由。
- **Task D3**：`[x]` 实现 Demo 本地目录存储适配器（`src/app/services/localDirStorage.ts`）与浏览器本地开放 API 网关引擎（`src/app/services/demoLocalApiEngine.ts` + `window.fetch` `/v1/*` 桥接）。
- **Task D4**：`[x]` 重构 `dataAdapter.ts`、`platformStore.tsx`、`AuthGateModal.tsx`、`SystemSettingsView.tsx`、`ApiPlaygroundModal.tsx` 与 `App.tsx`，清晰分流 `production` vs `demo`，支持首次管理员认领、Demo 本地目录绑定与本地 API 实测。
- **Task D5**：`[x]` 新建 `vite.demo.config.ts` 产出根目录 `/demo/` 独立静态站，更新 `package.json`、`.dockerignore`、`Dockerfile`、`.env.example` 与 `.github/workflows/build-and-release.yml`（排除 `demo/**`，仅发布生产形态）。
- **Task D6**：`[x]` 补全双模式单元测试、生产真实 API 鉴权/无模拟报错实测、`playwright-cli` 双端（`/` 生产态 + `/demo/` 零后端静态态）视觉与 User Journey 验收。

---

## Phase 1：模型管理模块全面重构（已完成）

**总目标**：
1. 彻底改变将 7 个重功能塞进单个「AI 模型」菜单的拥挤结构，拆分为 5 个职责清晰的独立二级菜单：`模型与渠道`、`算力节点`、`模型训练`、`模型部署`、`模型评测`。
2. 打通**云端 Linux GPU 服务器从零上线推理服务**的真实端到端工程闭环：`服务器接入（SSH 直连 / Agent 脚本）→ 硬件/CUDA/Docker/磁盘/缓存权重体检 → 一键环境初始化 → 显存/磁盘/端口前置硬校验 → 国内加速权重拉取（ModelScope/HF-Mirror/HF/本地路径）→ Docker GPU 或裸机 Conda/Systemd 启动（单机/多机 Ray）→ 6 阶段可观测流水线 → Day-2 运维（实时日志/健康探针/启停/重启/卸载与网关渠道同步）→ 统一网关与推理实测`。

---

### Task M1：数据模型升级与历史快照兼容迁移
- **状态**：`[x] 已完成`
- **涉及文件**：
  - `src/app/types/platform.ts`
  - `src/app/data/seedDatabase.ts`
  - `src/app/utils/hydrateDb.ts`
- **接口与契约**：
  - `ComputeNode` 扩展：`sshUser`、`connectionMode: 'ssh' | 'agent'`、`sshAuthType`、`sshCredentialMasked`、`hasSshCredential`、`isDemoNode`、`osVersion`、`driverVersion`、`cudaVersion`、`dockerVersion`、`diskTotalGb`、`diskFreeGb`、`modelCacheDir`、`cachedModels[]`、`gpuCards[]`、`envChecks`、`status` 新增 `'unverified'`、`runtime` 新增 `'Linux Bare-Metal (Conda/Systemd)'`。
  - `ModelDeployment` 扩展：`engine` 新增 `'Ollama'`、`deployMode: 'docker_gpu' | 'bare_metal_systemd'`、`modelSource`、`modelSourceRepo`、`modelParamBillions`、`estimatedVramGb`、`estimatedDiskGb`、`gpuIndices[]`、`containerName`、`autoMountGateway`、`hasServiceApiKey`、`serviceApiKeyMasked`、`generatedCommand`、`deployStages[]`、`runtimeLogs[]`、`lastError`、`status` 新增 `'failed'`。
- **验收标准**：旧版 `data/aibase-db.json` 加载时由 `hydratePlatformDatabase()` 无损补全全部新字段，不发生 `undefined` 崩溃。

---

### Task M2：纯函数显存/磁盘预估、前置体检与防注入脚本生成器
- **状态**：`[x] 已完成`
- **涉及文件**：
  - `src/app/utils/deploymentPlanner.ts`
  - `src/app/utils/platformLogic.test.ts`（单测补充中）
- **核心函数**：
  - `inferModelParamBillions(modelIdOrRepo)`
  - `estimateModelResources({ paramBillions, quantization, maxModelLen, tensorParallel, pipelineParallel, gpuMemoryUtil })`
  - `validateSafeRepoOrPath(source, value)` / `validateSafeAlias(alias)` / `shellQuote(raw)`
  - `validateDeploymentPreflight({ deployment, headNode, workerNodes, existingDeployments })`
  - `buildLinuxDeploymentScript(...)`
- **边界条件**：
  - 未体检或离线节点必须触发 `blocker`；
  - 显存总预算超出所选 GPU 卡总显存必须触发 `blocker` 并给出量化/扩卡建议；
  - 同节点运行中/部署中服务端口冲突必须触发 `blocker`；
  - 权重仓库名/本地路径含 `; | & \` $ ..` 等 shell 注入字符必须拒绝；
  - 支持 ModelScope、HF-Mirror、HuggingFace、本地路径、训练 Checkpoint 与 Docker GPU / 裸机 Conda/Systemd / Ollama / SGLang / vLLM / Multi-Node Ray。

---

### Task M3：真实 Linux SSH2 运维与 Agent 心跳后端引擎
- **状态**：`[x] 已完成`
- **涉及文件**：
  - `src/server/linuxOps.ts`
  - `server.ts`
  - `src/app/services/dataAdapter.ts`
- **核心 API 路由**：
  - `POST /api/compute-nodes/:id/credentials`（SSH 私钥/密码独立存入 `data/aibase-secrets.json`）
  - `POST /api/compute-nodes/:id/inspect`（真实节点走 `ssh2` 执行 `nvidia-smi` + `df` + `docker` + 权重目录扫描；`isDemoNode` 明确标记演示沙箱；`agent` 模式核验心跳）
  - `POST /api/compute-nodes/:id/bootstrap`（生成完整驱动/Docker/CUDA/镜像源初始化脚本，可选 SSH 远程执行）
  - `GET /api/compute-nodes/:id/agent-script`（签发独立 Agent Token 并生成一键 `curl | bash` 安装脚本）
  - `POST /api/compute-nodes/:id/heartbeat`（Bearer 恒定时间校验接收远端 Linux 上报显卡/磁盘/缓存权重）
  - `POST /api/deployments/preflight`（服务端强制二次校验，防止绕过前端直接部署）
  - `POST /api/deployments/:id/deploy`（执行 6 阶段可观测流水线 + 自动挂载统一网关渠道与模型）
  - `POST /api/deployments/:id/action`（`start`/`stop`/`restart`/`health`/`logs`/`undeploy`，同步网关渠道启停/删除）
  - `POST /api/deployments/:id/invoke`（真实节点转发至 `http://<host>:<port>/v1/chat/completions`，并写入任务中心与安全规则审计）

---

### Task M4：独立「算力节点」页面重构
- **状态**：`[x] 已完成`
- **涉及文件**：`src/app/components/models/ComputeNodesPanel.tsx`
- **核心能力**：
  - 顶部 KPI 概览（在线节点、空闲 GPU、剩余显存、权重盘余量）+ 筛选搜索 + `接入 Linux GPU 服务器`；
  - 接入抽屉支持双模式：**SSH 直连托管**（IP、端口、用户名、私钥/密码服务端隔离保存、保存后自动触发远程体检）与 **Agent 脚本接入**（无公网 SSH 端口场景一键复制 `curl | bash`）；
  - 节点详情抽屉 3 个 Tab：`显卡与环境体检`（8 项状态核查 + 逐卡显存/温度/利用率网格 + 本机已缓存权重一键跳转部署）、`一键环境初始化`（复制或 SSH 远程执行）、`Agent 一键接入`；
  - 支持 `onQuickDeployFromNode({ nodeId, localModelPath, modelName })` 无缝跳转「模型部署」页并自动预填。

---

### Task M5：独立「模型部署」端到端向导与 Day-2 运维页面重构
- **状态**：`[x] 已完成`
- **涉及文件**：`src/app/components/models/ModelDeploymentsPanel.tsx`
- **核心能力**：
  1. 独立全屏卡片容器与 KPI 顶栏（部署服务数、运行中、多机并行、已挂载网关）+ 状态筛选 + `新建模型部署` + `管理算力节点` 快捷跳转；
  2. **四步式部署向导抽屉**：
     - Step 1：选择目标 Linux 节点（展示在线/体检状态；无可用节点时内联一键跳转「算力节点」）+ 逐卡勾选 GPU（自动同步 `tensorParallel`）+ 单机/多机 Ray Worker 选择；
     - Step 2：模型来源（ModelScope / HF-Mirror / HuggingFace / 本地路径 / 训练产出）+ 自动展示所选节点已缓存权重一键点选 + 参数规模自动推断 + 可选 HF Token（服务端隔离）；
     - Step 3：推理引擎（vLLM / SGLang / Ollama / TensorRT-LLM / TGI）+ 运行模式（Docker GPU 容器 / 裸机 Conda/Systemd）+ 量化/上下文/显存比例/端口/推理服务 API Key/自动挂载网关开关；
     - Step 4：实时显存与磁盘预算面板 + `validateDeploymentPreflight` 实时体检清单（有 `blocker` 时禁止提交并明确标红原因）+ `buildLinuxDeploymentScript` 完整 Bash 部署脚本预览与一键复制；
  3. **6 阶段部署流水线与 Day-2 运维抽屉**：
     - Tab 1：6 阶段执行轨迹（阶段状态、耗时、命令、标准输出、错误堆栈）+ 一键重试部署；
     - Tab 2：实时容器日志（支持点击刷新拉取最新日志）+ 健康探针 + 重启/启停/卸载 + OpenAI 兼容 cURL 与 Python SDK 接入代码；
  4. **在线推理实测弹窗**：调用 `/api/deployments/:id/invoke` 返回真实输出、TTFT、总耗时、Token 用量与任务号。

---

### Task M6：拆分「模型管理」5 个独立子菜单并独立化其余 3 页
- **状态**：`[x] 已完成`
- **涉及文件**：
  - `src/app/App.tsx`
  - `src/app/views/ModelManagementView.tsx`
  - `src/app/components/models/ModelTrainingPanel.tsx`
  - `src/app/components/models/ModelEvaluationPanel.tsx`
- **子菜单与路由映射**：
  - `model-registry` → **模型与渠道**（专注 `可用模型` / `模型配置` / `供应商渠道` 3 个 Tab，移除原塞入的 4 个重 Tab）
  - `model-nodes` → **算力节点**（`ComputeNodesPanel`）
  - `model-training` → **模型训练**（`ModelTrainingPanel` 独立页面顶栏 + 产出模型一键跳转「模型部署」）
  - `model-deployments` → **模型部署**（`ModelDeploymentsPanel` 接收来自算力节点/训练任务的 `prefill` 参数）
  - `model-evaluations` → **模型评测**（`ModelEvaluationPanel` 独立页面顶栏）

---

### Task M7：单元测试 + 真实 API 联调 + 浏览器视觉与 User Journey Map 全链路排查
- **状态**：`[x] 已完成`
- **验收步骤（遵循 `superpowers:verification-before-completion`）**：
  1. `src/app/utils/platformLogic.test.ts` 补齐 `deploymentPlanner` 与 `parseLinuxInspectOutput` 单元测试，执行 `npx --yes tsx --test src/app/utils/platformLogic.test.ts` 全部通过；
  2. `compile_applet` 与 `lint_applet` 联合通过，0 错误；
  3. 重启服务并对 `/api/compute-nodes/*`、`/api/deployments/*` 执行真实 HTTP 联调（含错误鉴权 401、显存 OOM 拦截、端口冲突拦截、6 阶段部署、日志/健康探针/停止/卸载与渠道联动）；
  4. 使用 `playwright-cli` (`1440×900`) 逐一巡检 5 个独立菜单、接入/体检抽屉、部署向导与流水线抽屉，完成 `USER_JOURNEY_AUDIT.md` 全流程排查并修复发现的所有代码/非代码体验缺陷后二次验证。

---

## 后续阶段规划（等待 Phase 1 验收后按用户指令逐一展开）

- **Phase 2：AI 能力中心 & 规则管理**（安全护栏规则真实拦截联调、多模态能力参数树完整性、预设模板与能力引用闭环）
- **Phase 3：应用管理 & 任务管理**（应用配置字段与图标完整度、真实端到端调试调用、任务日志详情与失败重试闭环）
- **Phase 4：业务管理 & 数据管理 & 数据报表**（真实业务线 API Token 网关调用测试、知识库分段检索与数据集样本流转、成本报表数据口径一致）
