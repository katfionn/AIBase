import type { PlatformDatabase } from '../types/platform.ts';
import { normalizeModelConfig } from '../utils/modelConfigRegistry.ts';

function nowStr(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * 生产环境初始化空库：
 * 严禁注入演示 GPU 集群、虚拟业务线、伪造调用日志或演示 API Token。
 * 仅保留待首次认领的初始管理员占位记录，确保生产启动干净可控。
 */
export function createProductionBootstrapDatabase(): PlatformDatabase {
  const ts = nowStr();
  return {
    version: 5,
    updatedAt: ts,
    users: [
      {
        id: 'u_admin',
        email: 'admin@aibase.internal',
        name: '系统管理员',
        department: '平台运维中心',
        role: 'admin',
        status: 'invited',
        hasPassword: false,
        createdAt: ts,
      },
    ],
    notifications: [],
    models: [],
    channels: [],
    capabilities: [],
    presets: [],
    simpleApps: [],
    workflowApps: [],
    pipelineApps: [],
    chatApps: [],
    businessLines: [],
    tasks: [],
    guardrailRules: [],
    guardrailLogs: [],
    computeNodes: [],
    trainingJobs: [],
    deployments: [],
    evaluations: [],
    evaluators: [],
    knowledgeBases: [],
    datasets: [],
    alertRules: [],
    alertLogs: [],
  };
}

/**
 * 生产库合并与兼容性补齐（严禁在生产态回填任何演示数据）
 */
export function hydrateProductionDatabase(raw: Partial<PlatformDatabase>): PlatformDatabase {
  const base = createProductionBootstrapDatabase();
  return {
    version: typeof raw.version === 'number' ? Math.max(raw.version, base.version) : base.version,
    updatedAt: raw.updatedAt || base.updatedAt,
    users: Array.isArray(raw.users) && raw.users.length > 0 ? raw.users : base.users,
    notifications: Array.isArray(raw.notifications) ? raw.notifications : [],
    models: Array.isArray(raw.models)
      ? raw.models.filter((m) => m && m.id).map((m) => normalizeModelConfig(m))
      : [],
    channels: Array.isArray(raw.channels) ? raw.channels : [],
    capabilities: Array.isArray(raw.capabilities) ? raw.capabilities : [],
    presets: Array.isArray(raw.presets) ? raw.presets : [],
    simpleApps: Array.isArray(raw.simpleApps) ? raw.simpleApps : [],
    workflowApps: Array.isArray(raw.workflowApps) ? raw.workflowApps : [],
    pipelineApps: Array.isArray(raw.pipelineApps) ? raw.pipelineApps : [],
    chatApps: Array.isArray(raw.chatApps) ? raw.chatApps : [],
    businessLines: Array.isArray(raw.businessLines) ? raw.businessLines : [],
    tasks: Array.isArray(raw.tasks) ? raw.tasks : [],
    guardrailRules: Array.isArray(raw.guardrailRules) ? raw.guardrailRules : [],
    guardrailLogs: Array.isArray(raw.guardrailLogs) ? raw.guardrailLogs : [],
    // 生产库显式剔除演示沙盒节点，防止任何旧快照的演示节点混入生产集群
    computeNodes: Array.isArray(raw.computeNodes)
      ? raw.computeNodes.filter((n) => !n.isDemoNode)
      : [],
    trainingJobs: Array.isArray(raw.trainingJobs) ? raw.trainingJobs : [],
    deployments: Array.isArray(raw.deployments) ? raw.deployments : [],
    evaluations: Array.isArray(raw.evaluations) ? raw.evaluations : [],
    evaluators: Array.isArray(raw.evaluators) ? raw.evaluators : [],
    knowledgeBases: Array.isArray(raw.knowledgeBases) ? raw.knowledgeBases : [],
    datasets: Array.isArray(raw.datasets) ? raw.datasets : [],
    alertRules: Array.isArray(raw.alertRules) ? raw.alertRules : [],
    alertLogs: Array.isArray(raw.alertLogs) ? raw.alertLogs : [],
  };
}
