import React, { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import type {
  PlatformDatabase,
  UserAccount,
  NotificationChannel,
  ModelConfig,
  ModelProviderChannel,
  AICapability,
  PromptPreset,
  SimpleApp,
  WorkflowApp,
  PipelineApp,
  ChatApp,
  BusinessLine,
  TaskRecord,
  GuardrailRule,
  GuardrailAuditLog,
  ComputeNode,
  ModelTrainingJob,
  ModelDeployment,
  ModelEvaluationJob,
  EvaluationEvaluatorTemplate,
  EvalLaunchIntent,
  KnowledgeBase,
  KnowledgeChunk,
  KnowledgeDoc,
  Dataset,
  DatasetSample,
  AlertRule,
  AlertDispatchLog,
} from '../types/platform';
import { splitDocumentIntoChunks } from '../utils/ragChunker';
import { createProductionBootstrapDatabase } from '../data/productionBootstrap';
import {
  RuntimeMode,
  type AuthSession,
  type BootstrapStatus,
  detectRuntimeEnvironment,
  fetchBootstrapStatus,
  fetchDatabase,
  logoutSession,
  persistDatabase,
  resetDatabase,
  submitEvaluationHumanReview,
  updateUserProfileApi,
  changeUserPasswordApi,
} from '../services/dataAdapter';
import { applyModelGovernanceCascade } from '../utils/modelGovernance';
import {
  getLocalDirStatus,
  pickLocalDataDirectory,
  readDatabaseFromBoundDir,
  requestBoundDirPermission,
  unbindLocalDataDirectory,
  writeDatabaseToBoundDir,
  type LocalDirStatus,
} from '../services/localDirStorage';
import {
  exportBrowserVectorsSnapshot,
  syncAllKnowledgeBasesToBrowserVectors,
  type BrowserVectorStats,
} from '../services/demoVectorStore';
import { aggregateEvaluationJob } from '../utils/evaluationEngine';
import { registerDemoBrowserApiBridge } from '../services/demoLocalApiEngine';
import { exportDatabaseToFile, parseImportedDatabase, hydrateDatabase } from '../services/localDb';
import { formatDateTime } from '../utils/formatDate';
import { getAppEndpoints, type AppType } from '../types/platform';

interface PlatformContextValue {
  db: PlatformDatabase;
  loading: boolean;
  runtimeMode: RuntimeMode;
  hasDemoBundle: boolean;
  bootstrapStatus: BootstrapStatus | null;
  localDirStatus: LocalDirStatus;
  browserVectorStats: BrowserVectorStats;
  syncBrowserVectorsNow: () => Promise<BrowserVectorStats>;
  currentUser: UserAccount | null;
  setCurrentUser: (user: UserAccount | null) => void;
  completeAuthSession: (session: AuthSession) => Promise<void>;
  refreshBootstrapStatus: () => Promise<void>;
  bindLocalDir: () => Promise<{ ok: boolean; dirName?: string; loadedFromDir?: boolean; error?: string }>;
  reauthorizeLocalDir: () => Promise<{ ok: boolean; error?: string }>;
  unbindLocalDir: () => Promise<void>;
  syncNowToLocalDir: () => Promise<{ ok: boolean; error?: string }>;
  logout: () => void;
  updateCurrentUserProfile: (patch: { name: string; avatarUrl?: string }) => Promise<UserAccount>;
  changeCurrentUserPassword: (oldPassword: string, newPassword: string) => Promise<void>;
  updateDb: (updater: (prev: PlatformDatabase) => PlatformDatabase) => void;
  // 便捷实体操作（保持跨模块数据闭环）
  inviteUser: (email: string, name: string, department: string, role: UserAccount['role']) => void;
  toggleUserStatus: (userId: string) => void;
  deleteUser: (userId: string) => void;
  upsertNotification: (channel: Omit<NotificationChannel, 'id' | 'createdAt'> & { id?: number }) => NotificationChannel;
  deleteNotification: (id: number) => void;
  upsertModel: (model: ModelConfig) => void;
  upsertModelsBatch: (models: ModelConfig[]) => void;
  toggleModelEnabled: (modelId: string) => void;
  deleteModel: (modelId: string) => void;
  upsertChannel: (channel: Omit<ModelProviderChannel, 'id'> & { id?: number }) => void;
  deleteChannel: (id: number) => void;
  adjustChannelPriority: (id: number, delta: number) => void;
  upsertCapability: (cap: Omit<AICapability, 'createTime' | 'updateTime'> & { createTime?: string }) => void;
  deleteCapability: (id: string) => void;
  upsertPreset: (preset: Omit<PromptPreset, 'id' | 'createTime'> & { id?: string }) => void;
  deletePreset: (id: string) => void;
  upsertSimpleApp: (app: SimpleApp) => void;
  deleteSimpleApp: (id: string) => void;
  upsertWorkflowApp: (app: WorkflowApp) => void;
  deleteWorkflowApp: (id: string) => void;
  upsertPipelineApp: (app: PipelineApp) => void;
  deletePipelineApp: (id: string) => void;
  upsertChatApp: (app: ChatApp) => void;
  deleteChatApp: (id: string) => void;
  upsertBusinessLine: (biz: BusinessLine) => void;
  deleteBusinessLine: (id: string) => void;
  setAppAuthorizedBizLines: (appId: string, appType: AppType, bizLineIds: string[]) => void;
  appendTask: (task: TaskRecord) => void;
  retryFailedTask: (taskId: string) => TaskRecord | null;
  upsertGuardrailRule: (rule: Omit<GuardrailRule, 'id' | 'updateTime' | 'hitCount'> & { id?: string; hitCount?: number }) => void;
  toggleGuardrailRule: (id: string) => void;
  deleteGuardrailRule: (id: string) => void;
  recordGuardrailHits: (ruleIds: string[]) => void;
  appendGuardrailAuditLog: (log: Omit<GuardrailAuditLog, 'id' | 'timestamp'>) => void;
  upsertComputeNode: (node: Omit<ComputeNode, 'id' | 'lastHeartbeatAt'> & { id?: string; lastHeartbeatAt?: string }) => void;
  deleteComputeNode: (id: string) => void;
  createTrainingJob: (job: Omit<ModelTrainingJob, 'id' | 'createdAt' | 'updatedAt'>) => void;
  updateTrainingJobStatus: (id: string, status: ModelTrainingJob['status'], extra?: Partial<ModelTrainingJob>) => void;
  registerTrainedModel: (jobId: string) => void;
  deleteTrainingJob: (id: string) => void;
  upsertDeployment: (dep: Omit<ModelDeployment, 'id' | 'createdAt' | 'updatedAt'> & { id?: string; createdAt?: string }) => void;
  updateDeploymentStatus: (id: string, status: ModelDeployment['status']) => void;
  mountDeploymentToChannel: (depId: string) => void;
  deleteDeployment: (id: string) => void;
  createEvaluationJob: (ev: Omit<ModelEvaluationJob, 'id' | 'createdAt'>) => ModelEvaluationJob;
  updateEvaluationJob: (ev: ModelEvaluationJob) => void;
  saveEvaluationHumanReview: (
    evalId: string,
    payload: {
      caseId?: string;
      verdict?: 'pass' | 'fail' | 'needs_fix';
      preferredModelId?: string;
      gsbVerdict?: 'better' | 'same' | 'worse';
      blindVoted?: boolean;
      defectTags?: string[];
      score?: number;
      correctedAnswer?: string;
      note?: string;
      revealBlind?: boolean;
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  revealBlindEvaluation: (evalId: string) => Promise<{ ok: boolean; error?: string }>;
  reflowEvaluationCaseToDataset: (
    evalId: string,
    caseId: string,
    datasetId: string,
    override?: { output?: string; rejectedOutput?: string; quality?: DatasetSample['quality'] }
  ) => boolean;
  deleteEvaluationJob: (id: string) => void;
  upsertEvaluator: (
    ev: Omit<EvaluationEvaluatorTemplate, 'id' | 'updatedAt'> & { id?: string }
  ) => EvaluationEvaluatorTemplate;
  deleteEvaluator: (id: string) => void;
  pendingEvalLaunch: EvalLaunchIntent | null;
  launchEvaluationWithIntent: (intent: EvalLaunchIntent) => void;
  consumeEvalLaunchIntent: () => EvalLaunchIntent | null;
  refreshFromServer: () => Promise<void>;
  upsertKnowledgeBase: (kb: Omit<KnowledgeBase, 'id' | 'updatedAt' | 'docs'> & { id?: string; docs?: KnowledgeDoc[] }) => void;
  deleteKnowledgeBase: (id: string) => void;
  addKnowledgeDoc: (kbId: string, doc: Omit<KnowledgeDoc, 'id' | 'updatedAt' | 'chunkCount'>) => void;
  updateKnowledgeDoc: (kbId: string, docId: string, patch: Partial<KnowledgeDoc>) => void;
  deleteKnowledgeDoc: (kbId: string, docId: string) => void;
  upsertKnowledgeChunk: (kbId: string, docId: string, chunk: Partial<KnowledgeChunk> & { content: string; id?: string }) => void;
  toggleKnowledgeChunk: (kbId: string, docId: string, chunkId: string) => void;
  deleteKnowledgeChunk: (kbId: string, docId: string, chunkId: string) => void;
  toggleChatAppKnowledgeBase: (chatAppId: string, kbId: string) => void;
  upsertDataset: (ds: Omit<Dataset, 'id' | 'updatedAt' | 'samples'> & { id?: string; samples?: DatasetSample[] }) => void;
  deleteDataset: (id: string) => void;
  addDatasetSample: (datasetId: string, sample: Omit<DatasetSample, 'id' | 'createdAt'>) => void;
  updateDatasetSample: (datasetId: string, sampleId: string, patch: Partial<DatasetSample>) => void;
  batchUpdateDatasetSamples: (datasetId: string, sampleIds: string[], patch: Partial<DatasetSample>) => void;
  batchDeleteDatasetSamples: (datasetId: string, sampleIds: string[]) => void;
  batchImportDatasetSamples: (datasetId: string, samples: Omit<DatasetSample, 'id' | 'createdAt'>[], markTaskIds?: string[]) => void;
  deleteDatasetSample: (datasetId: string, sampleId: string) => void;
  publishDatasetVersion: (datasetId: string, note: string) => void;
  flowTaskToDataset: (taskId: string, datasetId: string, override?: { output?: string; rejectedOutput?: string; quality?: DatasetSample['quality'] }) => void;
  upsertAlertRule: (rule: Omit<AlertRule, 'id' | 'createdAt'> & { id?: string }) => void;
  toggleAlertRule: (id: string) => void;
  deleteAlertRule: (id: string) => void;
  dispatchTaskAlert: (task: TaskRecord, manualChannelId?: number) => AlertDispatchLog[];
  exportSnapshot: () => void;
  importSnapshot: (rawJson: string) => Promise<void>;
  resetAllData: () => Promise<void>;
}

const PlatformContext = createContext<PlatformContextValue | null>(null);

const nowStr = () => formatDateTime();

export function PlatformProvider({ children }: { children: React.ReactNode }) {
  const [db, setDb] = useState<PlatformDatabase>(() => createProductionBootstrapDatabase());
  const dbRef = useRef<PlatformDatabase>(db);
  dbRef.current = db;

  const [loading, setLoading] = useState(true);
  const [runtimeMode, setRuntimeMode] = useState<RuntimeMode>('production');
  const [hasDemoBundle, setHasDemoBundle] = useState(false);
  const [bootstrapStatus, setBootstrapStatus] = useState<BootstrapStatus | null>(null);
  const [localDirStatus, setLocalDirStatus] = useState<LocalDirStatus>({
    supported: false,
    bound: false,
    dirName: null,
    permission: 'none',
    lastSyncedAt: null,
    fileName: 'aibase-demo-db.json',
  });
  const [browserVectorStats, setBrowserVectorStats] = useState<BrowserVectorStats>({
    engineName: '浏览器 IndexedDB 向量索引',
    dimension: 256,
    totalVectors: 0,
    kbCounts: {},
    storageKbApprox: 0,
    indexedDbReady: false,
  });
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [pendingEvalLaunch, setPendingEvalLaunch] = useState<EvalLaunchIntent | null>(null);
  const pendingEvalLaunchRef = useRef<EvalLaunchIntent | null>(null);
  pendingEvalLaunchRef.current = pendingEvalLaunch;

  useEffect(() => {
    let active = true;
    let unregisterBridge: (() => void) | null = null;

    (async () => {
      const env = await detectRuntimeEnvironment();
      if (!active) return;
      setRuntimeMode(env.mode);
      setHasDemoBundle(env.hasDemoBundle);

      if (env.mode === 'demo') {
        const [loaded, dirStat] = await Promise.all([fetchDatabase('demo'), getLocalDirStatus()]);
        if (!active) return;
        setDb(loaded);
        dbRef.current = loaded;
        setLocalDirStatus(dirStat);
        // 同步知识库至浏览器本地 IndexedDB 向量索引
        syncAllKnowledgeBasesToBrowserVectors(loaded.knowledgeBases || [])
          .then((stats) => {
            if (active) setBrowserVectorStats(stats);
          })
          .catch(() => {});
        // 挂载纯前端本地 /v1/* 开放 API 引擎（零后端运行，支持浏览页内实测与 window.aibaseLocalApi）
        unregisterBridge = registerDemoBrowserApiBridge(
          () => dbRef.current,
          (next) => {
            dbRef.current = next;
            setDb(next);
            void persistDatabase('demo', next);
          }
        );
        const defaultDemoAdmin =
          loaded.users.find((u) => u.role === 'admin' && u.status === 'active') || loaded.users[0] || null;
        setCurrentUser(defaultDemoAdmin);
        setLoading(false);
        return;
      }

      // 生产全栈模式：严格鉴权，未登录前绝不拉取 /api/db，也不自动登录
      try {
        const boot = await fetchBootstrapStatus('production');
        if (!active) return;
        setBootstrapStatus(boot);
      } catch {
        if (!active) return;
        setBootstrapStatus({
          needsAdminClaim: env.needsAdminClaim,
          hasEnvPasscode: false,
          defaultAdminEmail: 'admin@aibase.internal',
        });
      }
      setDb(createProductionBootstrapDatabase());
      setCurrentUser(null);
      setLoading(false);
    })();

    return () => {
      active = false;
      unregisterBridge?.();
    };
  }, []);

  const refreshBootstrapStatus = useCallback(async () => {
    if (runtimeMode !== 'production') return;
    try {
      const boot = await fetchBootstrapStatus('production');
      setBootstrapStatus(boot);
    } catch {
      // ignore
    }
  }, [runtimeMode]);

  const updateDb = useCallback(
    (updater: (prev: PlatformDatabase) => PlatformDatabase) => {
      setDb((prev) => {
        const next = { ...updater(prev), updatedAt: nowStr() };
        dbRef.current = next;
        void persistDatabase(runtimeMode, next);
        return next;
      });
    },
    [runtimeMode]
  );

  const completeAuthSession = useCallback(
    async (session: AuthSession) => {
      if (runtimeMode === 'production') {
        const loaded = await fetchDatabase('production');
        dbRef.current = loaded;
        setDb(loaded);
        setCurrentUser(session.user);
        setBootstrapStatus((prev) => (prev ? { ...prev, needsAdminClaim: false } : null));
        return;
      }
      updateDb((prev) => ({
        ...prev,
        users: prev.users.map((u) => (u.id === session.user.id ? session.user : u)),
      }));
      setCurrentUser(session.user);
    },
    [runtimeMode, updateDb]
  );

  // Demo 模式下知识库变动时自动重建浏览器本地向量索引
  useEffect(() => {
    if (runtimeMode !== 'demo' || loading) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      syncAllKnowledgeBasesToBrowserVectors(db.knowledgeBases || [])
        .then((stats) => {
          if (!cancelled) setBrowserVectorStats(stats);
        })
        .catch(() => {});
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [runtimeMode, loading, db.knowledgeBases]);

  const syncBrowserVectorsNow = useCallback(async () => {
    const stats = await syncAllKnowledgeBasesToBrowserVectors(dbRef.current.knowledgeBases || []);
    setBrowserVectorStats(stats);
    return stats;
  }, []);

  const bindLocalDir = useCallback(async () => {
    const picked = await pickLocalDataDirectory();
    if (!picked.ok) {
      return { ok: false, error: picked.error };
    }
    const existing = await readDatabaseFromBoundDir();
    let loadedFromDir = false;
    if (existing && Array.isArray((existing as PlatformDatabase).users)) {
      const hydrated = hydrateDatabase(existing as PlatformDatabase);
      dbRef.current = hydrated;
      setDb(hydrated);
      await persistDatabase('demo', hydrated);
      const stats = await syncAllKnowledgeBasesToBrowserVectors(hydrated.knowledgeBases || []);
      setBrowserVectorStats(stats);
      loadedFromDir = true;
    } else {
      const vecSnap = await exportBrowserVectorsSnapshot();
      await writeDatabaseToBoundDir(dbRef.current, vecSnap as unknown as Array<Record<string, unknown>>);
    }
    const nextStatus = await getLocalDirStatus();
    setLocalDirStatus(nextStatus);
    return { ok: true, dirName: picked.dirName, loadedFromDir };
  }, []);

  const reauthorizeLocalDir = useCallback(async () => {
    const granted = await requestBoundDirPermission();
    const nextStatus = await getLocalDirStatus();
    setLocalDirStatus(nextStatus);
    if (!granted) return { ok: false, error: '未授予目录读写权限' };
    const vecSnap = await exportBrowserVectorsSnapshot();
    await writeDatabaseToBoundDir(dbRef.current, vecSnap as unknown as Array<Record<string, unknown>>);
    setLocalDirStatus(await getLocalDirStatus());
    return { ok: true };
  }, []);

  const unbindLocalDir = useCallback(async () => {
    await unbindLocalDataDirectory();
    setLocalDirStatus(await getLocalDirStatus());
  }, []);

  const syncNowToLocalDir = useCallback(async () => {
    const vecSnap = await exportBrowserVectorsSnapshot();
    const ok = await writeDatabaseToBoundDir(dbRef.current, vecSnap as unknown as Array<Record<string, unknown>>);
    setLocalDirStatus(await getLocalDirStatus());
    return ok ? { ok: true } : { ok: false, error: '目录写入失败，请重新授权' };
  }, []);

  const logout = useCallback(() => {
    void logoutSession(runtimeMode);
    setCurrentUser(null);
    if (runtimeMode === 'production') {
      const empty = createProductionBootstrapDatabase();
      dbRef.current = empty;
      setDb(empty);
      void refreshBootstrapStatus();
    }
  }, [runtimeMode, refreshBootstrapStatus]);

  const inviteUser = useCallback(
    (email: string, name: string, department: string, role: UserAccount['role']) => {
      const cleanEmail = email.replace(/\s+/g, '').toLowerCase();
      updateDb((prev) => ({
        ...prev,
        users: [
          {
            id: `u_${Date.now().toString().slice(-6)}`,
            email: cleanEmail,
            name: name.trim(),
            department: department.trim() || '未分配部门',
            role,
            status: 'invited',
            hasPassword: false,
            createdAt: nowStr(),
          },
          ...prev.users,
        ],
      }));
    },
    [updateDb]
  );

  const toggleUserStatus = useCallback(
    (userId: string) => {
      updateDb((prev) => ({
        ...prev,
        users: prev.users.map((u) => {
          if (u.id !== userId) return u;
          if (u.status === 'disabled') return { ...u, status: u.hasPassword ? 'active' : 'invited' };
          return { ...u, status: 'disabled' };
        }),
      }));
    },
    [updateDb]
  );

  const deleteUser = useCallback(
    (userId: string) => {
      updateDb((prev) => ({
        ...prev,
        users: prev.users.filter((u) => u.id !== userId || u.role === 'admin'),
      }));
    },
    [updateDb]
  );

  const upsertNotification = useCallback(
    (channel: Omit<NotificationChannel, 'id' | 'createdAt'> & { id?: number }): NotificationChannel => {
      let saved!: NotificationChannel;
      updateDb((prev) => {
        if (channel.id) {
          const existing = prev.notifications.find((n) => n.id === channel.id);
          saved = {
            ...channel,
            id: channel.id,
            createdAt: existing?.createdAt || nowStr(),
          };
          return {
            ...prev,
            notifications: prev.notifications.map((n) => (n.id === channel.id ? saved : n)),
          };
        }
        const nextId = prev.notifications.reduce((max, n) => Math.max(max, n.id), 1000) + 1;
        saved = {
          ...channel,
          id: nextId,
          createdAt: nowStr(),
          config:
            channel.type === 'wecom'
              ? {
                  ...channel.config,
                  callbackUrl: channel.config.callbackUrl || `https://api.aibase.internal/v1/webhook/wecom/${nextId}`,
                }
              : channel.config,
        };
        return {
          ...prev,
          notifications: [saved, ...prev.notifications],
        };
      });
      return saved;
    },
    [updateDb]
  );

  const deleteNotification = useCallback(
    (id: number) => {
      updateDb((prev) => ({
        ...prev,
        notifications: prev.notifications.filter((n) => n.id !== id),
      }));
    },
    [updateDb]
  );

  const updateCurrentUserProfile = useCallback(
    async (patch: { name: string; avatarUrl?: string }): Promise<UserAccount> => {
      if (!currentUser) throw new Error('当前未登录');
      const updated = await updateUserProfileApi(runtimeMode, currentUser, patch);
      setCurrentUser(updated);
      updateDb((prev) => ({
        ...prev,
        users: prev.users.map((u) => (u.id === updated.id ? { ...u, name: updated.name, avatarUrl: updated.avatarUrl } : u)),
      }));
      return updated;
    },
    [currentUser, runtimeMode, updateDb]
  );

  const changeCurrentUserPassword = useCallback(
    async (oldPassword: string, newPassword: string): Promise<void> => {
      if (!currentUser) throw new Error('当前未登录');
      await changeUserPasswordApi(runtimeMode, currentUser, oldPassword, newPassword);
    },
    [currentUser, runtimeMode]
  );

  const upsertModel = useCallback(
    (model: ModelConfig) => {
      updateDb((prev) => {
        const prevModel = prev.models.find((m) => m.id === model.id);
        const { nextDb } = applyModelGovernanceCascade(prev, prevModel, model, formatDateTime());
        return nextDb;
      });
    },
    [updateDb]
  );

  const upsertModelsBatch = useCallback(
    (models: ModelConfig[]) => {
      if (models.length === 0) return;
      updateDb((prev) => {
        let current = prev;
        const nowStr = formatDateTime();
        for (const model of models) {
          const prevModel = current.models.find((m) => m.id === model.id);
          current = applyModelGovernanceCascade(current, prevModel, model, nowStr).nextDb;
        }
        return current;
      });
    },
    [updateDb]
  );

  const toggleModelEnabled = useCallback(
    (modelId: string) => {
      updateDb((prev) => ({
        ...prev,
        models: prev.models.map((m) => (m.id === modelId ? { ...m, enabled: !m.enabled } : m)),
      }));
    },
    [updateDb]
  );

  const deleteModel = useCallback(
    (modelId: string) => {
      updateDb((prev) => ({
        ...prev,
        models: prev.models.filter((m) => m.id !== modelId),
        channels: prev.channels.map((ch) => ({
          ...ch,
          models: ch.models.filter((m) => m !== modelId),
        })),
      }));
    },
    [updateDb]
  );

  const upsertChannel = useCallback(
    (channel: Omit<ModelProviderChannel, 'id'> & { id?: number }) => {
      updateDb((prev) => {
        if (channel.id) {
          return {
            ...prev,
            channels: prev.channels.map((c) => (c.id === channel.id ? ({ ...channel, id: channel.id } as ModelProviderChannel) : c)),
          };
        }
        const nextId = prev.channels.reduce((max, c) => Math.max(max, c.id), 0) + 1;
        return {
          ...prev,
          channels: [{ ...channel, id: nextId } as ModelProviderChannel, ...prev.channels],
        };
      });
    },
    [updateDb]
  );

  const deleteChannel = useCallback(
    (id: number) => {
      updateDb((prev) => ({
        ...prev,
        channels: prev.channels.filter((c) => c.id !== id),
      }));
    },
    [updateDb]
  );

  const adjustChannelPriority = useCallback(
    (id: number, delta: number) => {
      updateDb((prev) => ({
        ...prev,
        channels: prev.channels.map((c) => (c.id === id ? { ...c, priority: Math.max(1, Math.min(99, c.priority + delta)) } : c)),
      }));
    },
    [updateDb]
  );

  const upsertCapability = useCallback(
    (cap: Omit<AICapability, 'createTime' | 'updateTime'> & { createTime?: string }) => {
      updateDb((prev) => {
        const exists = prev.capabilities.some((c) => c.id === cap.id);
        const ts = nowStr();
        const item: AICapability = {
          ...cap,
          createTime: cap.createTime || ts,
          updateTime: ts,
        };
        return {
          ...prev,
          capabilities: exists ? prev.capabilities.map((c) => (c.id === cap.id ? item : c)) : [item, ...prev.capabilities],
        };
      });
    },
    [updateDb]
  );

  const deleteCapability = useCallback(
    (id: string) => {
      updateDb((prev) => ({
        ...prev,
        capabilities: prev.capabilities.filter((c) => c.id !== id),
        // 级联一致性：下架并清空引用了已删除能力的简单应用/对话型应用，避免失效悬空引用
        simpleApps: prev.simpleApps.map((a) =>
          a.capability === id || a.config?.capabilityId === id
            ? {
                ...a,
                capability: '尚未配置',
                status: 'unpublished',
                config: a.config ? { ...a.config, capabilityId: '' } : null,
              }
            : a
        ),
        chatApps: prev.chatApps.map((a) =>
          a.capabilityId === id ? { ...a, capabilityId: '', status: 'unpublished' } : a
        ),
      }));
    },
    [updateDb]
  );

  const upsertPreset = useCallback(
    (preset: Omit<PromptPreset, 'id' | 'createTime'> & { id?: string }) => {
      updateDb((prev) => {
        if (preset.id) {
          return {
            ...prev,
            presets: prev.presets.map((p) => (p.id === preset.id ? { ...p, ...preset } : p)),
          };
        }
        const newPreset: PromptPreset = {
          ...preset,
          id: `preset_${Date.now().toString().slice(-6)}`,
          createTime: nowStr(),
        };
        return { ...prev, presets: [newPreset, ...prev.presets] };
      });
    },
    [updateDb]
  );

  const deletePreset = useCallback(
    (id: string) => {
      updateDb((prev) => ({
        ...prev,
        presets: prev.presets.filter((p) => p.id !== id),
      }));
    },
    [updateDb]
  );

  const upsertSimpleApp = useCallback(
    (app: SimpleApp) => {
      updateDb((prev) => {
        const exists = prev.simpleApps.some((a) => a.id === app.id);
        const stamped = { ...app, updateTime: nowStr() };
        return {
          ...prev,
          simpleApps: exists ? prev.simpleApps.map((a) => (a.id === app.id ? stamped : a)) : [stamped, ...prev.simpleApps],
        };
      });
    },
    [updateDb]
  );

  const deleteSimpleApp = useCallback(
    (id: string) => {
      updateDb((prev) => ({
        ...prev,
        simpleApps: prev.simpleApps.filter((a) => a.id !== id),
        businessLines: prev.businessLines.map((b) => {
          const nextConfigs = { ...b.apiConfigs };
          delete nextConfigs[id];
          return { ...b, appIds: b.appIds.filter((aid) => aid !== id), apiConfigs: nextConfigs };
        }),
      }));
    },
    [updateDb]
  );

  const upsertWorkflowApp = useCallback(
    (app: WorkflowApp) => {
      updateDb((prev) => {
        const exists = prev.workflowApps.some((a) => a.id === app.id);
        const stamped = { ...app, updateTime: nowStr() };
        return {
          ...prev,
          workflowApps: exists ? prev.workflowApps.map((a) => (a.id === app.id ? stamped : a)) : [stamped, ...prev.workflowApps],
        };
      });
    },
    [updateDb]
  );

  const deleteWorkflowApp = useCallback(
    (id: string) => {
      updateDb((prev) => ({
        ...prev,
        workflowApps: prev.workflowApps.filter((a) => a.id !== id),
        businessLines: prev.businessLines.map((b) => {
          const nextConfigs = { ...b.apiConfigs };
          delete nextConfigs[id];
          return { ...b, appIds: b.appIds.filter((aid) => aid !== id), apiConfigs: nextConfigs };
        }),
      }));
    },
    [updateDb]
  );

  const upsertPipelineApp = useCallback(
    (app: PipelineApp) => {
      updateDb((prev) => {
        const exists = prev.pipelineApps.some((a) => a.id === app.id);
        const stamped = { ...app, updateTime: nowStr() };
        return {
          ...prev,
          pipelineApps: exists ? prev.pipelineApps.map((a) => (a.id === app.id ? stamped : a)) : [stamped, ...prev.pipelineApps],
        };
      });
    },
    [updateDb]
  );

  const deletePipelineApp = useCallback(
    (id: string) => {
      updateDb((prev) => ({
        ...prev,
        pipelineApps: prev.pipelineApps.filter((a) => a.id !== id),
        businessLines: prev.businessLines.map((b) => {
          const nextConfigs = { ...b.apiConfigs };
          delete nextConfigs[id];
          return { ...b, appIds: b.appIds.filter((aid) => aid !== id), apiConfigs: nextConfigs };
        }),
      }));
    },
    [updateDb]
  );

  const upsertChatApp = useCallback(
    (app: ChatApp) => {
      updateDb((prev) => {
        const exists = prev.chatApps.some((a) => a.id === app.id);
        const stamped = { ...app, updateTime: nowStr() };
        return {
          ...prev,
          chatApps: exists ? prev.chatApps.map((a) => (a.id === app.id ? stamped : a)) : [stamped, ...prev.chatApps],
        };
      });
    },
    [updateDb]
  );

  const deleteChatApp = useCallback(
    (id: string) => {
      updateDb((prev) => ({
        ...prev,
        chatApps: prev.chatApps.filter((a) => a.id !== id),
        businessLines: prev.businessLines.map((b) => {
          const nextConfigs = { ...b.apiConfigs };
          delete nextConfigs[id];
          return { ...b, appIds: b.appIds.filter((aid) => aid !== id), apiConfigs: nextConfigs };
        }),
      }));
    },
    [updateDb]
  );

  const upsertBusinessLine = useCallback(
    (biz: BusinessLine) => {
      updateDb((prev) => {
        const exists = prev.businessLines.some((b) => b.id === biz.id);
        const nextBizLines = exists
          ? prev.businessLines.map((b) => (b.id === biz.id ? biz : b))
          : [biz, ...prev.businessLines];
        // 反向同步各应用上的 authorizedBizLines，保持双向单一事实一致
        const syncAppAuth = <T extends { id: string; authorizedBizLines: string[] }>(list: T[]) =>
          list.map((app) => ({
            ...app,
            authorizedBizLines: nextBizLines.filter((b) => b.appIds.includes(app.id)).map((b) => b.id),
          }));
        return {
          ...prev,
          businessLines: nextBizLines,
          workflowApps: syncAppAuth(prev.workflowApps),
          pipelineApps: syncAppAuth(prev.pipelineApps),
          chatApps: syncAppAuth(prev.chatApps),
        };
      });
    },
    [updateDb]
  );

  const deleteBusinessLine = useCallback(
    (id: string) => {
      updateDb((prev) => ({
        ...prev,
        businessLines: prev.businessLines.filter((b) => b.id !== id),
        workflowApps: prev.workflowApps.map((a) => ({
          ...a,
          authorizedBizLines: a.authorizedBizLines.filter((bid) => bid !== id),
        })),
        pipelineApps: prev.pipelineApps.map((a) => ({
          ...a,
          authorizedBizLines: a.authorizedBizLines.filter((bid) => bid !== id),
        })),
        chatApps: prev.chatApps.map((a) => ({
          ...a,
          authorizedBizLines: a.authorizedBizLines.filter((bid) => bid !== id),
        })),
      }));
    },
    [updateDb]
  );

  const setAppAuthorizedBizLines = useCallback(
    (appId: string, appType: AppType, bizLineIds: string[]) => {
      const targetSet = new Set(bizLineIds);
      const defaultEndpoints = getAppEndpoints({ id: appId, type: appType }).map(
        (ep) => `${ep.method} ${ep.path}`
      );
      updateDb((prev) => ({
        ...prev,
        businessLines: prev.businessLines.map((b) => {
          const shouldHave = targetSet.has(b.id);
          const alreadyHas = b.appIds.includes(appId);
          if (shouldHave === alreadyHas) return b;
          const nextApiConfigs = { ...b.apiConfigs };
          if (shouldHave) {
            if (b.enableApi && !nextApiConfigs[appId]) {
              nextApiConfigs[appId] = defaultEndpoints;
            }
            return { ...b, appIds: [...b.appIds, appId], apiConfigs: nextApiConfigs };
          }
          delete nextApiConfigs[appId];
          return { ...b, appIds: b.appIds.filter((id) => id !== appId), apiConfigs: nextApiConfigs };
        }),
        workflowApps:
          appType === 'workflow'
            ? prev.workflowApps.map((a) => (a.id === appId ? { ...a, authorizedBizLines: [...bizLineIds] } : a))
            : prev.workflowApps,
        pipelineApps:
          appType === 'pipeline'
            ? prev.pipelineApps.map((a) => (a.id === appId ? { ...a, authorizedBizLines: [...bizLineIds] } : a))
            : prev.pipelineApps,
        chatApps:
          appType === 'chat'
            ? prev.chatApps.map((a) => (a.id === appId ? { ...a, authorizedBizLines: [...bizLineIds] } : a))
            : prev.chatApps,
      }));
    },
    [updateDb]
  );

  const appendTask = useCallback(
    (task: TaskRecord) => {
      updateDb((prev) => ({
        ...prev,
        tasks: [task, ...prev.tasks],
      }));
    },
    [updateDb]
  );

  const retryFailedTask = useCallback(
    (taskId: string): TaskRecord | null => {
      const origin = db.tasks.find((t) => t.id === taskId);
      if (!origin) return null;
      const newTask: TaskRecord = {
        id: `TSK-${Date.now().toString().slice(-8)}`,
        createTime: nowStr(),
        appType: origin.appType,
        appId: origin.appId,
        appName: origin.appName,
        businessLine: '平台调试', // PRD 强规范：后台重试强制归类“平台调试”
        status: 'processing',
        errorCode: null,
        inputSummary: origin.inputSummary,
        retriedFromTaskId: origin.id,
      };
      updateDb((prev) => ({
        ...prev,
        tasks: [newTask, ...prev.tasks],
      }));
      // 模拟后台执行完成，自动闭环流转至已完成
      setTimeout(() => {
        updateDb((prev) => ({
          ...prev,
          tasks: prev.tasks.map((t) =>
            t.id === newTask.id
              ? {
                  ...t,
                  status: 'completed',
                  durationMs: 1420 + Math.floor(Math.random() * 900),
                  outputSummary: `后台重试成功（原任务 ${origin.id}），已产出有效结果`,
                }
              : t
          ),
        }));
      }, 2200);
      return newTask;
    },
    [db.tasks, updateDb]
  );

  const upsertGuardrailRule = useCallback(
    (rule: Omit<GuardrailRule, 'id' | 'updateTime' | 'hitCount'> & { id?: string; hitCount?: number }) => {
      updateDb((prev) => {
        const ts = nowStr();
        if (rule.id) {
          return {
            ...prev,
            guardrailRules: prev.guardrailRules.map((r) =>
              r.id === rule.id ? { ...r, ...rule, id: rule.id, updateTime: ts } : r
            ),
          };
        }
        const created: GuardrailRule = {
          ...rule,
          id: `gr_${Date.now().toString().slice(-6)}`,
          hitCount: rule.hitCount ?? 0,
          updateTime: ts,
        };
        return { ...prev, guardrailRules: [created, ...prev.guardrailRules] };
      });
    },
    [updateDb]
  );

  const toggleGuardrailRule = useCallback(
    (id: string) => {
      updateDb((prev) => ({
        ...prev,
        guardrailRules: prev.guardrailRules.map((r) =>
          r.id === id ? { ...r, enabled: !r.enabled, updateTime: nowStr() } : r
        ),
      }));
    },
    [updateDb]
  );

  const deleteGuardrailRule = useCallback(
    (id: string) => {
      updateDb((prev) => ({
        ...prev,
        guardrailRules: prev.guardrailRules.filter((r) => r.id !== id),
      }));
    },
    [updateDb]
  );

  const recordGuardrailHits = useCallback(
    (ruleIds: string[]) => {
      if (ruleIds.length === 0) return;
      const set = new Set(ruleIds);
      updateDb((prev) => ({
        ...prev,
        guardrailRules: prev.guardrailRules.map((r) =>
          set.has(r.id) ? { ...r, hitCount: r.hitCount + 1 } : r
        ),
      }));
    },
    [updateDb]
  );

  const appendGuardrailAuditLog = useCallback(
    (log: Omit<GuardrailAuditLog, 'id' | 'timestamp'>) => {
      const entry: GuardrailAuditLog = {
        ...log,
        id: `gal_${Date.now().toString().slice(-6)}_${Math.random().toString(36).slice(2, 4)}`,
        timestamp: nowStr(),
      };
      updateDb((prev) => ({
        ...prev,
        guardrailLogs: [entry, ...(prev.guardrailLogs || [])].slice(0, 300),
      }));
    },
    [updateDb]
  );

  const upsertComputeNode = useCallback(
    (node: Omit<ComputeNode, 'id' | 'lastHeartbeatAt'> & { id?: string; lastHeartbeatAt?: string }) => {
      const ts = nowStr();
      updateDb((prev) => {
        if (node.id) {
          return {
            ...prev,
            computeNodes: (prev.computeNodes || []).map((n) =>
              n.id === node.id ? { ...n, ...node, id: node.id, lastHeartbeatAt: node.lastHeartbeatAt || ts } : n
            ),
          };
        }
        const created: ComputeNode = {
          ...node,
          id: `node_${Date.now().toString().slice(-6)}`,
          lastHeartbeatAt: ts,
        };
        return { ...prev, computeNodes: [created, ...(prev.computeNodes || [])] };
      });
    },
    [updateDb]
  );

  const deleteComputeNode = useCallback(
    (id: string) => {
      updateDb((prev) => ({
        ...prev,
        computeNodes: (prev.computeNodes || []).filter((n) => n.id !== id),
      }));
    },
    [updateDb]
  );

  const createTrainingJob = useCallback(
    (job: Omit<ModelTrainingJob, 'id' | 'createdAt' | 'updatedAt'>) => {
      const ts = nowStr();
      const created: ModelTrainingJob = {
        ...job,
        id: `trn_${Date.now().toString().slice(-8)}`,
        createdAt: ts,
        updatedAt: ts,
      };
      updateDb((prev) => ({
        ...prev,
        trainingJobs: [created, ...(prev.trainingJobs || [])],
      }));
    },
    [updateDb]
  );

  const updateTrainingJobStatus = useCallback(
    (id: string, status: ModelTrainingJob['status'], extra?: Partial<ModelTrainingJob>) => {
      const ts = nowStr();
      updateDb((prev) => ({
        ...prev,
        trainingJobs: (prev.trainingJobs || []).map((j) =>
          j.id === id ? { ...j, ...extra, status, updatedAt: ts } : j
        ),
      }));
    },
    [updateDb]
  );

  const registerTrainedModel = useCallback(
    (jobId: string) => {
      const ts = nowStr();
      updateDb((prev) => {
        const job = (prev.trainingJobs || []).find((j) => j.id === jobId);
        if (!job) return prev;
        const modelId = job.outputModelId.trim();
        const exists = prev.models.some((m) => m.id === modelId);
        const newModel: ModelConfig = {
          id: modelId,
          provider: '自建集群',
          alias: `${job.name} (${job.method.toUpperCase()})`,
          type: '语言模型',
          isOpenSource: true,
          maxContext: job.hyperparams.maxSeqLen || 8192,
          maxResponseTokens: 4096,
          maxTemperature: 1.5,
          supportsTools: true,
          supportsVision: false,
          supportsJsonMode: true,
          costRule: '0.15 积分 / 1K Tokens',
          defaultSystemPrompt: '',
          enabled: true,
          tags: [job.method.toUpperCase(), '自建训练'],
        };
        return {
          ...prev,
          models: exists ? prev.models : [newModel, ...prev.models],
          trainingJobs: (prev.trainingJobs || []).map((j) =>
            j.id === jobId ? { ...j, registeredModelId: modelId, updatedAt: ts } : j
          ),
        };
      });
    },
    [updateDb]
  );

  const deleteTrainingJob = useCallback(
    (id: string) => {
      updateDb((prev) => ({
        ...prev,
        trainingJobs: (prev.trainingJobs || []).filter((j) => j.id !== id),
      }));
    },
    [updateDb]
  );

  const upsertDeployment = useCallback(
    (dep: Omit<ModelDeployment, 'id' | 'createdAt' | 'updatedAt'> & { id?: string; createdAt?: string }) => {
      const ts = nowStr();
      updateDb((prev) => {
        if (dep.id) {
          return {
            ...prev,
            deployments: (prev.deployments || []).map((d) =>
              d.id === dep.id ? { ...d, ...dep, id: dep.id, updatedAt: ts } : d
            ),
          };
        }
        const created: ModelDeployment = {
          ...dep,
          id: `dep_${Date.now().toString().slice(-6)}`,
          createdAt: ts,
          updatedAt: ts,
        };
        return { ...prev, deployments: [created, ...(prev.deployments || [])] };
      });
    },
    [updateDb]
  );

  const updateDeploymentStatus = useCallback(
    (id: string, status: ModelDeployment['status']) => {
      const ts = nowStr();
      updateDb((prev) => ({
        ...prev,
        deployments: (prev.deployments || []).map((d) =>
          d.id === id
            ? {
                ...d,
                status,
                qps: status === 'running' ? Math.max(d.qps, 12.4) : 0,
                activeRequests: status === 'running' ? d.activeRequests : 0,
                updatedAt: ts,
              }
            : d
        ),
      }));
    },
    [updateDb]
  );

  const mountDeploymentToChannel = useCallback(
    (depId: string) => {
      const ts = nowStr();
      updateDb((prev) => {
        const dep = (prev.deployments || []).find((d) => d.id === depId);
        if (!dep) return prev;
        if (dep.mountedChannelId && prev.channels.some((c) => c.id === dep.mountedChannelId)) {
          return prev;
        }
        const nextChannelId = prev.channels.reduce((max, c) => Math.max(max, c.id), 0) + 1;
        const newChannel: ModelProviderChannel = {
          id: nextChannelId,
          name: `自建部署 · ${dep.name}`,
          provider: '自建集群',
          status: 'enabled',
          priority: 9,
          models: [dep.gatewayModelAlias || dep.modelId],
          proxyUrl: dep.internalEndpoint,
          apiKeyMasked: 'vllm-••••••••local',
          hasApiKey: true,
          latencyMs: dep.avgTtftMs || 65,
          lastCheckedAt: ts,
        };
        const modelExists = prev.models.some((m) => m.id === (dep.gatewayModelAlias || dep.modelId));
        const nextModels = modelExists
          ? prev.models
          : [
              {
                id: dep.gatewayModelAlias || dep.modelId,
                provider: '自建集群',
                alias: dep.name,
                type: '语言模型' as const,
                isOpenSource: true,
                maxContext: dep.maxModelLen,
                maxResponseTokens: 4096,
                maxTemperature: 1.5,
                supportsTools: true,
                supportsVision: false,
                supportsJsonMode: true,
                costRule: '0.15 积分 / 1K Tokens',
                defaultSystemPrompt: '',
                enabled: true,
                tags: [dep.engine, dep.quantization, dep.topology === 'multi_node' ? '多机并行' : '单机部署'],
              },
              ...prev.models,
            ];
        return {
          ...prev,
          models: nextModels,
          channels: [newChannel, ...prev.channels],
          deployments: (prev.deployments || []).map((d) =>
            d.id === depId ? { ...d, mountedChannelId: nextChannelId, updatedAt: ts } : d
          ),
        };
      });
    },
    [updateDb]
  );

  const deleteDeployment = useCallback(
    (id: string) => {
      updateDb((prev) => ({
        ...prev,
        deployments: (prev.deployments || []).filter((d) => d.id !== id),
      }));
    },
    [updateDb]
  );

  const createEvaluationJob = useCallback(
    (ev: Omit<ModelEvaluationJob, 'id' | 'createdAt'>): ModelEvaluationJob => {
      const created: ModelEvaluationJob = {
        ...ev,
        id: `eval_${Date.now().toString().slice(-6)}_${Math.random().toString(36).slice(2, 4)}`,
        createdAt: nowStr(),
      };
      updateDb((prev) => ({
        ...prev,
        evaluations: [created, ...(prev.evaluations || [])],
      }));
      return created;
    },
    [updateDb]
  );

  const updateEvaluationJob = useCallback(
    (ev: ModelEvaluationJob) => {
      updateDb((prev) => {
        const exists = (prev.evaluations || []).some((item) => item.id === ev.id);
        return {
          ...prev,
          evaluations: exists
            ? prev.evaluations.map((item) => (item.id === ev.id ? ev : item))
            : [ev, ...(prev.evaluations || [])],
        };
      });
    },
    [updateDb]
  );

  const saveEvaluationHumanReview = useCallback(
    async (
      evalId: string,
      payload: {
        caseId?: string;
        verdict?: 'pass' | 'fail' | 'needs_fix';
        preferredModelId?: string;
        gsbVerdict?: 'better' | 'same' | 'worse';
        blindVoted?: boolean;
        defectTags?: string[];
        score?: number;
        correctedAnswer?: string;
        note?: string;
        revealBlind?: boolean;
      }
    ): Promise<{ ok: boolean; error?: string }> => {
      if (runtimeMode === 'production') {
        const res = await submitEvaluationHumanReview('production', evalId, payload);
        if (!res.ok || !res.evaluation) {
          return { ok: false, error: res.error || '提交人工复核失败' };
        }
        updateEvaluationJob(res.evaluation);
        return { ok: true };
      }

      const reviewer = currentUser?.name || '管理员';
      const ts = nowStr();
      updateDb((prev) => ({
        ...prev,
        evaluations: (prev.evaluations || []).map((job) => {
          if (job.id !== evalId) return job;
          const nextCases = payload.caseId
            ? (job.cases || []).map((c) => {
                if (c.id !== payload.caseId) return c;
                const clampedScore =
                  typeof payload.score === 'number' && !Number.isNaN(payload.score)
                    ? Math.max(0, Math.min(100, Math.round(payload.score)))
                    : undefined;
                const verdict = payload.verdict || c.humanReview?.verdict || 'pass';
                return {
                  ...c,
                  passed: verdict === 'pass' ? true : verdict === 'fail' ? false : c.passed,
                  score: clampedScore ?? c.score,
                  sbsWinner: payload.preferredModelId || c.sbsWinner,
                  humanReview: {
                    reviewer,
                    verdict,
                    preferredModelId: payload.preferredModelId,
                    gsbVerdict: payload.gsbVerdict,
                    blindVoted: payload.blindVoted,
                    defectTags: payload.defectTags,
                    score: clampedScore,
                    correctedAnswer: payload.correctedAnswer?.trim() || undefined,
                    note: payload.note?.trim() || '',
                    reviewedAt: ts,
                  },
                };
              })
            : job.cases;
          return aggregateEvaluationJob({
            ...job,
            blindRevealed: payload.revealBlind === true ? true : job.blindRevealed,
            cases: nextCases,
          });
        }),
      }));
      return { ok: true };
    },
    [runtimeMode, currentUser, updateDb, updateEvaluationJob]
  );

  const revealBlindEvaluation = useCallback(
    async (evalId: string): Promise<{ ok: boolean; error?: string }> => {
      return saveEvaluationHumanReview(evalId, { revealBlind: true });
    },
    [saveEvaluationHumanReview]
  );

  const reflowEvaluationCaseToDataset = useCallback(
    (
      evalId: string,
      caseId: string,
      datasetId: string,
      override?: { output?: string; rejectedOutput?: string; quality?: DatasetSample['quality'] }
    ): boolean => {
      const targetJob = (dbRef.current.evaluations || []).find((e) => e.id === evalId);
      const targetCase = targetJob?.cases.find((c) => c.id === caseId);
      const targetDs = dbRef.current.datasets.find((d) => d.id === datasetId);
      if (!targetJob || !targetCase || !targetDs) return false;

      const ts = nowStr();
      const primaryOutput = targetCase.modelOutputs?.[targetJob.modelId];
      const newSample: DatasetSample = {
        id: `smp_${Date.now().toString().slice(-6)}_${Math.random().toString(36).slice(2, 4)}`,
        sourceTaskId: `${evalId}:${caseId}`,
        sourceType: 'task',
        appName: targetJob.name,
        businessLine: '模型评测回流',
        input: targetCase.input,
        inputMediaUrl: targetCase.inputMediaUrl,
        inputMediaType: targetCase.inputMediaType,
        output: override?.output?.trim() || targetCase.humanReview?.correctedAnswer || targetCase.expected,
        expectedMediaUrl: targetCase.expectedMediaUrl || primaryOutput?.outputMediaUrl,
        expectedMediaType: targetCase.expectedMediaType || primaryOutput?.outputMediaType,
        retrievalCandidates: targetCase.retrievalCandidates,
        defectTags: targetCase.humanReview?.defectTags,
        rejectedOutput: override?.rejectedOutput?.trim() || targetCase.modelOutput,
        quality: override?.quality || (targetCase.passed ? 'verified' : 'needs_review'),
        tags: [
          '评测难例回流',
          targetJob.modality || 'text',
          targetJob.modelId,
          targetCase.category || 'bad_case',
          ...(targetCase.humanReview?.defectTags || []).slice(0, 2),
        ],
        reviewerNote: targetCase.humanReview?.note || targetCase.judgeSummary,
        createdAt: ts,
      };

      updateDb((prev) => ({
        ...prev,
        datasets: prev.datasets.map((d) =>
          d.id === datasetId ? { ...d, samples: [newSample, ...d.samples], updatedAt: ts } : d
        ),
        evaluations: (prev.evaluations || []).map((e) =>
          e.id === evalId
            ? {
                ...e,
                cases: e.cases.map((c) =>
                  c.id === caseId ? { ...c, reflowedToDatasetId: datasetId } : c
                ),
              }
            : e
        ),
      }));
      return true;
    },
    [updateDb]
  );

  const deleteEvaluationJob = useCallback(
    (id: string) => {
      updateDb((prev) => ({
        ...prev,
        evaluations: (prev.evaluations || []).filter((e) => e.id !== id),
      }));
    },
    [updateDb]
  );

  const upsertEvaluator = useCallback(
    (ev: Omit<EvaluationEvaluatorTemplate, 'id' | 'updatedAt'> & { id?: string }): EvaluationEvaluatorTemplate => {
      const ts = nowStr();
      const saved: EvaluationEvaluatorTemplate = {
        ...ev,
        id: ev.id || `ev_tpl_${Date.now().toString().slice(-6)}`,
        updatedAt: ts,
      };
      updateDb((prev) => {
        const list = prev.evaluators || [];
        const exists = list.some((item) => item.id === saved.id);
        return {
          ...prev,
          evaluators: exists ? list.map((item) => (item.id === saved.id ? saved : item)) : [saved, ...list],
        };
      });
      return saved;
    },
    [updateDb]
  );

  const deleteEvaluator = useCallback(
    (id: string) => {
      updateDb((prev) => ({
        ...prev,
        evaluators: (prev.evaluators || []).filter((item) => item.id !== id),
      }));
    },
    [updateDb]
  );

  const launchEvaluationWithIntent = useCallback((intent: EvalLaunchIntent) => {
    pendingEvalLaunchRef.current = intent;
    setPendingEvalLaunch(intent);
  }, []);

  const consumeEvalLaunchIntent = useCallback((): EvalLaunchIntent | null => {
    const current = pendingEvalLaunchRef.current;
    pendingEvalLaunchRef.current = null;
    setPendingEvalLaunch(null);
    return current;
  }, []);

  const refreshFromServer = useCallback(async () => {
    const loaded = await fetchDatabase(runtimeMode);
    setDb(loaded);
  }, [runtimeMode]);

  const upsertKnowledgeBase = useCallback(
    (kb: Omit<KnowledgeBase, 'id' | 'updatedAt' | 'docs'> & { id?: string; docs?: KnowledgeDoc[] }) => {
      updateDb((prev) => {
        const ts = nowStr();
        if (kb.id) {
          return {
            ...prev,
            knowledgeBases: prev.knowledgeBases.map((item) =>
              item.id === kb.id ? { ...item, ...kb, id: kb.id, updatedAt: ts } : item
            ),
          };
        }
        const created: KnowledgeBase = {
          ...kb,
          id: `kb_${Date.now().toString().slice(-6)}`,
          docs: kb.docs || [],
          updatedAt: ts,
        };
        return { ...prev, knowledgeBases: [created, ...prev.knowledgeBases] };
      });
    },
    [updateDb]
  );

  const deleteKnowledgeBase = useCallback(
    (id: string) => {
      updateDb((prev) => ({
        ...prev,
        knowledgeBases: prev.knowledgeBases.filter((k) => k.id !== id),
        chatApps: prev.chatApps.map((c) => ({
          ...c,
          knowledgeBaseIds: (c.knowledgeBaseIds || []).filter((kid) => kid !== id),
        })),
      }));
    },
    [updateDb]
  );

  const addKnowledgeDoc = useCallback(
    (kbId: string, doc: Omit<KnowledgeDoc, 'id' | 'updatedAt' | 'chunkCount'>) => {
      const ts = nowStr();
      updateDb((prev) => {
        const targetKb = prev.knowledgeBases.find((k) => k.id === kbId);
        const chunks =
          doc.chunks && doc.chunks.length > 0
            ? doc.chunks
            : splitDocumentIntoChunks(doc.content, {
                delimiter: doc.delimiter || targetKb?.delimiter || '\\n\\n',
                chunkSize: doc.chunkSize || targetKb?.chunkSize || 500,
                chunkOverlap: doc.chunkOverlap ?? targetKb?.chunkOverlap ?? 50,
              });
        const newDoc: KnowledgeDoc = {
          ...doc,
          id: `doc_${Date.now().toString().slice(-6)}_${Math.random().toString(36).slice(2, 5)}`,
          sourceType: doc.sourceType || 'text',
          enabled: doc.enabled ?? true,
          indexStatus: doc.indexStatus || 'indexed',
          charCount: doc.charCount ?? doc.content.length,
          chunks,
          chunkCount: chunks.length,
          hitCount: doc.hitCount ?? 0,
          updatedAt: ts,
        };
        return {
          ...prev,
          knowledgeBases: prev.knowledgeBases.map((kb) =>
            kb.id === kbId ? { ...kb, docs: [newDoc, ...kb.docs], updatedAt: ts } : kb
          ),
        };
      });
    },
    [updateDb]
  );

  const updateKnowledgeDoc = useCallback(
    (kbId: string, docId: string, patch: Partial<KnowledgeDoc>) => {
      const ts = nowStr();
      updateDb((prev) => ({
        ...prev,
        knowledgeBases: prev.knowledgeBases.map((kb) => {
          if (kb.id !== kbId) return kb;
          return {
            ...kb,
            updatedAt: ts,
            docs: kb.docs.map((d) => {
              if (d.id !== docId) return d;
              const nextChunks = patch.chunks ?? d.chunks;
              return {
                ...d,
                ...patch,
                chunks: nextChunks,
                chunkCount: nextChunks ? nextChunks.length : d.chunkCount,
                updatedAt: ts,
              };
            }),
          };
        }),
      }));
    },
    [updateDb]
  );

  const deleteKnowledgeDoc = useCallback(
    (kbId: string, docId: string) => {
      updateDb((prev) => ({
        ...prev,
        knowledgeBases: prev.knowledgeBases.map((kb) =>
          kb.id === kbId ? { ...kb, docs: kb.docs.filter((d) => d.id !== docId), updatedAt: nowStr() } : kb
        ),
      }));
    },
    [updateDb]
  );

  const upsertKnowledgeChunk = useCallback(
    (kbId: string, docId: string, chunk: Partial<KnowledgeChunk> & { content: string; id?: string }) => {
      const ts = nowStr();
      updateDb((prev) => ({
        ...prev,
        knowledgeBases: prev.knowledgeBases.map((kb) => {
          if (kb.id !== kbId) return kb;
          return {
            ...kb,
            updatedAt: ts,
            docs: kb.docs.map((d) => {
              if (d.id !== docId) return d;
              const current = d.chunks || [];
              let next: KnowledgeChunk[];
              if (chunk.id) {
                next = current.map((c) =>
                  c.id === chunk.id
                    ? {
                        ...c,
                        ...chunk,
                        id: c.id,
                        charCount: chunk.content.length,
                      }
                    : c
                );
              } else {
                const created: KnowledgeChunk = {
                  id: `chk_${Date.now().toString().slice(-6)}`,
                  index: current.length + 1,
                  content: chunk.content,
                  charCount: chunk.content.length,
                  enabled: chunk.enabled ?? true,
                  keywords: chunk.keywords || [],
                  hitCount: 0,
                };
                next = [...current, created];
              }
              return {
                ...d,
                chunks: next.map((c, i) => ({ ...c, index: i + 1 })),
                chunkCount: next.length,
                charCount: next.reduce((sum, c) => sum + c.charCount, 0),
                updatedAt: ts,
              };
            }),
          };
        }),
      }));
    },
    [updateDb]
  );

  const toggleKnowledgeChunk = useCallback(
    (kbId: string, docId: string, chunkId: string) => {
      updateDb((prev) => ({
        ...prev,
        knowledgeBases: prev.knowledgeBases.map((kb) => {
          if (kb.id !== kbId) return kb;
          return {
            ...kb,
            docs: kb.docs.map((d) => {
              if (d.id !== docId) return d;
              return {
                ...d,
                chunks: (d.chunks || []).map((c) => (c.id === chunkId ? { ...c, enabled: !c.enabled } : c)),
              };
            }),
          };
        }),
      }));
    },
    [updateDb]
  );

  const deleteKnowledgeChunk = useCallback(
    (kbId: string, docId: string, chunkId: string) => {
      const ts = nowStr();
      updateDb((prev) => ({
        ...prev,
        knowledgeBases: prev.knowledgeBases.map((kb) => {
          if (kb.id !== kbId) return kb;
          return {
            ...kb,
            updatedAt: ts,
            docs: kb.docs.map((d) => {
              if (d.id !== docId) return d;
              const next = (d.chunks || [])
                .filter((c) => c.id !== chunkId)
                .map((c, i) => ({ ...c, index: i + 1 }));
              return {
                ...d,
                chunks: next,
                chunkCount: next.length,
                charCount: next.reduce((sum, c) => sum + c.charCount, 0),
                updatedAt: ts,
              };
            }),
          };
        }),
      }));
    },
    [updateDb]
  );

  const toggleChatAppKnowledgeBase = useCallback(
    (chatAppId: string, kbId: string) => {
      const ts = nowStr();
      updateDb((prev) => ({
        ...prev,
        chatApps: prev.chatApps.map((app) => {
          if (app.id !== chatAppId) return app;
          const existing = app.knowledgeBaseIds || [];
          const has = existing.includes(kbId);
          return {
            ...app,
            knowledgeBaseIds: has ? existing.filter((id) => id !== kbId) : [...existing, kbId],
            updateTime: ts,
          };
        }),
      }));
    },
    [updateDb]
  );

  const upsertDataset = useCallback(
    (ds: Omit<Dataset, 'id' | 'updatedAt' | 'samples'> & { id?: string; samples?: DatasetSample[] }) => {
      updateDb((prev) => {
        const ts = nowStr();
        if (ds.id) {
          return {
            ...prev,
            datasets: prev.datasets.map((item) =>
              item.id === ds.id ? { ...item, ...ds, id: ds.id, updatedAt: ts } : item
            ),
          };
        }
        const created: Dataset = {
          ...ds,
          id: `ds_${Date.now().toString().slice(-6)}`,
          samples: ds.samples || [],
          versions: ds.versions || [],
          updatedAt: ts,
        };
        return { ...prev, datasets: [created, ...prev.datasets] };
      });
    },
    [updateDb]
  );

  const deleteDataset = useCallback(
    (id: string) => {
      updateDb((prev) => ({
        ...prev,
        datasets: prev.datasets.filter((d) => d.id !== id),
      }));
    },
    [updateDb]
  );

  const addDatasetSample = useCallback(
    (datasetId: string, sample: Omit<DatasetSample, 'id' | 'createdAt'>) => {
      const ts = nowStr();
      const created: DatasetSample = {
        ...sample,
        sourceType: sample.sourceType || 'manual',
        id: `smp_${Date.now().toString().slice(-6)}`,
        createdAt: ts,
      };
      updateDb((prev) => ({
        ...prev,
        datasets: prev.datasets.map((ds) =>
          ds.id === datasetId ? { ...ds, samples: [created, ...ds.samples], updatedAt: ts } : ds
        ),
      }));
    },
    [updateDb]
  );

  const updateDatasetSample = useCallback(
    (datasetId: string, sampleId: string, patch: Partial<DatasetSample>) => {
      const ts = nowStr();
      updateDb((prev) => ({
        ...prev,
        datasets: prev.datasets.map((ds) =>
          ds.id === datasetId
            ? {
                ...ds,
                updatedAt: ts,
                samples: ds.samples.map((s) =>
                  s.id === sampleId ? { ...s, ...patch, reviewedAt: ts } : s
                ),
              }
            : ds
        ),
      }));
    },
    [updateDb]
  );

  const batchUpdateDatasetSamples = useCallback(
    (datasetId: string, sampleIds: string[], patch: Partial<DatasetSample>) => {
      const ts = nowStr();
      const idSet = new Set(sampleIds);
      updateDb((prev) => ({
        ...prev,
        datasets: prev.datasets.map((ds) =>
          ds.id === datasetId
            ? {
                ...ds,
                updatedAt: ts,
                samples: ds.samples.map((s) =>
                  idSet.has(s.id) ? { ...s, ...patch, reviewedAt: ts } : s
                ),
              }
            : ds
        ),
      }));
    },
    [updateDb]
  );

  const batchDeleteDatasetSamples = useCallback(
    (datasetId: string, sampleIds: string[]) => {
      const ts = nowStr();
      const idSet = new Set(sampleIds);
      updateDb((prev) => ({
        ...prev,
        datasets: prev.datasets.map((ds) =>
          ds.id === datasetId
            ? {
                ...ds,
                updatedAt: ts,
                samples: ds.samples.filter((s) => !idSet.has(s.id)),
              }
            : ds
        ),
      }));
    },
    [updateDb]
  );

  const batchImportDatasetSamples = useCallback(
    (datasetId: string, samples: Omit<DatasetSample, 'id' | 'createdAt'>[], markTaskIds?: string[]) => {
      const ts = nowStr();
      const createdList: DatasetSample[] = samples.map((s, i) => ({
        ...s,
        id: `smp_${Date.now().toString().slice(-6)}_${i}`,
        createdAt: ts,
      }));
      const taskSet = new Set(markTaskIds || []);
      updateDb((prev) => ({
        ...prev,
        tasks:
          taskSet.size > 0
            ? prev.tasks.map((t) => (taskSet.has(t.id) ? { ...t, exportedDatasetId: datasetId } : t))
            : prev.tasks,
        datasets: prev.datasets.map((ds) =>
          ds.id === datasetId
            ? { ...ds, samples: [...createdList, ...ds.samples], updatedAt: ts }
            : ds
        ),
      }));
    },
    [updateDb]
  );

  const deleteDatasetSample = useCallback(
    (datasetId: string, sampleId: string) => {
      updateDb((prev) => ({
        ...prev,
        datasets: prev.datasets.map((ds) =>
          ds.id === datasetId
            ? { ...ds, samples: ds.samples.filter((s) => s.id !== sampleId), updatedAt: nowStr() }
            : ds
        ),
      }));
    },
    [updateDb]
  );

  const publishDatasetVersion = useCallback(
    (datasetId: string, note: string) => {
      const ts = nowStr();
      updateDb((prev) => ({
        ...prev,
        datasets: prev.datasets.map((ds) => {
          if (ds.id !== datasetId) return ds;
          const prevVersions = ds.versions || [];
          const nextNum = prevVersions.length + 1;
          const verifiedCount = ds.samples.filter((s) => s.quality === 'gold' || s.quality === 'verified').length;
          const ver = {
            id: `ver_${Date.now().toString().slice(-6)}`,
            version: `v1.${nextNum - 1}`,
            sampleCount: ds.samples.length,
            verifiedCount,
            note: note.trim() || `快照发布（共 ${ds.samples.length} 条样本）`,
            createdAt: ts,
          };
          return {
            ...ds,
            versions: [ver, ...prevVersions],
            updatedAt: ts,
          };
        }),
      }));
    },
    [updateDb]
  );

  const flowTaskToDataset = useCallback(
    (
      taskId: string,
      datasetId: string,
      override?: { output?: string; rejectedOutput?: string; quality?: DatasetSample['quality'] }
    ) => {
      const ts = nowStr();
      updateDb((prev) => {
        const task = prev.tasks.find((t) => t.id === taskId);
        if (!task) return prev;
        const sample: DatasetSample = {
          id: `smp_${Date.now().toString().slice(-6)}`,
          sourceTaskId: task.id,
          appName: task.appName,
          businessLine: task.businessLine,
          input: task.inputSummary || '',
          output: override?.output?.trim() || task.outputSummary || '',
          rejectedOutput: override?.rejectedOutput?.trim() || undefined,
          quality: override?.quality || 'verified',
          createdAt: ts,
        };
        return {
          ...prev,
          tasks: prev.tasks.map((t) => (t.id === taskId ? { ...t, exportedDatasetId: datasetId } : t)),
          datasets: prev.datasets.map((ds) =>
            ds.id === datasetId ? { ...ds, samples: [sample, ...ds.samples], updatedAt: ts } : ds
          ),
        };
      });
    },
    [updateDb]
  );

  const upsertAlertRule = useCallback(
    (rule: Omit<AlertRule, 'id' | 'createdAt'> & { id?: string }) => {
      updateDb((prev) => {
        if (rule.id) {
          return {
            ...prev,
            alertRules: prev.alertRules.map((r) => (r.id === rule.id ? { ...r, ...rule, id: rule.id } : r)),
          };
        }
        const created: AlertRule = {
          ...rule,
          id: `ar_${Date.now().toString().slice(-6)}`,
          createdAt: nowStr(),
        };
        return { ...prev, alertRules: [created, ...prev.alertRules] };
      });
    },
    [updateDb]
  );

  const toggleAlertRule = useCallback(
    (id: string) => {
      updateDb((prev) => ({
        ...prev,
        alertRules: prev.alertRules.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)),
      }));
    },
    [updateDb]
  );

  const deleteAlertRule = useCallback(
    (id: string) => {
      updateDb((prev) => ({
        ...prev,
        alertRules: prev.alertRules.filter((r) => r.id !== id),
      }));
    },
    [updateDb]
  );

  const dispatchTaskAlert = useCallback(
    (task: TaskRecord, manualChannelId?: number): AlertDispatchLog[] => {
      const code = task.errorCode || 'ERR_UNKNOWN';
      const ts = nowStr();
      const targetChannelIds = manualChannelId
        ? [manualChannelId]
        : Array.from(
            new Set(
              db.alertRules
                .filter((r) => r.enabled && (r.errorCodes.length === 0 || r.errorCodes.includes(code)))
                .map((r) => r.channelId)
            )
          );

      const logs: AlertDispatchLog[] = [];
      for (const chId of targetChannelIds) {
        const ch = db.notifications.find((n) => n.id === chId);
        if (!ch) continue;
        const throttled = ch.usedPerMin >= ch.limitPerMin;
        logs.push({
          id: `al_${Date.now().toString().slice(-6)}_${ch.id}`,
          taskId: task.id,
          appName: task.appName,
          businessLine: task.businessLine,
          errorCode: code,
          channelId: ch.id,
          channelName: ch.name,
          channelType: ch.type,
          status: throttled ? 'throttled' : 'sent',
          sentAt: ts,
          summary: task.errorMessage || `任务 ${task.id} 触发 ${code}`,
        });
      }

      if (logs.length > 0) {
        const sentIds = new Set(logs.filter((l) => l.status === 'sent').map((l) => l.channelId));
        updateDb((prev) => ({
          ...prev,
          notifications: prev.notifications.map((n) =>
            sentIds.has(n.id) ? { ...n, usedPerMin: Math.min(n.limitPerMin, n.usedPerMin + 1) } : n
          ),
          tasks: prev.tasks.map((t) => (t.id === task.id ? { ...t, alertSent: true } : t)),
          alertLogs: [...logs, ...prev.alertLogs],
        }));
      }
      return logs;
    },
    [db.alertRules, db.notifications, updateDb]
  );

  const exportSnapshot = useCallback(() => {
    exportDatabaseToFile(db);
  }, [db]);

  const importSnapshot = useCallback(
    async (rawJson: string) => {
      const parsed = parseImportedDatabase(rawJson);
      setDb(parsed);
      await persistDatabase(runtimeMode, parsed);
    },
    [runtimeMode]
  );

  const resetAllData = useCallback(async () => {
    const fresh = await resetDatabase(runtimeMode);
    setDb(fresh);
  }, [runtimeMode]);

  const value = useMemo<PlatformContextValue>(
    () => ({
      db,
      loading,
      runtimeMode,
      hasDemoBundle,
      bootstrapStatus,
      localDirStatus,
      browserVectorStats,
      syncBrowserVectorsNow,
      currentUser,
      setCurrentUser,
      completeAuthSession,
      refreshBootstrapStatus,
      bindLocalDir,
      reauthorizeLocalDir,
      unbindLocalDir,
      syncNowToLocalDir,
      logout,
      updateCurrentUserProfile,
      changeCurrentUserPassword,
      updateDb,
      inviteUser,
      toggleUserStatus,
      deleteUser,
      upsertNotification,
      deleteNotification,
      upsertModel,
      upsertModelsBatch,
      toggleModelEnabled,
      deleteModel,
      upsertChannel,
      deleteChannel,
      adjustChannelPriority,
      upsertCapability,
      deleteCapability,
      upsertPreset,
      deletePreset,
      upsertSimpleApp,
      deleteSimpleApp,
      upsertWorkflowApp,
      deleteWorkflowApp,
      upsertPipelineApp,
      deletePipelineApp,
      upsertChatApp,
      deleteChatApp,
      upsertBusinessLine,
      deleteBusinessLine,
      setAppAuthorizedBizLines,
      appendTask,
      retryFailedTask,
      upsertGuardrailRule,
      toggleGuardrailRule,
      deleteGuardrailRule,
      recordGuardrailHits,
      appendGuardrailAuditLog,
      upsertComputeNode,
      deleteComputeNode,
      createTrainingJob,
      updateTrainingJobStatus,
      registerTrainedModel,
      deleteTrainingJob,
      upsertDeployment,
      updateDeploymentStatus,
      mountDeploymentToChannel,
      deleteDeployment,
      createEvaluationJob,
      updateEvaluationJob,
      saveEvaluationHumanReview,
      revealBlindEvaluation,
      reflowEvaluationCaseToDataset,
      deleteEvaluationJob,
      upsertEvaluator,
      deleteEvaluator,
      pendingEvalLaunch,
      launchEvaluationWithIntent,
      consumeEvalLaunchIntent,
      refreshFromServer,
      upsertKnowledgeBase,
      deleteKnowledgeBase,
      addKnowledgeDoc,
      updateKnowledgeDoc,
      deleteKnowledgeDoc,
      upsertKnowledgeChunk,
      toggleKnowledgeChunk,
      deleteKnowledgeChunk,
      toggleChatAppKnowledgeBase,
      upsertDataset,
      deleteDataset,
      addDatasetSample,
      updateDatasetSample,
      batchUpdateDatasetSamples,
      batchDeleteDatasetSamples,
      batchImportDatasetSamples,
      deleteDatasetSample,
      publishDatasetVersion,
      flowTaskToDataset,
      upsertAlertRule,
      toggleAlertRule,
      deleteAlertRule,
      dispatchTaskAlert,
      exportSnapshot,
      importSnapshot,
      resetAllData,
    }),
    [
      db,
      loading,
      runtimeMode,
      hasDemoBundle,
      bootstrapStatus,
      localDirStatus,
      browserVectorStats,
      syncBrowserVectorsNow,
      currentUser,
      completeAuthSession,
      refreshBootstrapStatus,
      bindLocalDir,
      reauthorizeLocalDir,
      unbindLocalDir,
      syncNowToLocalDir,
      logout,
      updateCurrentUserProfile,
      changeCurrentUserPassword,
      updateDb,
      inviteUser,
      toggleUserStatus,
      deleteUser,
      upsertNotification,
      deleteNotification,
      upsertModel,
      upsertModelsBatch,
      toggleModelEnabled,
      deleteModel,
      upsertChannel,
      deleteChannel,
      adjustChannelPriority,
      upsertCapability,
      deleteCapability,
      upsertPreset,
      deletePreset,
      upsertSimpleApp,
      deleteSimpleApp,
      upsertWorkflowApp,
      deleteWorkflowApp,
      upsertPipelineApp,
      deletePipelineApp,
      upsertChatApp,
      deleteChatApp,
      upsertBusinessLine,
      deleteBusinessLine,
      setAppAuthorizedBizLines,
      appendTask,
      retryFailedTask,
      upsertGuardrailRule,
      toggleGuardrailRule,
      deleteGuardrailRule,
      recordGuardrailHits,
      appendGuardrailAuditLog,
      upsertComputeNode,
      deleteComputeNode,
      createTrainingJob,
      updateTrainingJobStatus,
      registerTrainedModel,
      deleteTrainingJob,
      upsertDeployment,
      updateDeploymentStatus,
      mountDeploymentToChannel,
      deleteDeployment,
      createEvaluationJob,
      updateEvaluationJob,
      saveEvaluationHumanReview,
      revealBlindEvaluation,
      reflowEvaluationCaseToDataset,
      deleteEvaluationJob,
      upsertEvaluator,
      deleteEvaluator,
      pendingEvalLaunch,
      launchEvaluationWithIntent,
      consumeEvalLaunchIntent,
      refreshFromServer,
      upsertKnowledgeBase,
      deleteKnowledgeBase,
      addKnowledgeDoc,
      updateKnowledgeDoc,
      deleteKnowledgeDoc,
      upsertKnowledgeChunk,
      toggleKnowledgeChunk,
      deleteKnowledgeChunk,
      toggleChatAppKnowledgeBase,
      upsertDataset,
      deleteDataset,
      addDatasetSample,
      updateDatasetSample,
      batchUpdateDatasetSamples,
      batchDeleteDatasetSamples,
      batchImportDatasetSamples,
      deleteDatasetSample,
      publishDatasetVersion,
      flowTaskToDataset,
      upsertAlertRule,
      toggleAlertRule,
      deleteAlertRule,
      dispatchTaskAlert,
      exportSnapshot,
      importSnapshot,
      resetAllData,
    ]
  );

  return <PlatformContext.Provider value={value}>{children}</PlatformContext.Provider>;
}

export function usePlatform() {
  const ctx = useContext(PlatformContext);
  if (!ctx) throw new Error('usePlatform must be used within PlatformProvider');
  return ctx;
}
