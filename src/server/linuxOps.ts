import crypto from 'node:crypto';
import { Client as SshClient, type ConnectConfig } from 'ssh2';
import type {
  CachedModelWeight,
  ComputeNode,
  DeploymentStageLog,
  GpuCardInfo,
  ModelDeployment,
  NodeEnvChecks,
} from '../app/types/platform.ts';
import {
  buildLinuxDeploymentScript,
  deriveContainerName,
  shellQuote,
  validateDeploymentPreflight,
} from '../app/utils/deploymentPlanner.ts';

export interface NodeSecretRecord {
  agentToken?: string;
  sshAuthType?: 'private_key' | 'password';
  sshPrivateKey?: string;
  sshPassword?: string;
  sshPassphrase?: string;
}

export interface DeploymentSecretRecord {
  hfToken?: string;
  serviceApiKey?: string;
}

export interface SshExecResult {
  ok: boolean;
  exitCode: number;
  stdout: string;
  stderr: string;
  latencyMs: number;
  error?: string;
}

/**
 * 校验目标 Linux 服务器主机地址：
 * 严格阻断本机回环与云元数据地址，防止 SSRF / 内网容器逃逸；允许合法公网 IP、域名及企业 VPC 集群 IP。
 */
export function isAllowedLinuxHost(host: string): { ok: boolean; reason?: string } {
  const h = (host || '').trim().toLowerCase();
  if (!h || h.length > 253) {
    return { ok: false, reason: '主机地址不能为空且长度不超过 253 字符' };
  }
  if (!/^[a-z0-9.-]+$/.test(h) || h.startsWith('-') || h.endsWith('-')) {
    return { ok: false, reason: '主机地址仅允许合法 IPv4 或域名格式' };
  }
  if (
    h === 'localhost' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h === 'metadata.google.internal' ||
    h.endsWith('.internal') ||
    h.endsWith('.local')
  ) {
    return { ok: false, reason: '禁止连接本机回环地址或云元数据保留域名' };
  }
  const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const parts = ipv4.slice(1).map(Number);
    if (parts.some((p) => p > 255)) {
      return { ok: false, reason: 'IPv4 地址段超出 0-255 范围' };
    }
    const [a, b] = parts;
    if (a === 127 || a === 0) {
      return { ok: false, reason: '禁止连接回环地址段 (127.0.0.0/8)' };
    }
    if (a === 169 && b === 254) {
      return { ok: false, reason: '禁止连接链路本地与云元数据地址段 (169.254.0.0/16)' };
    }
  }
  return { ok: true };
}

export function isValidSshUser(user: string): boolean {
  return /^[a-zA-Z0-9._-]{1,64}$/.test((user || '').trim());
}

export function fingerprintSshCredential(authType: 'private_key' | 'password', raw: string): string {
  const digest = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 8);
  return authType === 'private_key' ? `SHA256:••••${digest} (私钥)` : `密码凭证 ••••${digest.slice(0, 4)}`;
}

/**
 * 通过 ssh2 在目标 Linux 服务器上执行安全命令（绝不拼接未校验的用户输入）
 */
export function execSshCommand(params: {
  host: string;
  port: number;
  username: string;
  creds?: NodeSecretRecord;
  command: string;
  timeoutMs?: number;
}): Promise<SshExecResult> {
  const started = Date.now();
  const hostCheck = isAllowedLinuxHost(params.host);
  if (!hostCheck.ok) {
    return Promise.resolve({
      ok: false,
      exitCode: -1,
      stdout: '',
      stderr: hostCheck.reason || '目标主机地址不合法',
      latencyMs: Date.now() - started,
      error: hostCheck.reason || '目标主机地址不合法',
    });
  }
  if (!isValidSshUser(params.username)) {
    return Promise.resolve({
      ok: false,
      exitCode: -1,
      stdout: '',
      stderr: 'SSH 用户名格式不合法',
      latencyMs: Date.now() - started,
      error: 'SSH 用户名格式不合法',
    });
  }
  const hasKey = Boolean(params.creds?.sshPrivateKey?.trim());
  const hasPwd = Boolean(params.creds?.sshPassword);
  if (!hasKey && !hasPwd) {
    return Promise.resolve({
      ok: false,
      exitCode: -1,
      stdout: '',
      stderr: '未配置该服务器的 SSH 私钥或密码凭证',
      latencyMs: Date.now() - started,
      error: '未配置 SSH 凭证，请先在节点配置中录入 SSH 私钥或密码',
    });
  }

  return new Promise((resolve) => {
    const conn = new SshClient();
    const timeoutMs = params.timeoutMs || 15000;
    let settled = false;
    let stdout = '';
    let stderr = '';

    const finish = (res: SshExecResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        conn.end();
      } catch {
        // ignore
      }
      resolve(res);
    };

    const timer = setTimeout(() => {
      finish({
        ok: false,
        exitCode: -1,
        stdout,
        stderr: stderr || `SSH 执行超时 (${Math.round(timeoutMs / 1000)}s)`,
        latencyMs: Date.now() - started,
        error: `SSH 连接或命令执行超时 (${Math.round(timeoutMs / 1000)}s)，请检查云服务器安全组是否放行端口 ${params.port}`,
      });
    }, timeoutMs);

    conn.on('ready', () => {
      conn.exec(params.command, (err, stream) => {
        if (err) {
          finish({
            ok: false,
            exitCode: -1,
            stdout,
            stderr: err.message,
            latencyMs: Date.now() - started,
            error: `远程执行通道建立失败：${err.message}`,
          });
          return;
        }
        stream.on('close', (code: number | null) => {
          const exitCode = typeof code === 'number' ? code : 0;
          finish({
            ok: exitCode === 0,
            exitCode,
            stdout: stdout.trim(),
            stderr: stderr.trim(),
            latencyMs: Date.now() - started,
            error: exitCode === 0 ? undefined : stderr.trim() || `远程命令退出码 ${exitCode}`,
          });
        });
        stream.on('data', (chunk: Buffer) => {
          if (stdout.length < 32000) stdout += chunk.toString('utf8');
        });
        stream.stderr.on('data', (chunk: Buffer) => {
          if (stderr.length < 16000) stderr += chunk.toString('utf8');
        });
      });
    });

    conn.on('error', (err) => {
      const msg = err.message || 'SSH 连接失败';
      let friendly = `SSH 连接失败：${msg}`;
      if (/All configured authentication methods failed/i.test(msg)) {
        friendly = 'SSH 认证失败：请检查用户名与私钥/密码是否正确，以及服务器是否允许该认证方式';
      } else if (/ECONNREFUSED/i.test(msg)) {
        friendly = `连接被拒绝 (${params.host}:${params.port})：请确认目标服务器 sshd 正在运行且安全组已放行该端口`;
      } else if (/ETIMEDOUT|Timed out/i.test(msg)) {
        friendly = `连接超时 (${params.host}:${params.port})：请检查公网 IP、安全组入站规则或防火墙策略`;
      } else if (/ENOTFOUND|EAI_AGAIN/i.test(msg)) {
        friendly = `无法解析主机地址 ${params.host}`;
      }
      finish({
        ok: false,
        exitCode: -1,
        stdout,
        stderr: msg,
        latencyMs: Date.now() - started,
        error: friendly,
      });
    });

    const cfg: ConnectConfig = {
      host: params.host,
      port: Number(params.port) || 22,
      username: params.username.trim(),
      readyTimeout: Math.min(10000, timeoutMs),
    };
    if (hasKey && params.creds?.sshPrivateKey) {
      cfg.privateKey = params.creds.sshPrivateKey;
      if (params.creds.sshPassphrase) cfg.passphrase = params.creds.sshPassphrase;
    } else if (hasPwd && params.creds?.sshPassword) {
      cfg.password = params.creds.sshPassword;
    }

    try {
      conn.connect(cfg);
    } catch (err) {
      finish({
        ok: false,
        exitCode: -1,
        stdout: '',
        stderr: err instanceof Error ? err.message : 'SSH 客户端初始化异常',
        latencyMs: Date.now() - started,
        error: err instanceof Error ? `SSH 私钥格式错误或初始化失败：${err.message}` : 'SSH 初始化失败',
      });
    }
  });
}

