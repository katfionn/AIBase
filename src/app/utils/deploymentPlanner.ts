import type {
  ComputeNode,
  DeployRuntimeMode,
  ModelDeployment,
  ModelSourceType,
} from '../types/platform';

export interface ResourceEstimate {
  weightGb: number;
  kvCacheGb: number;
  overheadGb: number;
  totalVramGb: number;
  perGpuVramGb: number;
  requiredDiskGb: number;
}

export interface PreflightCheckItem {
  key: string;
  label: string;
  ok: boolean;
  severity: 'blocker' | 'warning';
  detail: string;
}

export interface PreflightReport {
  passed: boolean;
  blockers: string[];
  warnings: string[];
  checks: PreflightCheckItem[];
  estimate: ResourceEstimate;
}

const BYTES_PER_PARAM: Record<ModelDeployment['quantization'], number> = {
  BF16: 2.0,
  FP16: 2.0,
  FP8: 1.05,
  'AWQ-INT4': 0.58,
};

export function inferModelParamBillions(modelIdOrRepo: string): number {
  const s = (modelIdOrRepo || '').toLowerCase();
  const match = s.match(/(\d+(?:\.\d+)?)\s*b(?:[^a-z0-9]|$)/i);
  if (match) {
    const val = Number(match[1]);
    if (val >= 0.5 && val <= 1000) return val;
  }
  if (s.includes('embedding') || s.includes('bge') || s.includes('rerank')) return 1.2;
  if (s.includes('mini')) return 7;
  return 14;
}

export function estimateModelResources(params: {
  paramBillions: number;
  quantization: ModelDeployment['quantization'];
  maxModelLen: number;
  tensorParallel: number;
  pipelineParallel: number;
  gpuMemoryUtil: number;
}): ResourceEstimate {
  const b = Math.max(0.5, Number(params.paramBillions) || 7);
  const bpp = BYTES_PER_PARAM[params.quantization] ?? 2.0;
  const weightGb = Number((b * bpp).toFixed(1));
  const ctxK = Math.max(1, (Number(params.maxModelLen) || 8192) / 1024);
  const kvCacheGb = Number((ctxK * b * 0.011).toFixed(1));
  const overheadGb = Number(Math.max(2.2, weightGb * 0.12).toFixed(1));
  const util = Math.min(0.95, Math.max(0.5, Number(params.gpuMemoryUtil) || 0.85));
  const totalVramGb = Number(((weightGb + kvCacheGb + overheadGb) / util).toFixed(1));
  const totalGpus = Math.max(1, (Number(params.tensorParallel) || 1) * (Number(params.pipelineParallel) || 1));
  const perGpuVramGb = Number((totalVramGb / totalGpus).toFixed(1));
  const requiredDiskGb = Math.ceil(weightGb * 1.25 + 2);
  return {
    weightGb,
    kvCacheGb,
    overheadGb,
    totalVramGb,
    perGpuVramGb,
    requiredDiskGb,
  };
}

export function validateSafeRepoOrPath(
  source: ModelSourceType,
  value: string
): { valid: boolean; reason?: string } {
  const v = (value || '').trim();
  if (!v) return { valid: false, reason: '模型仓库名或本地目录不能为空' };
  if (v.includes('..') || /[;&|`$<>()\n\r'"]/.test(v)) {
    return { valid: false, reason: '路径或仓库名包含非法字符' };
  }
  if (source === 'local_path' || source === 'training_checkpoint') {
    if (!/^\/[a-zA-Z0-9._/-]{1,220}$/.test(v)) {
      return { valid: false, reason: '本地权重路径须以 / 开头，且仅允许字母、数字、点、横杠与斜杠' };
    }
    return { valid: true };
  }
  if (!/^[a-zA-Z0-9._/-]{2,160}$/.test(v)) {
    return { valid: false, reason: '模型仓库标识格式不合法（示例：Qwen/Qwen2.5-7B-Instruct）' };
  }
  return { valid: true };
}

export function validateSafeAlias(alias: string): boolean {
  return /^[a-zA-Z0-9._/-]{2,120}$/.test((alias || '').trim());
}

export function shellQuote(raw: string): string {
  return `'${String(raw).replace(/'/g, `'\\''`)}'`;
}