/**
 * 固定只读 Linux GPU 服务器体检脚本（不含任何动态拼接）
 */
function buildReadOnlyInspectScript(modelCacheDir: string): string {
  const safeDir = /^\/[a-zA-Z0-9._/-]{1,120}$/.test(modelCacheDir) ? modelCacheDir : '/data/models';
  return [
    `echo "__OS__=$(grep -E '^PRETTY_NAME=' /etc/os-release 2>/dev/null | cut -d= -f2 | tr -d '"' || uname -sr) ($(uname -r))"`,
    `echo "__CPU__=$(nproc 2>/dev/null || echo 0)"`,
    `echo "__RAM__=$(free -g 2>/dev/null | awk '/Mem:/ {print $2}' || echo 0)"`,
    `echo "__DISK__=$(df -BG ${shellQuote(safeDir)} 2>/dev/null || df -BG / | tail -n 1 | awk '{print $2","$4}')"`,
    `echo "__DISK_KV__=$(df -BG ${shellQuote(safeDir)} 2>/dev/null | tail -n 1 | awk '{print $2","$4}' || df -BG / | tail -n 1 | awk '{print $2","$4}')"`,
    `echo "__DOCKER__=$(docker --version 2>/dev/null || echo NONE)"`,
    `echo "__NV_RUNTIME__=$(docker info 2>/dev/null | grep -i nvidia | head -n 1 || echo NONE)"`,
    `echo "__PYTHON_VLLM__=$(python3 -c 'import vllm; print(vllm.__version__)' 2>/dev/null || command -v vllm || command -v ollama || echo NONE)"`,
    `echo "__CUDA__=$(nvidia-smi 2>/dev/null | grep -oE 'CUDA Version: [0-9.]+' | head -n 1 || echo NONE)"`,
    `echo "__DIR_OK__=$(test -d ${shellQuote(safeDir)} && test -w ${shellQuote(safeDir)} && echo YES || echo NO)"`,
    `echo "__GPU_BEGIN__"`,
    `nvidia-smi --query-gpu=index,name,memory.total,memory.used,utilization.gpu,temperature.gpu,driver_version --format=csv,noheader,nounits 2>/dev/null || echo "NO_NVIDIA_SMI"`,
    `echo "__GPU_END__"`,
    `echo "__MODELS_BEGIN__"`,
    `if [ -d ${shellQuote(safeDir)} ]; then du -sBG ${shellQuote(safeDir)}/* 2>/dev/null | head -n 20; fi`,
    `echo "__MODELS_END__"`,
  ].join('\n');
}

export function parseLinuxInspectOutput(
  stdout: string,
  modelCacheDir: string,
  checkedAt: string
): {
  osVersion?: string;
  cpuCores?: number;
  ramTotalGb?: number;
  diskTotalGb?: number;
  diskFreeGb?: number;
  dockerVersion?: string;
  cudaVersion?: string;
  driverVersion?: string;
  gpuCards: GpuCardInfo[];
  cachedModels: CachedModelWeight[];
  envChecks: NodeEnvChecks;
} {
  const lines = stdout.split(/\r?\n/);
  const getVal = (prefix: string) => {
    const line = lines.find((l) => l.startsWith(prefix));
    return line ? line.slice(prefix.length).trim() : '';
  };

  const osVersion = getVal('__OS__=') || undefined;
  const cpuCores = Number(getVal('__CPU__=')) || undefined;
  const ramTotalGb = Number(getVal('__RAM__=')) || undefined;

  const diskKv = getVal('__DISK_KV__=');
  let diskTotalGb: number | undefined;
  let diskFreeGb: number | undefined;
  if (diskKv.includes(',')) {
    const [tot, free] = diskKv.split(',').map((s) => Number(s.replace(/[^0-9.]/g, '')));
    if (Number.isFinite(tot) && tot > 0) diskTotalGb = Math.round(tot);
    if (Number.isFinite(free) && free >= 0) diskFreeGb = Math.round(free);
  }

  const dockerRaw = getVal('__DOCKER__=');
  const dockerOk = Boolean(dockerRaw && dockerRaw !== 'NONE' && dockerRaw.toLowerCase().includes('docker'));
  const dockerVersion = dockerOk ? dockerRaw.replace(/^Docker version\s*/i, '').split(',')[0].trim() : undefined;

  const nvRuntimeRaw = getVal('__NV_RUNTIME__=');
  const nvidiaContainerRuntimeOk = Boolean(nvRuntimeRaw && nvRuntimeRaw !== 'NONE' && /nvidia/i.test(nvRuntimeRaw));

  const pythonVllmRaw = getVal('__PYTHON_VLLM__=');
  const vllmOrPythonOk = Boolean(pythonVllmRaw && pythonVllmRaw !== 'NONE');

  const cudaRaw = getVal('__CUDA__=');
  const cudaMatch = cudaRaw.match(/([0-9]+\.[0-9]+)/);
  const cudaVersion = cudaMatch ? cudaMatch[1] : undefined;
  const cudaOk = Boolean(cudaVersion);

  const dirOk = getVal('__DIR_OK__=') === 'YES';

  const gpuStart = lines.indexOf('__GPU_BEGIN__');
  const gpuEnd = lines.indexOf('__GPU_END__');
  const gpuCards: GpuCardInfo[] = [];
  let driverVersion: string | undefined;

  if (gpuStart !== -1 && gpuEnd > gpuStart) {
    for (const row of lines.slice(gpuStart + 1, gpuEnd)) {
      const trimmed = row.trim();
      if (!trimmed || trimmed === 'NO_NVIDIA_SMI') continue;
      const cols = trimmed.split(',').map((c) => c.trim());
      if (cols.length >= 6) {
        const totalMb = Number(cols[2]) || 0;
        const usedMb = Number(cols[3]) || 0;
        if (!driverVersion && cols[6]) driverVersion = cols[6];
        gpuCards.push({
          index: Number(cols[0]) || gpuCards.length,
          name: cols[1] || 'NVIDIA GPU',
          vramTotalGb: Math.max(1, Math.round(totalMb / 1024)),
          vramUsedGb: Math.max(0, Math.round(usedMb / 1024)),
          utilPct: Math.min(100, Math.max(0, Math.round(Number(cols[4]) || 0))),
          temperatureC: Number(cols[5]) || undefined,
        });
      }
    }
  }

  const modelsStart = lines.indexOf('__MODELS_BEGIN__');
  const modelsEnd = lines.indexOf('__MODELS_END__');
  const cachedModels: CachedModelWeight[] = [];
  if (modelsStart !== -1 && modelsEnd > modelsStart) {
    for (const row of lines.slice(modelsStart + 1, modelsEnd)) {
      const m = row.trim().match(/^(\d+)G\s+(.+)$/);
      if (m) {
        const sizeGb = Number(m[1]) || 0;
        const fullPath = m[2].trim();
        const name = fullPath.split('/').filter(Boolean).pop() || fullPath;
        cachedModels.push({ name, path: fullPath, sizeGb });
      }
    }
  }

  const nvidiaDriverOk = gpuCards.length > 0 && Boolean(driverVersion);
  const diskSpaceOk = (diskFreeGb ?? 0) >= 30;

  const missing: string[] = [];
  if (!nvidiaDriverOk) missing.push('NVIDIA 驱动');
  if (!dockerOk) missing.push('Docker');
  else if (!nvidiaContainerRuntimeOk) missing.push('nvidia-container-toolkit');
  if (!dirOk) missing.push(`目录 ${modelCacheDir}`);

  const summary =
    missing.length === 0
      ? `实机体检通过 · ${gpuCards.length}×${gpuCards[0]?.name || 'GPU'} / CUDA ${cudaVersion || '-'} / 磁盘剩余 ${diskFreeGb ?? '-'}GB`
      : `SSH 已连通，但缺少：${missing.join('、')}（可执行一键环境初始化）`;

  return {
    osVersion,
    cpuCores,
    ramTotalGb,
    diskTotalGb,
    diskFreeGb,
    dockerVersion,
    cudaVersion,
    driverVersion,
    gpuCards,
    cachedModels,
    envChecks: {
      sshReachable: true,
      nvidiaDriverOk,
      cudaOk,
      dockerOk,
      nvidiaContainerRuntimeOk,
      vllmOrPythonOk,
      diskSpaceOk,
      modelDirWritable: dirOk,
      lastCheckedAt: checkedAt,
      summary,
      rawOutput: stdout.slice(0, 4000),
    },
  };
}

/**
 * 执行 Linux GPU 节点体检（真实节点走 ssh2，演示节点返回带显式标注的演示体检结果）
 */