export function deriveContainerName(deploymentId: string): string {
  const safe = (deploymentId || 'dep').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
  return `aibase-inf-${safe || 'svc'}`;
}

export function validateDeploymentPreflight(params: {
  deployment: Pick<
    ModelDeployment,
    | 'id'
    | 'engine'
    | 'deployMode'
    | 'modelSource'
    | 'modelSourceRepo'
    | 'modelParamBillions'
    | 'topology'
    | 'headNodeId'
    | 'workerNodeIds'
    | 'tensorParallel'
    | 'pipelineParallel'
    | 'quantization'
    | 'maxModelLen'
    | 'gpuMemoryUtil'
    | 'listenPort'
    | 'gpuIndices'
    | 'gatewayModelAlias'
    | 'modelId'
  >;
  headNode?: ComputeNode;
  workerNodes: ComputeNode[];
  existingDeployments: ModelDeployment[];
}): PreflightReport {
  const { deployment, headNode, workerNodes, existingDeployments } = params;
  const paramB =
    deployment.modelParamBillions ||
    inferModelParamBillions(deployment.modelSourceRepo || deployment.modelId);

  const estimate = estimateModelResources({
    paramBillions: paramB,
    quantization: deployment.quantization,
    maxModelLen: deployment.maxModelLen,
    tensorParallel: deployment.tensorParallel,
    pipelineParallel: deployment.pipelineParallel,
    gpuMemoryUtil: deployment.gpuMemoryUtil,
  });

  const checks: PreflightCheckItem[] = [];
  const source: ModelSourceType = deployment.modelSource || 'modelscope';
  const mode: DeployRuntimeMode = deployment.deployMode || 'docker_gpu';

  // 1. 主节点在线与环境体检校验
  if (!headNode) {
    checks.push({
      key: 'head_node',
      label: '目标 Linux 算力节点',
      ok: false,
      severity: 'blocker',
      detail: '未选择可用的目标 Linux GPU 服务器，请先在「算力节点」中接入服务器',
    });
  } else {
    const reachable = headNode.status === 'online' || headNode.status === 'busy';
    checks.push({
      key: 'head_node',
      label: '服务器在线与接入状态',
      ok: reachable,
      severity: 'blocker',
      detail: reachable
        ? `${headNode.name} (${headNode.host}:${headNode.sshPort}) 已连接就绪`
        : `节点 ${headNode.name} 当前状态为「${headNode.status}」，请先完成 SSH 连通体检或 Agent 接入`,
    });

    const env = headNode.envChecks;
    if (env) {
      const driverOk = env.nvidiaDriverOk && env.cudaOk;
      checks.push({
        key: 'gpu_driver',
        label: 'NVIDIA 驱动与 CUDA 环境',
        ok: driverOk,
        severity: 'blocker',
        detail: driverOk
          ? `驱动 ${headNode.driverVersion || 'OK'} · CUDA ${headNode.cudaVersion || 'OK'}`
          : '目标服务器尚未检测到可用的 NVIDIA 驱动或 CUDA，请先在算力节点执行环境初始化',
      });

      if (mode === 'docker_gpu') {
        const dockerReady = env.dockerOk && env.nvidiaContainerRuntimeOk;
        checks.push({
          key: 'runtime_env',
          label: 'Docker 与 NVIDIA Container Toolkit',
          ok: dockerReady,
          severity: 'blocker',
          detail: dockerReady
            ? `Docker ${headNode.dockerVersion || 'OK'} + nvidia-container-runtime 已就绪`
            : '目标节点未检测到 nvidia-container-runtime，请切换「裸机 Conda/Systemd」模式或执行节点环境初始化',
        });
      } else {
        checks.push({
          key: 'runtime_env',
          label: '裸机 Python / 推理引擎环境',
          ok: env.vllmOrPythonOk,
          severity: 'warning',
          detail: env.vllmOrPythonOk
            ? '检测到 Python / vLLM / Conda 裸机环境'
            : '未确认裸机推理环境，部署脚本将先检查并安装对应引擎依赖',
        });
      }
    } else {
      checks.push({
        key: 'env_unverified',
        label: '环境体检记录',
        ok: false,
        severity: 'blocker',
        detail: '该服务器尚未执行过环境体检，请先在「算力节点」点击「SSH 体检」采集显卡与磁盘信息',
      });
    }

    // 2. GPU 卡数与显存容量校验
    const tp = Math.max(1, deployment.tensorParallel || 1);
    const pp = deployment.topology === 'multi_node' ? Math.max(2, deployment.pipelineParallel || 2) : 1;
    const totalRequestedGpus = tp * pp;
    const selectedIndices = deployment.gpuIndices?.length
      ? deployment.gpuIndices
      : Array.from({ length: Math.min(tp, headNode.gpuCount) }, (_, i) => i);

    const headHasEnoughCards = headNode.gpuCount >= tp && selectedIndices.length >= tp;
    checks.push({
      key: 'gpu_count',
      label: 'GPU 卡数分配',
      ok: headHasEnoughCards,
      severity: 'blocker',
      detail: headHasEnoughCards
        ? `单节点 TP=${tp}（卡号 ${selectedIndices.slice(0, tp).join(',')}），总计 ${totalRequestedGpus} 张 GPU`
        : `主节点仅配备 ${headNode.gpuCount} 张 GPU，无法满足 TP=${tp} 要求`,
    });

    const perCardVramGb =
      headNode.gpuCards && headNode.gpuCards.length > 0
        ? headNode.gpuCards[selectedIndices[0] || 0]?.vramTotalGb || Math.round(headNode.vramTotalGb / Math.max(1, headNode.gpuCount))
        : Math.round(headNode.vramTotalGb / Math.max(1, headNode.gpuCount));

    const totalClusterVramForJob = perCardVramGb * totalRequestedGpus;
    const vramOk = totalClusterVramForJob >= estimate.totalVramGb;
    checks.push({
      key: 'vram_capacity',
      label: '显存容量预算',
      ok: vramOk,
      severity: 'blocker',
      detail: vramOk
        ? `预计需 ${estimate.totalVramGb}GB（单卡 ${estimate.perGpuVramGb}GB），所选 ${totalRequestedGpus} 卡总显存 ${totalClusterVramForJob}GB 充足`
        : `显存不足！预计需 ${estimate.totalVramGb}GB（单卡 ${estimate.perGpuVramGb}GB），当前仅分配 ${totalClusterVramForJob}GB，请改用 AWQ-INT4/FP8 量化或增加 TP/多机卡数`,
    });

    // 3. 磁盘空间校验（远程下载模式）
    if (source !== 'local_path' && source !== 'training_checkpoint') {
      const diskFree = headNode.diskFreeGb ?? 0;
      const diskOk = diskFree >= estimate.requiredDiskGb;
      checks.push({
        key: 'disk_space',
        label: '模型存储磁盘空间',
        ok: diskOk,
        severity: diskFree === 0 ? 'warning' : 'blocker',
        detail: diskOk
          ? `缓存目录 ${headNode.modelCacheDir || '/data/models'} 剩余 ${diskFree}GB，满足权重所需约 ${estimate.requiredDiskGb}GB`
          : `磁盘空间不足：权重拉取预计需 ${estimate.requiredDiskGb}GB，当前剩余仅 ${diskFree}GB，请清理缓存或扩容磁盘`,
      });
    }

    // 4. 端口冲突校验
    const conflict = existingDeployments.find(
      (d) =>
        d.id !== deployment.id &&
        d.headNodeId === headNode.id &&
        d.listenPort === deployment.listenPort &&
        (d.status === 'running' || d.status === 'deploying')
    );
    checks.push({
      key: 'port_conflict',
      label: '监听端口冲突检查',
      ok: !conflict,
      severity: 'blocker',
      detail: !conflict
        ? `端口 ${deployment.listenPort} 当前未被本平台其他推理服务占用`
        : `端口 ${deployment.listenPort} 已被同节点服务「${conflict.name}」占用，请更换监听端口`,
    });

    // 5. 多机 Worker 节点校验
    if (deployment.topology === 'multi_node') {
      const onlineWorkers = workerNodes.filter((w) => w.status === 'online' || w.status === 'busy');
      const ok = onlineWorkers.length >= 1 && pp >= 2;
      checks.push({
        key: 'multi_node',
        label: '多机分布式 Worker 拓扑',
        ok,
        severity: 'blocker',
        detail: ok
          ? `Head (${headNode.host}) + ${onlineWorkers.length} 台 Worker 节点已就绪，将自动组建 Ray 集群 (PP=${pp})`
          : '多机并行部署至少需要选择 1 台在线 Worker 节点，且 Pipeline Parallel (PP) ≥ 2',
      });
    }
  }

  // 6. 模型源与别名合法性校验
  const repoCheck = validateSafeRepoOrPath(source, deployment.modelSourceRepo || deployment.modelId);
  checks.push({
    key: 'model_source',
    label: '模型来源与路径格式',
    ok: repoCheck.valid,
    severity: 'blocker',
    detail: repoCheck.valid
      ? `${source} · ${deployment.modelSourceRepo || deployment.modelId}`
      : repoCheck.reason || '模型源路径不合法',
  });

  const aliasOk = validateSafeAlias(deployment.gatewayModelAlias || deployment.modelId);
  checks.push({
    key: 'gateway_alias',
    label: '统一网关模型别名',
    ok: aliasOk,
    severity: 'blocker',
    detail: aliasOk
      ? `上线后可通过 model="${deployment.gatewayModelAlias || deployment.modelId}" 调用`
      : '网关模型别名仅允许字母、数字、点、横杠与斜杠',
  });

  const blockers = checks.filter((c) => !c.ok && c.severity === 'blocker').map((c) => c.detail);
  const warnings = checks.filter((c) => !c.ok && c.severity === 'warning').map((c) => c.detail);

  return {
    passed: blockers.length === 0,
    blockers,
    warnings,
    checks,
    estimate,
  };
}