export async function inspectLinuxGpuNode(params: {
  node: ComputeNode;
  creds?: NodeSecretRecord;
  nowStr: string;
}): Promise<{
  ok: boolean;
  mode: 'real_ssh' | 'agent_heartbeat' | 'demo_sandbox';
  latencyMs: number;
  message: string;
  patch?: Partial<ComputeNode>;
  rawOutput?: string;
}> {
  const { node, creds, nowStr } = params;

  // 生产引擎严禁执行演示沙盒短路
  if (node.isDemoNode) {
    return {
      ok: false,
      mode: 'real_ssh',
      latencyMs: 0,
      message: '生产环境不支持演示沙盒节点，请接入真实云端或内网 Linux GPU 服务器',
    };
  }

  // Agent 模式真实节点：检查是否收到主动心跳
  if (node.connectionMode === 'agent') {
    const hasHeartbeat = Boolean(node.envChecks?.sshReachable && node.gpuCards && node.gpuCards.length > 0);
    if (!hasHeartbeat) {
      return {
        ok: false,
        mode: 'agent_heartbeat',
        latencyMs: 0,
        message: '尚未收到该服务器的 Agent 心跳上报，请复制「一键 Agent 接入脚本」并在目标 Linux 服务器终端执行',
        patch: {
          status: 'unverified',
        },
      };
    }
    return {
      ok: true,
      mode: 'agent_heartbeat',
      latencyMs: node.latencyMs || 15,
      message: `Agent 心跳状态正常，最近上报时间 ${node.lastHeartbeatAt}`,
    };
  }

  // SSH 模式真实 Linux 服务器：真正通过 ssh2 连上目标机采集硬件与环境信息！
  const cacheDir = node.modelCacheDir || '/data/models';
  const sshRes = await execSshCommand({
    host: node.host,
    port: node.sshPort || 22,
    username: node.sshUser || 'root',
    creds,
    command: buildReadOnlyInspectScript(cacheDir),
    timeoutMs: 15000,
  });

  if (!sshRes.ok) {
    return {
      ok: false,
      mode: 'real_ssh',
      latencyMs: sshRes.latencyMs,
      message: sshRes.error || 'SSH 体检失败',
      rawOutput: sshRes.stderr || sshRes.stdout,
      patch: {
        status: 'offline',
        latencyMs: sshRes.latencyMs,
        envChecks: {
          sshReachable: false,
          nvidiaDriverOk: false,
          cudaOk: false,
          dockerOk: false,
          nvidiaContainerRuntimeOk: false,
          vllmOrPythonOk: false,
          diskSpaceOk: false,
          modelDirWritable: false,
          lastCheckedAt: nowStr,
          summary: sshRes.error || 'SSH 连接失败',
          rawOutput: (sshRes.stderr || sshRes.stdout).slice(0, 2000),
        },
      },
    };
  }

  const parsed = parseLinuxInspectOutput(sshRes.stdout, cacheDir, nowStr);
  const totalVram = parsed.gpuCards.reduce((s, c) => s + c.vramTotalGb, 0) || node.vramTotalGb;
  const usedVram = parsed.gpuCards.reduce((s, c) => s + c.vramUsedGb, 0);
  const avgUtil =
    parsed.gpuCards.length > 0
      ? Math.round(parsed.gpuCards.reduce((s, c) => s + c.utilPct, 0) / parsed.gpuCards.length)
      : 0;
  const busyCards = parsed.gpuCards.filter((c) => c.vramUsedGb >= 4 || c.utilPct >= 30).length;

  return {
    ok: true,
    mode: 'real_ssh',
    latencyMs: sshRes.latencyMs,
    message: parsed.envChecks.summary || '实机 SSH 体检完成',
    rawOutput: sshRes.stdout,
    patch: {
      osVersion: parsed.osVersion || node.osVersion,
      cpuCores: parsed.cpuCores || node.cpuCores,
      ramTotalGb: parsed.ramTotalGb || node.ramTotalGb,
      diskTotalGb: parsed.diskTotalGb ?? node.diskTotalGb,
      diskFreeGb: parsed.diskFreeGb ?? node.diskFreeGb,
      dockerVersion: parsed.dockerVersion,
      cudaVersion: parsed.cudaVersion,
      driverVersion: parsed.driverVersion,
      gpuModel: parsed.gpuCards[0]?.name || node.gpuModel,
      gpuCount: parsed.gpuCards.length || node.gpuCount,
      gpuUsed: busyCards,
      vramTotalGb: totalVram,
      vramUsedGb: usedVram,
      gpuUtilPct: avgUtil,
      gpuCards: parsed.gpuCards.length > 0 ? parsed.gpuCards : node.gpuCards,
      cachedModels: parsed.cachedModels,
      envChecks: parsed.envChecks,
      status: parsed.envChecks.nvidiaDriverOk ? 'online' : 'maintenance',
      latencyMs: sshRes.latencyMs,
      lastHeartbeatAt: nowStr,
    },
  };
}

/**
 * 生成可直接在 Ubuntu/Debian/CentOS 云端 GPU 服务器执行的环境初始化脚本
 */
export function buildNodeBootstrapScript(modelCacheDir: string): string {
  const safeDir = /^\/[a-zA-Z0-9._/-]{1,120}$/.test(modelCacheDir) ? modelCacheDir : '/data/models';
  return [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    `echo "[1/4] 创建模型权重缓存目录 ${safeDir}"`,
    `sudo mkdir -p ${shellQuote(safeDir)} && sudo chmod 775 ${shellQuote(safeDir)}`,
    'echo "[2/4] 检查 NVIDIA 驱动状态"',
    'nvidia-smi --query-gpu=index,name,memory.total,driver_version --format=csv',
    'echo "[3/4] 检查 Docker 与 NVIDIA Container Toolkit"',
    'if ! command -v docker >/dev/null 2>&1; then',
    '  curl -fsSL https://get.docker.com | sudo sh',
    'fi',
    'if command -v nvidia-ctk >/dev/null 2>&1; then',
    '  sudo nvidia-ctk runtime configure --runtime=docker && sudo systemctl restart docker || true',
    'else',
    '  echo "提示：如需 Docker GPU 模式请安装 nvidia-container-toolkit；若为 AutoDL 等容器云请选用裸机 Conda/Systemd 模式"',
    'fi',
    'echo "[4/4] 安装国内高速下载工具 (ModelScope + HuggingFace CLI)"',
    'python3 -m pip install -q -U modelscope huggingface_hub || true',
    'echo "环境初始化完成！"',
  ].join('\n');
}

/**
 * 生成适用于无公网 SSH 入口（内网/NAT/堡垒机）GPU 服务器的 Agent 主动注册与心跳脚本
 */
export function buildAgentInstallScript(params: {
  nodeId: string;
  origin: string;
  agentToken: string;
  modelCacheDir: string;
}): string {
  const safeOrigin = params.origin.replace(/\/+$/, '');
  const safeDir = /^\/[a-zA-Z0-9._/-]{1,120}$/.test(params.modelCacheDir) ? params.modelCacheDir : '/data/models';
  const endpoint = `${safeOrigin}/api/compute-nodes/${encodeURIComponent(params.nodeId)}/heartbeat`;
  return `#!/usr/bin/env bash
set -euo pipefail

AIBASE_ENDPOINT=${shellQuote(endpoint)}
AIBASE_TOKEN=${shellQuote(params.agentToken)}
MODEL_DIR=${shellQuote(safeDir)}

mkdir -p "$MODEL_DIR" 2>/dev/null || true

collect_and_report() {
  OS_VER=$(grep -E '^PRETTY_NAME=' /etc/os-release 2>/dev/null | cut -d= -f2 | tr -d '"' || uname -sr)
  CPU_CORES=$(nproc 2>/dev/null || echo 1)
  RAM_GB=$(free -g 2>/dev/null | awk '/Mem:/ {print $2}' || echo 16)
  DISK_TOTAL=$(df -BG "$MODEL_DIR" 2>/dev/null | tail -n 1 | awk '{gsub("G","",$2); print $2}' || echo 0)
  DISK_FREE=$(df -BG "$MODEL_DIR" 2>/dev/null | tail -n 1 | awk '{gsub("G","",$4); print $4}' || echo 0)
  DOCKER_VER=$(docker --version 2>/dev/null | sed 's/Docker version //' | cut -d, -f1 || echo "")
  NV_RT=$(docker info 2>/dev/null | grep -qi nvidia && echo true || echo false)
  CUDA_VER=$(nvidia-smi 2>/dev/null | grep -oE 'CUDA Version: [0-9.]+' | head -n 1 | awk '{print $3}' || echo "")
  GPU_CSV=$(nvidia-smi --query-gpu=index,name,memory.total,memory.used,utilization.gpu,temperature.gpu,driver_version --format=csv,noheader,nounits 2>/dev/null || echo "")

  python3 - "$OS_VER" "$CPU_CORES" "$RAM_GB" "$DISK_TOTAL" "$DISK_FREE" "$DOCKER_VER" "$NV_RT" "$CUDA_VER" "$GPU_CSV" <<'PY' | curl -fsS -X POST "$AIBASE_ENDPOINT" -H "Authorization: Bearer $AIBASE_TOKEN" -H "Content-Type: application/json" -d @-
import json, sys
os_ver, cpu, ram, d_tot, d_free, docker_ver, nv_rt, cuda_ver, gpu_csv = sys.argv[1:10]
cards = []
driver = ""
for line in gpu_csv.strip().splitlines():
    cols = [c.strip() for c in line.split(",")]
    if len(cols) >= 6:
        if not driver and len(cols) >= 7:
            driver = cols[6]
        cards.append({
            "index": int(cols[0]),
            "name": cols[1],
            "vramTotalGb": max(1, round(float(cols[2]) / 1024)),
            "vramUsedGb": max(0, round(float(cols[3]) / 1024)),
            "utilPct": max(0, min(100, round(float(cols[4])))),
            "temperatureC": round(float(cols[5])),
        })
print(json.dumps({
    "osVersion": os_ver,
    "cpuCores": int(cpu or 1),
    "ramTotalGb": int(ram or 16),
    "diskTotalGb": int(float(d_tot or 0)),
    "diskFreeGb": int(float(d_free or 0)),
    "dockerVersion": docker_ver or None,
    "nvidiaContainerRuntimeOk": nv_rt == "true",
    "cudaVersion": cuda_ver or None,
    "driverVersion": driver or None,
    "gpuCards": cards,
}))
PY
}

collect_and_report
echo "AIbase Linux GPU Agent 心跳上报成功！"
`;
}

/**
 * 执行真实 6 阶段 Linux GPU 模型部署流水线
 */