export function buildLinuxDeploymentScript(params: {
  deploymentId: string;
  engine: ModelDeployment['engine'];
  deployMode: DeployRuntimeMode;
  modelSource: ModelSourceType;
  modelSourceRepo: string;
  gatewayModelAlias: string;
  quantization: ModelDeployment['quantization'];
  tensorParallel: number;
  pipelineParallel: number;
  maxModelLen: number;
  gpuMemoryUtil: number;
  listenPort: number;
  gpuIndices: number[];
  modelCacheDir: string;
  headHost: string;
  workerHosts?: string[];
  hasHfToken?: boolean;
  serviceApiKeyPlaceholder?: string;
}): {
  downloadCmd: string;
  launchCmd: string;
  workerJoinCmd?: string;
  healthCheckCmd: string;
  fullScript: string;
} {
  const containerName = deriveContainerName(params.deploymentId);
  const cacheDir = params.modelCacheDir || '/data/models';
  const safeRepo = params.modelSourceRepo.trim();
  const safeSubDir = safeRepo.replace(/[^a-zA-Z0-9._-]/g, '_');
  const localWeightDir =
    params.modelSource === 'local_path' || params.modelSource === 'training_checkpoint'
      ? safeRepo
      : `${cacheDir.replace(/\/+$/, '')}/${safeSubDir}`;

  const gpuCsv = (params.gpuIndices.length > 0 ? params.gpuIndices : [0])
    .map((n) => Math.max(0, Math.floor(Number(n) || 0)))
    .join(',');

  // 1. 下载权重命令
  let downloadCmd = `# 本地权重路径核验\ntest -d ${shellQuote(localWeightDir)} && ls -lh ${shellQuote(localWeightDir)} | head -n 10`;
  if (params.modelSource === 'modelscope') {
    downloadCmd = [
      `mkdir -p ${shellQuote(localWeightDir)}`,
      `command -v modelscope >/dev/null 2>&1 || pip install -q -U modelscope`,
      `modelscope download --model ${shellQuote(safeRepo)} --local_dir ${shellQuote(localWeightDir)}`,
    ].join(' && \\\n  ');
  } else if (params.modelSource === 'hf_mirror') {
    downloadCmd = [
      `mkdir -p ${shellQuote(localWeightDir)}`,
      `command -v huggingface-cli >/dev/null 2>&1 || pip install -q -U huggingface_hub`,
      `HF_ENDPOINT=https://hf-mirror.com${params.hasHfToken ? ' HF_TOKEN="$AIBASE_HF_TOKEN"' : ''} huggingface-cli download ${shellQuote(safeRepo)} --local-dir ${shellQuote(localWeightDir)} --local-dir-use-symlinks False`,
    ].join(' && \\\n  ');
  } else if (params.modelSource === 'huggingface') {
    downloadCmd = [
      `mkdir -p ${shellQuote(localWeightDir)}`,
      `command -v huggingface-cli >/dev/null 2>&1 || pip install -q -U huggingface_hub`,
      `${params.hasHfToken ? 'HF_TOKEN="$AIBASE_HF_TOKEN" ' : ''}huggingface-cli download ${shellQuote(safeRepo)} --local-dir ${shellQuote(localWeightDir)} --local-dir-use-symlinks False`,
    ].join(' && \\\n  ');
  }

  const quantFlag =
    params.quantization === 'AWQ-INT4'
      ? '--quantization awq_marlin'
      : params.quantization === 'FP8'
      ? '--quantization fp8'
      : `--dtype ${params.quantization === 'BF16' ? 'bfloat16' : 'float16'}`;

  const apiKeyArg = params.serviceApiKeyPlaceholder
    ? `--api-key ${shellQuote(params.serviceApiKeyPlaceholder)}`
    : '--api-key "$AIBASE_SERVICE_API_KEY"';

  const isMultiNode = params.pipelineParallel > 1 && (params.workerHosts?.length || 0) > 0;

  let launchCmd = '';
  let workerJoinCmd: string | undefined;

  if (params.engine === 'Ollama') {
    if (params.deployMode === 'docker_gpu') {
      launchCmd = [
        `docker rm -f ${shellQuote(containerName)} 2>/dev/null || true`,
        `docker run -d --name ${shellQuote(containerName)} --restart unless-stopped \\`,
        `  --gpus ${shellQuote(`device=${gpuCsv}`)} \\`,
        `  -p ${params.listenPort}:11434 \\`,
        `  -v ${shellQuote(cacheDir)}:/root/.ollama \\`,
        `  ollama/ollama:latest && \\`,
        `docker exec ${shellQuote(containerName)} ollama pull ${shellQuote(safeRepo)}`,
      ].join('\n');
    } else {
      launchCmd = [
        `CUDA_VISIBLE_DEVICES=${gpuCsv} OLLAMA_HOST=0.0.0.0:${params.listenPort} nohup ollama serve > /tmp/${containerName}.log 2>&1 &`,
        `sleep 2 && ollama pull ${shellQuote(safeRepo)}`,
      ].join('\n');
    }
  } else if (params.engine === 'SGLang') {
    if (params.deployMode === 'docker_gpu') {
      launchCmd = [
        `docker rm -f ${shellQuote(containerName)} 2>/dev/null || true`,
        `docker run -d --name ${shellQuote(containerName)} --restart unless-stopped \\`,
        `  --gpus ${shellQuote(`device=${gpuCsv}`)} --shm-size 16g \\`,
        `  -p ${params.listenPort}:${params.listenPort} \\`,
        `  -v ${shellQuote(localWeightDir)}:/model:ro \\`,
        `  lmsysorg/sglang:latest \\`,
        `  python3 -m sglang.launch_server --model-path /model \\`,
        `  --served-model-name ${shellQuote(params.gatewayModelAlias)} \\`,
        `  --host 0.0.0.0 --port ${params.listenPort} \\`,
        `  --tp ${params.tensorParallel} --mem-fraction-static ${params.gpuMemoryUtil} \\`,
        `  --context-length ${params.maxModelLen} ${apiKeyArg}`,
      ].join('\n');
    } else {
      launchCmd = [
        `pkill -f ${shellQuote(`--port ${params.listenPort}`)} 2>/dev/null || true`,
        `CUDA_VISIBLE_DEVICES=${gpuCsv} nohup python3 -m sglang.launch_server \\`,
        `  --model-path ${shellQuote(localWeightDir)} \\`,
        `  --served-model-name ${shellQuote(params.gatewayModelAlias)} \\`,
        `  --host 0.0.0.0 --port ${params.listenPort} \\`,
        `  --tp ${params.tensorParallel} --mem-fraction-static ${params.gpuMemoryUtil} \\`,
        `  --context-length ${params.maxModelLen} ${apiKeyArg} > /tmp/${containerName}.log 2>&1 &`,
      ].join('\n');
    }
  } else {
    // 默认 vLLM / TensorRT-LLM / TGI（均输出兼容 OpenAI 协议的标准化生产命令）
    const distFlags = isMultiNode
      ? `--pipeline-parallel-size ${params.pipelineParallel} --distributed-executor-backend ray`
      : '';
    if (params.deployMode === 'docker_gpu') {
      launchCmd = [
        `docker rm -f ${shellQuote(containerName)} 2>/dev/null || true`,
        `docker run -d --name ${shellQuote(containerName)} --restart unless-stopped \\`,
        `  --gpus ${shellQuote(`device=${gpuCsv}`)} --shm-size 16g \\`,
        `  ${isMultiNode ? '--network host' : `-p ${params.listenPort}:${params.listenPort}`} \\`,
        `  -v ${shellQuote(localWeightDir)}:/model:ro \\`,
        `  vllm/vllm-openai:latest \\`,
        `  --model /model --served-model-name ${shellQuote(params.gatewayModelAlias)} \\`,
        `  --host 0.0.0.0 --port ${params.listenPort} \\`,
        `  --tensor-parallel-size ${params.tensorParallel} ${distFlags} \\`,
        `  ${quantFlag} --max-model-len ${params.maxModelLen} \\`,
        `  --gpu-memory-utilization ${params.gpuMemoryUtil} ${apiKeyArg}`.replace(/\s+\\/g, ' \\'),
      ].join('\n');
    } else {
      launchCmd = [
        `pkill -f ${shellQuote(`--port ${params.listenPort}`)} 2>/dev/null || true`,
        isMultiNode ? `ray start --head --port=6379 --num-gpus=${params.tensorParallel}` : '',
        `CUDA_VISIBLE_DEVICES=${gpuCsv} nohup vllm serve ${shellQuote(localWeightDir)} \\`,
        `  --served-model-name ${shellQuote(params.gatewayModelAlias)} \\`,
        `  --host 0.0.0.0 --port ${params.listenPort} \\`,
        `  --tensor-parallel-size ${params.tensorParallel} ${distFlags} \\`,
        `  ${quantFlag} --max-model-len ${params.maxModelLen} \\`,
        `  --gpu-memory-utilization ${params.gpuMemoryUtil} ${apiKeyArg} > /tmp/${containerName}.log 2>&1 &`,
      ]
        .filter(Boolean)
        .join('\n');
    }

    if (isMultiNode) {
      workerJoinCmd = `CUDA_VISIBLE_DEVICES=${gpuCsv} ray start --address=${shellQuote(`${params.headHost}:6379`)} --num-gpus=${params.tensorParallel}`;
    }
  }

  const healthCheckCmd =
    params.engine === 'Ollama'
      ? `curl -sf http://127.0.0.1:${params.listenPort}/api/tags`
      : `curl -sf http://127.0.0.1:${params.listenPort}/v1/models -H "Authorization: Bearer \${AIBASE_SERVICE_API_KEY:-demo}"`;

  const fullScript = [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    '',
    '# Step 1: 模型权重准备',
    downloadCmd,
    '',
    ...(workerJoinCmd
      ? ['# Step 1.5: 在各 Worker 节点加入 Ray 集群', `# ${workerJoinCmd}`, '']
      : []),
    '# Step 2: 启动推理服务',
    launchCmd,
    '',
    '# Step 3: 就绪健康探针',
    healthCheckCmd,
  ].join('\n');

  return {
    downloadCmd,
    launchCmd,
    workerJoinCmd,
    healthCheckCmd,
    fullScript,
  };
}