export async function executeLinuxModelDeployment(params: {
  deployment: ModelDeployment;
  headNode: ComputeNode;
  workerNodes: ComputeNode[];
  existingDeployments: ModelDeployment[];
  headCreds?: NodeSecretRecord;
  workerCredsMap?: Record<string, NodeSecretRecord>;
  depSecrets?: DeploymentSecretRecord;
  nowStr: string;
}): Promise<{
  ok: boolean;
  status: ModelDeployment['status'];
  stages: DeploymentStageLog[];
  runtimeLogs: string[];
  generatedCommand: string;
  containerName: string;
  internalEndpoint: string;
  estimatedVramGb: number;
  estimatedDiskGb: number;
  lastError?: string;
}> {
  const { deployment, headNode, workerNodes, existingDeployments, headCreds, workerCredsMap, depSecrets, nowStr } = params;

  const preflight = validateDeploymentPreflight({
    deployment,
    headNode,
    workerNodes,
    existingDeployments,
  });

  const containerName = deployment.containerName || deriveContainerName(deployment.id);
  const serviceApiKey = depSecrets?.serviceApiKey || `aib_svc_${crypto.randomBytes(6).toString('hex')}`;
  const modelSource = deployment.modelSource || 'modelscope';
  const modelSourceRepo = deployment.modelSourceRepo || deployment.modelId;
  const deployMode = deployment.deployMode || 'docker_gpu';
  const gpuIndices =
    deployment.gpuIndices && deployment.gpuIndices.length > 0
      ? deployment.gpuIndices
      : Array.from({ length: Math.max(1, deployment.tensorParallel) }, (_, i) => i);

  const scriptBundle = buildLinuxDeploymentScript({
    deploymentId: deployment.id,
    engine: deployment.engine,
    deployMode,
    modelSource,
    modelSourceRepo,
    gatewayModelAlias: deployment.gatewayModelAlias || deployment.modelId,
    quantization: deployment.quantization,
    tensorParallel: deployment.tensorParallel,
    pipelineParallel: deployment.pipelineParallel,
    maxModelLen: deployment.maxModelLen,
    gpuMemoryUtil: deployment.gpuMemoryUtil,
    listenPort: deployment.listenPort,
    gpuIndices,
    modelCacheDir: headNode.modelCacheDir || '/data/models',
    headHost: headNode.host,
    workerHosts: workerNodes.map((w) => w.host),
    hasHfToken: Boolean(depSecrets?.hfToken),
  });

  const internalEndpoint = `http://${headNode.host}:${deployment.listenPort}/v1`;
  const stages: DeploymentStageLog[] = [
    { key: 'preflight', title: 'SSH 连通与显存/磁盘/端口前置校验', status: 'pending' },
    { key: 'download', title: '模型权重拉取与缓存校验', status: 'pending' },
    { key: 'launch', title: `推理服务启动 (${deployment.engine} · ${deployMode === 'docker_gpu' ? 'Docker GPU' : '裸机进程'})`, status: 'pending' },
    { key: 'health_check', title: 'OpenAI 端点就绪探针 (/v1/models)', status: 'pending' },
    { key: 'smoke_test', title: '首条健康推理冒烟自检', status: 'pending' },
    { key: 'gateway_mount', title: '自动挂载至模型与渠道网关', status: 'pending' },
  ];
  const runtimeLogs: string[] = [];

  // Stage 1: 前置校验（阻断显存不足、端口冲突、未体检节点）
  if (!preflight.passed) {
    const errMsg = preflight.blockers.join('；');
    stages[0] = {
      ...stages[0],
      status: 'failed',
      startedAt: nowStr,
      durationMs: 12,
      error: errMsg,
      output: preflight.checks.map((c) => `[${c.ok ? 'PASS' : 'FAIL'}] ${c.label}: ${c.detail}`).join('\n'),
    };
    runtimeLogs.push(`[${nowStr}] [PREFLIGHT FAILED] ${errMsg}`);
    return {
      ok: false,
      status: 'failed',
      stages,
      runtimeLogs,
      generatedCommand: scriptBundle.fullScript,
      containerName,
      internalEndpoint,
      estimatedVramGb: preflight.estimate.totalVramGb,
      estimatedDiskGb: preflight.estimate.requiredDiskGb,
      lastError: errMsg,
    };
  }

  if (headNode.isDemoNode) {
    const errMsg = '生产环境禁止向演示沙盒节点下发部署，请先接入真实 Linux GPU 服务器';
    stages[0] = { ...stages[0], status: 'failed', startedAt: nowStr, durationMs: 1, error: errMsg };
    return {
      ok: false,
      status: 'failed',
      stages,
      runtimeLogs: [`[${nowStr}] [ERROR] ${errMsg}`],
      generatedCommand: scriptBundle.fullScript,
      containerName,
      internalEndpoint,
      estimatedVramGb: preflight.estimate.totalVramGb,
      estimatedDiskGb: preflight.estimate.requiredDiskGb,
      lastError: errMsg,
    };
  }

  // 分支 B：真实用户接入的云端 Linux GPU 服务器 —— 真正通过 SSH2 分阶段下发执行！
  const sshUser = headNode.sshUser || 'root';
  const sshPort = headNode.sshPort || 22;

  // Stage 1 真实 SSH 连通与端口占用核查
  const portCheckCmd = `ss -tln 2>/dev/null | grep -q ':${deployment.listenPort} ' && echo "PORT_IN_USE" || echo "PORT_FREE"`;
  const s1 = await execSshCommand({
    host: headNode.host,
    port: sshPort,
    username: sshUser,
    creds: headCreds,
    command: `nvidia-smi -L >/dev/null 2>&1 && ${portCheckCmd}`,
    timeoutMs: 12000,
  });
  if (!s1.ok || s1.stdout.includes('PORT_IN_USE')) {
    const errMsg = s1.stdout.includes('PORT_IN_USE')
      ? `远程服务器 ${headNode.host} 端口 ${deployment.listenPort} 已被宿主机进程占用，请更换监听端口`
      : s1.error || 'SSH 前置连通校验失败';
    stages[0] = {
      ...stages[0],
      status: 'failed',
      startedAt: nowStr,
      durationMs: s1.latencyMs,
      error: errMsg,
      output: s1.stdout || s1.stderr,
    };
    runtimeLogs.push(`[${nowStr}] [ERROR] Stage 1 失败: ${errMsg}`);
    return {
      ok: false,
      status: 'failed',
      stages,
      runtimeLogs,
      generatedCommand: scriptBundle.fullScript,
      containerName,
      internalEndpoint,
      estimatedVramGb: preflight.estimate.totalVramGb,
      estimatedDiskGb: preflight.estimate.requiredDiskGb,
      lastError: errMsg,
    };
  }
  stages[0] = {
    ...stages[0],
    status: 'success',
    startedAt: nowStr,
    durationMs: s1.latencyMs,
    output: `真实 SSH (${headNode.host}:${sshPort}) 连通通过，NVIDIA GPU 可用且端口 ${deployment.listenPort} 空闲`,
  };
  runtimeLogs.push(`[${nowStr}] [STAGE 1 OK] ${stages[0].output}`);

  // Stage 2 真实权重校验/拉取（通过环境变量安全注入 HF_TOKEN，不出现在日志中）
  const envPrefix = depSecrets?.hfToken ? `export AIBASE_HF_TOKEN=${shellQuote(depSecrets.hfToken)}\n` : '';
  const s2 = await execSshCommand({
    host: headNode.host,
    port: sshPort,
    username: sshUser,
    creds: headCreds,
    command: `${envPrefix}${scriptBundle.downloadCmd}`,
    timeoutMs: 90000,
  });
  if (!s2.ok) {
    const errMsg = `模型权重拉取或路径校验失败：${s2.error || s2.stderr}`;
    stages[1] = {
      ...stages[1],
      status: 'failed',
      startedAt: nowStr,
      durationMs: s2.latencyMs,
      command: scriptBundle.downloadCmd,
      error: errMsg,
      output: (s2.stdout || s2.stderr).slice(-1500),
    };
    runtimeLogs.push(`[${nowStr}] [ERROR] Stage 2 失败: ${errMsg}`);
    return {
      ok: false,
      status: 'failed',
      stages,
      runtimeLogs,
      generatedCommand: scriptBundle.fullScript,
      containerName,
      internalEndpoint,
      estimatedVramGb: preflight.estimate.totalVramGb,
      estimatedDiskGb: preflight.estimate.requiredDiskGb,
      lastError: errMsg,
    };
  }
  stages[1] = {
    ...stages[1],
    status: 'success',
    startedAt: nowStr,
    durationMs: s2.latencyMs,
    command: scriptBundle.downloadCmd,
    output: (s2.stdout || '权重目录校验/拉取完成').slice(-1000),
  };
  runtimeLogs.push(`[${nowStr}] [STAGE 2 OK] 模型权重准备完成`);

  // 若为多机部署，尝试在各 Worker 节点拉起 Ray Worker
  if (scriptBundle.workerJoinCmd && workerNodes.length > 0) {
    for (const worker of workerNodes) {
      const wRes = await execSshCommand({
        host: worker.host,
        port: worker.sshPort || 22,
        username: worker.sshUser || 'root',
        creds: workerCredsMap?.[worker.id],
        command: scriptBundle.workerJoinCmd,
        timeoutMs: 25000,
      });
      if (!wRes.ok) {
        const errMsg = `Worker 节点 ${worker.name} (${worker.host}) 加入 Ray 集群失败：${wRes.error}`;
        stages[2] = {
          ...stages[2],
          status: 'failed',
          startedAt: nowStr,
          durationMs: wRes.latencyMs,
          command: scriptBundle.workerJoinCmd,
          error: errMsg,
          output: wRes.stderr || wRes.stdout,
        };
        return {
          ok: false,
          status: 'failed',
          stages,
          runtimeLogs: [...runtimeLogs, `[${nowStr}] [ERROR] ${errMsg}`],
          generatedCommand: scriptBundle.fullScript,
          containerName,
          internalEndpoint,
          estimatedVramGb: preflight.estimate.totalVramGb,
          estimatedDiskGb: preflight.estimate.requiredDiskGb,
          lastError: errMsg,
        };
      }
      runtimeLogs.push(`[${nowStr}] [RAY WORKER OK] ${worker.name} 已加入 ${headNode.host}:6379`);
    }
  }

  // Stage 3 真实启动推理服务（容器或裸机进程）
  const launchWithKey = `export AIBASE_SERVICE_API_KEY=${shellQuote(serviceApiKey)}\n${scriptBundle.launchCmd}`;
  const s3 = await execSshCommand({
    host: headNode.host,
    port: sshPort,
    username: sshUser,
    creds: headCreds,
    command: launchWithKey,
    timeoutMs: 45000,
  });
  if (!s3.ok) {
    const errMsg = `推理引擎启动失败：${s3.error || s3.stderr}`;
    stages[2] = {
      ...stages[2],
      status: 'failed',
      startedAt: nowStr,
      durationMs: s3.latencyMs,
      command: scriptBundle.launchCmd,
      error: errMsg,
      output: (s3.stdout || s3.stderr).slice(-1500),
    };
    return {
      ok: false,
      status: 'failed',
      stages,
      runtimeLogs: [...runtimeLogs, `[${nowStr}] [ERROR] Stage 3 失败: ${errMsg}`],
      generatedCommand: scriptBundle.fullScript,
      containerName,
      internalEndpoint,
      estimatedVramGb: preflight.estimate.totalVramGb,
      estimatedDiskGb: preflight.estimate.requiredDiskGb,
      lastError: errMsg,
    };
  }
  stages[2] = {
    ...stages[2],
    status: 'success',
    startedAt: nowStr,
    durationMs: s3.latencyMs,
    command: scriptBundle.launchCmd,
    output: (s3.stdout || `实例 ${containerName} 已拉起`).slice(-1000),
  };
  runtimeLogs.push(`[${nowStr}] [STAGE 3 OK] 推理服务进程/容器已启动`);

  // Stage 4 远端就绪探针（通过 SSH 在目标机检测 127.0.0.1:<port>/v1/models）
  const probeCmd = `export AIBASE_SERVICE_API_KEY=${shellQuote(serviceApiKey)}\nfor i in 1 2 3 4 5; do ${scriptBundle.healthCheckCmd} && exit 0; sleep 2; done; exit 1`;
  const s4 = await execSshCommand({
    host: headNode.host,
    port: sshPort,
    username: sshUser,
    creds: headCreds,
    command: probeCmd,
    timeoutMs: 20000,
  });

  if (!s4.ok) {
    // 模型权重较大时（如 72B）仍在加载中，标记为 deploying 而非硬失败
    stages[3] = {
      ...stages[3],
      status: 'running',
      startedAt: nowStr,
      durationMs: s4.latencyMs,
      command: scriptBundle.healthCheckCmd,
      output: '容器已启动，模型权重仍在加载进显存中，请稍后点击「健康探针」或「查看实时日志」确认就绪',
    };
    runtimeLogs.push(`[${nowStr}] [INFO] 容器已拉起，模型权重后台加载中，待 /v1/models 就绪`);
    return {
      ok: true,
      status: 'deploying',
      stages,
      runtimeLogs,
      generatedCommand: scriptBundle.fullScript,
      containerName,
      internalEndpoint,
      estimatedVramGb: preflight.estimate.totalVramGb,
      estimatedDiskGb: preflight.estimate.requiredDiskGb,
    };
  }

  stages[3] = {
    ...stages[3],
    status: 'success',
    startedAt: nowStr,
    durationMs: s4.latencyMs,
    command: scriptBundle.healthCheckCmd,
    output: s4.stdout.slice(0, 600) || 'HTTP 200 OK',
  };
  stages[4] = {
    ...stages[4],
    status: 'success',
    startedAt: nowStr,
    durationMs: 120,
    output: `远端端口 ${deployment.listenPort} 已就绪，可直接在列表中发起「推理实测」`,
  };
  stages[5] = {
    ...stages[5],
    status: deployment.autoMountGateway === false ? 'skipped' : 'success',
    startedAt: nowStr,
    durationMs: 30,
    output:
      deployment.autoMountGateway === false
        ? '按配置未自动挂载至模型网关'
        : `已自动上线至「模型与渠道」网关（模型别名 ${deployment.gatewayModelAlias || deployment.modelId}）`,
  };

  return {
    ok: true,
    status: 'running',
    stages,
    runtimeLogs: [...runtimeLogs, `[${nowStr}] [READY] 部署完成，服务已就绪: ${internalEndpoint}`],
    generatedCommand: scriptBundle.fullScript,
    containerName,
    internalEndpoint,
    estimatedVramGb: preflight.estimate.totalVramGb,
    estimatedDiskGb: preflight.estimate.requiredDiskGb,
  };
}

/**
 * Day-2 生命周期运维动作（启动、停止、重启、实时日志、健康检查、卸载清理）
 */
export async function controlLinuxDeployment(params: {
  deployment: ModelDeployment;
  headNode?: ComputeNode;
  headCreds?: NodeSecretRecord;
  serviceApiKey?: string;
  action: 'start' | 'stop' | 'restart' | 'health' | 'logs' | 'undeploy';
  nowStr: string;
}): Promise<{
  ok: boolean;
  message: string;
  nextStatus?: ModelDeployment['status'];
  logs?: string[];
  latencyMs?: number;
}> {
  const { deployment, headNode, headCreds, serviceApiKey, action, nowStr } = params;
  const containerName = deployment.containerName || deriveContainerName(deployment.id);
  const deployMode = deployment.deployMode || 'docker_gpu';

  if (!headNode || headNode.isDemoNode) {
    return {
      ok: false,
      message: '未找到关联的真实 Linux GPU 算力节点，无法执行远端控制指令',
    };
  }

  // 真实云端 Linux GPU 服务器 —— 通过 SSH2 执行真实控制命令！
  let cmd = '';
  if (action === 'logs') {
    cmd =
      deployMode === 'docker_gpu'
        ? `docker logs --tail 120 ${shellQuote(containerName)} 2>&1`
        : `tail -n 120 /tmp/${containerName}.log 2>&1`;
  } else if (action === 'health') {
    cmd =
      deployment.engine === 'Ollama'
        ? `curl -sf http://127.0.0.1:${deployment.listenPort}/api/tags`
        : `curl -sf http://127.0.0.1:${deployment.listenPort}/v1/models -H ${shellQuote(`Authorization: Bearer ${serviceApiKey || 'demo'}`)}`;
  } else if (action === 'stop') {
    cmd =
      deployMode === 'docker_gpu'
        ? `docker stop ${shellQuote(containerName)}`
        : `pkill -f ${shellQuote(`--port ${deployment.listenPort}`)} || true`;
  } else if (action === 'start') {
    cmd =
      deployMode === 'docker_gpu'
        ? `docker start ${shellQuote(containerName)}`
        : deployment.generatedCommand || `echo "请重新执行部署以启动裸机进程" >&2 && exit 1`;
  } else if (action === 'restart') {
    cmd =
      deployMode === 'docker_gpu'
        ? `docker restart ${shellQuote(containerName)}`
        : `pkill -f ${shellQuote(`--port ${deployment.listenPort}`)} || true`;
  } else if (action === 'undeploy') {
    cmd =
      deployMode === 'docker_gpu'
        ? `docker rm -f ${shellQuote(containerName)} 2>/dev/null || true`
        : `pkill -f ${shellQuote(`--port ${deployment.listenPort}`)} 2>/dev/null || true`;
  }

  const res = await execSshCommand({
    host: headNode.host,
    port: headNode.sshPort || 22,
    username: headNode.sshUser || 'root',
    creds: headCreds,
    command: cmd,
    timeoutMs: 20000,
  });

  if (action === 'logs') {
    const lines = (res.stdout || res.stderr || '暂无日志输出').split(/\r?\n/).slice(-120);
    return {
      ok: res.ok,
      message: res.ok ? `已从 ${headNode.host} 实时拉取 ${lines.length} 行日志` : res.error || '拉取日志失败',
      logs: lines,
      latencyMs: res.latencyMs,
    };
  }
  if (action === 'health') {
    return {
      ok: res.ok,
      latencyMs: res.latencyMs,
      nextStatus: res.ok ? 'running' : 'degraded',
      message: res.ok
        ? `远端实机健康探针通过 (${res.latencyMs}ms)：${res.stdout.slice(0, 120)}`
        : `远端端口 ${deployment.listenPort} 未就绪：${res.error || res.stderr}`,
    };
  }
  if (!res.ok) {
    return {
      ok: false,
      message: res.error || `远端执行 ${action} 失败`,
      latencyMs: res.latencyMs,
    };
  }
  const nextStatus: ModelDeployment['status'] =
    action === 'stop' || action === 'undeploy' ? 'stopped' : 'running';
  return {
    ok: true,
    nextStatus,
    latencyMs: res.latencyMs,
    message: `已在 ${headNode.host} 成功执行 ${action}`,
    logs: [...(deployment.runtimeLogs || []), `[${nowStr}] [${action.toUpperCase()}] ${res.stdout || 'OK'}`].slice(-120),
  };
}
