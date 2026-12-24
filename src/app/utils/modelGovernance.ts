import type {
  AICapability,
  CapabilityInvalidatedNotice,
  ModelConfig,
  ModelHyperparamItem,
  ModelInputModality,
  ModelOutputModality,
  ModelType,
  PlatformDatabase,
  SimpleAppConfig,
  TaskModelSnapshot,
} from '../types/platform.ts';
import {
  findHyperparamSpec,
  inferDefaultCapabilities,
  MODEL_HYPERPARAM_REGISTRY,
} from './modelConfigRegistry.ts';

/**
 * 统一模型配置 → 下游全链路治理引擎（同时被生产后端 server.ts、Demo 本地引擎、前端各视图及单元测试共享）。
 *
 * 严格遵循三维度拆分：
 * 1. 可用性（enabled / 存在性）：能力开关、超参数存在与否或启用/禁用
 * 2. 下游可编辑权限（allowDownstreamEdit）：关闭后模型侧仍可改值且运行时强制生效，下游只读不可改
 * 3. 当前默认值与版本（value + valueVersion）：模型侧改值立即刷新所有下游（含历史自定义覆盖），未锁定时下游可再次改回
 */

export const CAPABILITY_ITEM_LABELS: Record<string, string> = {
  'input:text': '文本输入',
  'input:image': '图片/视觉输入',
  'input:audio': '音频输入',
  'input:video': '视频输入',
  'input:file': '文档/PDF输入',
  'output:text': '文本输出',
  'output:image': '图像输出',
  'output:audio': '音频输出',
  'output:video': '视频输出',
  'output:embedding': '向量输出',
  'output:rerank': '重排输出',
  'feature:functionCalling': '工具调用 (Function Calling)',
  'feature:structuredOutputs': '结构化输出 (JSON Mode)',
  'feature:reasoning': '深度思考 / 推理链',
  'feature:streaming': '流式输出 (Streaming)',
  'feature:webSearch': '联网搜索 (Web Search)',
  'feature:promptCaching': '提示词缓存 (Prompt Caching)',
};

/** 能力项与模型超参数之间的语义关联映射（如关闭深度思考时同步清理思考相关参数） */
const CAPABILITY_TO_RELATED_PARAMS: Record<string, string[]> = {
  'feature:reasoning': ['enable_thinking', 'reasoning_effort', 'thinking_budget'],
  'feature:structuredOutputs': ['response_format'],
  'feature:streaming': ['stream'],
  'feature:webSearch': ['enable_search', 'web_search'],
};

/** SimpleAppConfig 字段名 ↔ 标准超参数 key 双向映射 */
export const SIMPLE_APP_PARAM_FIELD_MAP: Record<string, keyof SimpleAppConfig> = {
  temperature: 'temperature',
  max_tokens: 'maxTokens',
  top_p: 'topP',
  size: 'imageSize',
  watermark: 'watermark',
  max_images: 'maxImages',
  'sequential_image_generation_options.max_images': 'maxImages',
  voice: 'voice',
  speed: 'audioSpeed',
  response_format: 'audioFormat',
  response_audio_format: 'audioFormat',
  duration: 'videoDuration',
  resolution: 'videoResolution',
  aspect_ratio: 'videoAspectRatio',
  fps: 'videoFps',
};

const KNOWN_REGISTRY_PARAM_KEYS = new Set(MODEL_HYPERPARAM_REGISTRY.map((s) => s.key));

export function getParamDisplayLabel(key: string): string {
  const spec = findHyperparamSpec(key);
  return spec ? `${spec.label} (${key})` : key;
}

export function getCapabilityDisplayLabel(capKey: string): string {
  return CAPABILITY_ITEM_LABELS[capKey] || capKey;
}

function deepEqualValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * 规则 9：模型固有模态约束（任何模型都必须至少保留 1 项输入模态与 1 项输出模态）
 */
export function enforceIntrinsicModalityConstraints(
  modelType: ModelType,
  nextInputs: ModelInputModality[],
  nextOutputs: ModelOutputModality[]
): {
  ok: boolean;
  error?: string;
  inputs: ModelInputModality[];
  outputs: ModelOutputModality[];
} {
  const inputs = Array.from(new Set(nextInputs));
  const outputs = Array.from(new Set(nextOutputs));
  if (inputs.length === 0) {
    return {
      ok: false,
      error: `${modelType}至少需要保留 1 项输入模态，不可全部关闭`,
      inputs,
      outputs,
    };
  }
  if (outputs.length === 0) {
    return {
      ok: false,
      error: `${modelType}至少需要保留 1 项输出模态，不可全部关闭`,
      inputs,
      outputs,
    };
  }
  return { ok: true, inputs, outputs };
}

/**
 * 为更新后的模型超参数列表自动维护 valueVersion 与 valueUpdatedAt：
 * 仅当某个参数的 value 相对旧配置发生实质变化时递增 valueVersion。
 */
export function normalizeModelHyperparamsWithVersioning(
  prevItems: ModelHyperparamItem[] | undefined,
  nextItems: ModelHyperparamItem[] | undefined,
  nowStr: string
): ModelHyperparamItem[] {
  const prevMap = new Map<string, ModelHyperparamItem>();
  for (const item of prevItems || []) {
    if (item.key?.trim()) prevMap.set(item.key.trim(), item);
  }
  return (nextItems || [])
    .filter((h) => h && typeof h.key === 'string' && h.key.trim().length > 0)
    .map((item, idx) => {
      const key = item.key.trim();
      const prev = prevMap.get(key);
      const prevVer = prev?.valueVersion ?? 1;
      const valueChanged = prev ? !deepEqualValue(prev.value, item.value) : true;
      return {
        ...item,
        id: item.id || `hp_${idx + 1}`,
        key,
        enabled: item.enabled ?? true,
        allowDownstreamEdit: item.allowDownstreamEdit ?? true,
        valueVersion: prev ? (valueChanged ? prevVer + 1 : prevVer) : (item.valueVersion ?? 1),
        valueUpdatedAt: valueChanged ? nowStr : (prev?.valueUpdatedAt || item.valueUpdatedAt || nowStr),
      };
    });
}

function getActiveHyperparamMap(model: ModelConfig | undefined): Map<string, ModelHyperparamItem> {
  const map = new Map<string, ModelHyperparamItem>();
  if (!model || model.hyperparametersEnabled === false) return map;
  for (const item of model.hyperparameters || []) {
    const key = item.key?.trim();
    if (!key) continue;
    if (item.enabled === false) continue;
    map.set(key, item);
  }
  return map;
}

function getAllDefinedHyperparamMap(model: ModelConfig | undefined): Map<string, ModelHyperparamItem> {
  const map = new Map<string, ModelHyperparamItem>();
  if (!model) return map;
  for (const item of model.hyperparameters || []) {
    const key = item.key?.trim();
    if (!key) continue;
    map.set(key, item);
  }
  return map;
}

function getEnabledCapabilityKeySet(model: ModelConfig | undefined): Set<string> {
  const set = new Set<string>();
  if (!model) return set;
  const caps = model.capabilities || inferDefaultCapabilities(model);
  for (const m of caps.inputModalities) set.add(`input:${m}`);
  for (const m of caps.outputModalities) set.add(`output:${m}`);
  if (caps.functionCalling) set.add('feature:functionCalling');
  if (caps.structuredOutputs) set.add('feature:structuredOutputs');
  if (caps.reasoning) set.add('feature:reasoning');
  if (caps.streaming) set.add('feature:streaming');
  if (caps.webSearch) set.add('feature:webSearch');
  if (caps.promptCaching) set.add('feature:promptCaching');
  return set;
}

export interface FixedDownstreamReference {
  kind: 'capability' | 'simple_app' | 'chat_app' | 'workflow_app' | 'pipeline_app' | 'knowledge_base' | 'running_evaluation';
  kindLabel: string;
  id: string;
  name: string;
}

export interface ParamValueChangeDetail {
  key: string;
  label: string;
  prevValue: unknown;
  nextValue: unknown;
  valueVersion: number;
}

export interface ModelGovernanceImpact {
  modelId: string;
  modelAlias: string;
  fixedReferences: FixedDownstreamReference[];
  disabledCapabilities: Array<{ key: string; label: string }>;
  enabledCapabilities: Array<{ key: string; label: string }>;
  removedOrDisabledParams: Array<{ key: string; label: string }>;
  lockedParams: Array<{ key: string; label: string; modelValue: unknown }>;
  unlockedParams: Array<{ key: string; label: string }>;
  valueChangedParams: ParamValueChangeDetail[];
  addedOrReenabledParams: Array<{ key: string; label: string; modelValue: unknown }>;
  hasDestructiveChanges: boolean;
  hasLockChanges: boolean;
  hasValueChanges: boolean;
  needsConfirmation: boolean;
}

/**
 * 分析模型修改或渠道覆盖对所有「固定下游引用」的影响范围。
 * 固定下游引用包含：AI 能力、简单/对话/工作流/管道流应用、知识库、以及【运行中】的测评任务。
 * 不包含：已完成/草稿/失败的历史测评、模型训练、模型部署、以及历史调用任务日志。
 */
export function analyzeFixedDownstreamImpact(
  db: PlatformDatabase,
  prevModel: ModelConfig | undefined,
  nextModel: ModelConfig
): ModelGovernanceImpact {
  const modelId = nextModel.id;
  const fixedReferences: FixedDownstreamReference[] = [];

  const affectedCapIds = new Set<string>();
  for (const cap of db.capabilities || []) {
    if (cap.baseModel === modelId) {
      affectedCapIds.add(cap.id);
      fixedReferences.push({
        kind: 'capability',
        kindLabel: 'AI 能力',
        id: cap.id,
        name: cap.name,
      });
    }
  }

  for (const app of db.simpleApps || []) {
    const capId = app.config?.capabilityId || app.capability;
    if (capId && affectedCapIds.has(capId)) {
      fixedReferences.push({
        kind: 'simple_app',
        kindLabel: '简单应用',
        id: app.id,
        name: app.name,
      });
    }
  }

  for (const app of db.chatApps || []) {
    if (app.capabilityId && affectedCapIds.has(app.capabilityId)) {
      fixedReferences.push({
        kind: 'chat_app',
        kindLabel: '对话应用',
        id: app.id,
        name: app.name,
      });
    }
  }

  for (const wf of db.workflowApps || []) {
    const usesModel = (wf.nodes || []).some((n) => {
      const d = (n.data || {}) as Record<string, unknown>;
      return (
        (typeof d.capabilityId === 'string' && affectedCapIds.has(d.capabilityId)) ||
        d.modelId === modelId
      );
    });
    if (usesModel) {
      fixedReferences.push({
        kind: 'workflow_app',
        kindLabel: '工作流应用',
        id: wf.id,
        name: wf.name,
      });
    }
  }

  for (const pipe of db.pipelineApps || []) {
    const usesModel = (pipe.stages || []).some((st) => affectedCapIds.has(st.capabilityId));
    if (usesModel) {
      fixedReferences.push({
        kind: 'pipeline_app',
        kindLabel: '管道流应用',
        id: pipe.id,
        name: pipe.name,
      });
    }
  }

  for (const kb of db.knowledgeBases || []) {
    if (kb.embeddingModel === modelId || kb.rerankModel === modelId) {
      fixedReferences.push({
        kind: 'knowledge_base',
        kindLabel: '知识库',
        id: kb.id,
        name: kb.name,
      });
    }
  }

  // 仅统计仍在运行中的模型测评（运行中视为活跃固定引用；已完成/草稿测评属于非固定历史快照）
  for (const ev of db.evaluations || []) {
    if (
      ev.status === 'running' &&
      ((ev.targetModelIds || []).includes(modelId) || ev.judgeModelId === modelId)
    ) {
      fixedReferences.push({
        kind: 'running_evaluation',
        kindLabel: '运行中测评',
        id: ev.id,
        name: ev.name,
      });
    }
  }

  const prevCaps = getEnabledCapabilityKeySet(prevModel);
  const nextCaps = getEnabledCapabilityKeySet(nextModel);

  const disabledCapabilities: Array<{ key: string; label: string }> = [];
  const enabledCapabilities: Array<{ key: string; label: string }> = [];

  if (prevModel) {
    for (const k of prevCaps) {
      if (!nextCaps.has(k)) {
        disabledCapabilities.push({ key: k, label: getCapabilityDisplayLabel(k) });
      }
    }
    for (const k of nextCaps) {
      if (!prevCaps.has(k)) {
        enabledCapabilities.push({ key: k, label: getCapabilityDisplayLabel(k) });
      }
    }
  }

  const prevActiveParams = getActiveHyperparamMap(prevModel);
  const nextActiveParams = getActiveHyperparamMap(nextModel);

  const removedOrDisabledParams: Array<{ key: string; label: string }> = [];
  const lockedParams: Array<{ key: string; label: string; modelValue: unknown }> = [];
  const unlockedParams: Array<{ key: string; label: string }> = [];
  const valueChangedParams: ParamValueChangeDetail[] = [];
  const addedOrReenabledParams: Array<{ key: string; label: string; modelValue: unknown }> = [];

  if (prevModel) {
    for (const [key, prevItem] of prevActiveParams.entries()) {
      const nextItem = nextActiveParams.get(key);
      if (!nextItem) {
        removedOrDisabledParams.push({ key, label: getParamDisplayLabel(key) });
      } else {
        const prevEditable = prevItem.allowDownstreamEdit !== false;
        const nextEditable = nextItem.allowDownstreamEdit !== false;
        if (prevEditable && !nextEditable) {
          lockedParams.push({ key, label: getParamDisplayLabel(key), modelValue: nextItem.value });
        } else if (!prevEditable && nextEditable) {
          unlockedParams.push({ key, label: getParamDisplayLabel(key) });
        }
        if (!deepEqualValue(prevItem.value, nextItem.value)) {
          valueChangedParams.push({
            key,
            label: getParamDisplayLabel(key),
            prevValue: prevItem.value,
            nextValue: nextItem.value,
            valueVersion: nextItem.valueVersion ?? (prevItem.valueVersion ?? 1) + 1,
          });
        }
      }
    }

    for (const [key, nextItem] of nextActiveParams.entries()) {
      if (!prevActiveParams.has(key)) {
        addedOrReenabledParams.push({
          key,
          label: getParamDisplayLabel(key),
          modelValue: nextItem.value,
        });
      }
    }

    // 联动：若关闭了某个能力项，其强绑定的控制超参数也视为失效清理项
    for (const capDiff of disabledCapabilities) {
      const related = CAPABILITY_TO_RELATED_PARAMS[capDiff.key] || [];
      for (const relKey of related) {
        if (!removedOrDisabledParams.some((p) => p.key === relKey)) {
          removedOrDisabledParams.push({ key: relKey, label: getParamDisplayLabel(relKey) });
        }
      }
    }
  }

  const hasDestructiveChanges =
    disabledCapabilities.length > 0 || removedOrDisabledParams.length > 0;
  const hasLockChanges = lockedParams.length > 0;
  const hasValueChanges = valueChangedParams.length > 0;
  const needsConfirmation =
    fixedReferences.length > 0 && (hasDestructiveChanges || hasLockChanges);

  return {
    modelId,
    modelAlias: nextModel.alias || nextModel.id,
    fixedReferences,
    disabledCapabilities,
    enabledCapabilities,
    removedOrDisabledParams,
    lockedParams,
    unlockedParams,
    valueChangedParams,
    addedOrReenabledParams,
    hasDestructiveChanges,
    hasLockChanges,
    hasValueChanges,
    needsConfirmation,
  };
}

function coerceParamValueForField(field: keyof SimpleAppConfig, rawValue: unknown): unknown {
  if (field === 'temperature' || field === 'topP' || field === 'audioSpeed') {
    const n = Number(rawValue);
    return Number.isNaN(n) ? undefined : n;
  }
  if (field === 'maxTokens' || field === 'maxImages' || field === 'videoDuration' || field === 'videoFps') {
    const n = Math.round(Number(rawValue));
    return Number.isNaN(n) ? undefined : n;
  }
  if (field === 'watermark') {
    return typeof rawValue === 'boolean' ? rawValue : String(rawValue).toLowerCase() === 'true';
  }
  return rawValue !== undefined && rawValue !== null ? String(rawValue) : undefined;
}

/**
 * 在模型配置保存或渠道覆盖同步后，原子级执行全链路下游级联治理（规则 2 / 3 / 4 / 5 / 7 / 8）：
 * - 规则 4（Case 1 & 5）：关闭能力或禁用/删除超参数 → 清空下游启用状态与自定义覆盖值，记录失效提示（不删除能力/应用）
 * - 规则 3（Case 4）：关闭下游编辑权限 → 下游参数切为锁定并刷新为模型当前值，移除可暴露/可编辑状态
 * - 规则 2（Case 3）：修改已启用参数默认值 → 立即将所有下游（含历史自定义值）同步为新值并更新版本基线
 * - 规则 5（Case 2）：重新启用能力或参数 → 不自动恢复历史勾选与旧值，下游保持“可用但未启用”
 * - 规则 7 & 8：绝不修改历史任务日志（db.tasks）、训练任务、模型部署及非运行中测评
 */
export function applyModelGovernanceCascade(
  db: PlatformDatabase,
  prevModel: ModelConfig | undefined,
  rawNextModel: ModelConfig,
  nowStr: string
): {
  nextModel: ModelConfig;
  nextDb: PlatformDatabase;
  impact: ModelGovernanceImpact;
  summaryMessage: string;
} {
  const versionedHyperparams = normalizeModelHyperparamsWithVersioning(
    prevModel?.hyperparameters,
    rawNextModel.hyperparameters,
    nowStr
  );
  const nextModel: ModelConfig = {
    ...rawNextModel,
    hyperparameters: versionedHyperparams,
  };

  const impact = analyzeFixedDownstreamImpact(db, prevModel, nextModel);

  const removedParamSet = new Set(impact.removedOrDisabledParams.map((p) => p.key));
  const lockedParamMap = new Map(impact.lockedParams.map((p) => [p.key, p.modelValue]));
  const valueChangedMap = new Map(impact.valueChangedParams.map((p) => [p.key, p]));
  const reenabledParamSet = new Set(impact.addedOrReenabledParams.map((p) => p.key));
  const reenabledCapSet = new Set(impact.enabledCapabilities.map((c) => c.key));

  const nextActiveParams = getActiveHyperparamMap(nextModel);

  // 1. 级联更新 AI 能力中心
  const affectedCapIds = new Set<string>();
  const nextCapabilities = (db.capabilities || []).map((cap) => {
    if (cap.baseModel !== nextModel.id) return cap;
    affectedCapIds.add(cap.id);

    let nextEnabledParams = [...(cap.enabledParams || [])];
    const nextOverrides = { ...(cap.paramOverrides || {}) };
    let nextNotices: CapabilityInvalidatedNotice[] = [...(cap.invalidatedNotices || [])];

    // Case 2：若重新启用了某能力/参数，移除它之前的失效提醒，但不自动勾选或恢复旧值
    nextNotices = nextNotices.filter(
      (n) =>
        !(n.kind === 'param' && reenabledParamSet.has(n.key)) &&
        !(n.kind === 'capability' && reenabledCapSet.has(n.key))
    );

    // Case 1：关闭模型能力 → 写入失效提示
    for (const disCap of impact.disabledCapabilities) {
      nextNotices = nextNotices.filter((n) => !(n.kind === 'capability' && n.key === disCap.key));
      nextNotices.push({
        kind: 'capability',
        key: disCap.key,
        label: disCap.label,
        reason: `底模「${nextModel.alias}」已关闭「${disCap.label}」能力`,
        clearedAt: nowStr,
      });
    }

    // Case 5：删除/禁用模型超参数 → 清空下游启用状态和历史覆盖值
    for (const rem of impact.removedOrDisabledParams) {
      nextEnabledParams = nextEnabledParams.filter((k) => k !== rem.key);
      delete nextOverrides[rem.key];
      nextNotices = nextNotices.filter((n) => !(n.kind === 'param' && n.key === rem.key));
      nextNotices.push({
        kind: 'param',
        key: rem.key,
        label: rem.label,
        reason: `底模「${nextModel.alias}」已禁用或移除参数 ${rem.key}，历史开放与覆盖配置已自动清理`,
        clearedAt: nowStr,
      });
    }

    // Case 4：锁定下游编辑权限 → 移除下游“暴露为可编辑”勾选并同步模型值（运行时强制走模型值）
    for (const [lockedKey, modelVal] of lockedParamMap.entries()) {
      nextEnabledParams = nextEnabledParams.filter((k) => k !== lockedKey);
      const hpItem = nextActiveParams.get(lockedKey);
      nextOverrides[lockedKey] = {
        value: modelVal as string | number | boolean | string[],
        updatedAt: nowStr,
        syncedModelVersion: hpItem?.valueVersion ?? 1,
      };
    }

    // Case 3：模型默认值修改 → 立即刷新所有下游（包括曾被下游自定义覆盖的值）至模型最新值
    for (const [changedKey, detail] of valueChangedMap.entries()) {
      if (nextOverrides[changedKey] || nextEnabledParams.includes(changedKey)) {
        nextOverrides[changedKey] = {
          value: detail.nextValue as string | number | boolean | string[],
          updatedAt: nowStr,
          syncedModelVersion: detail.valueVersion,
        };
      }
    }

    // 额外兜底：确保任何当前在模型侧被锁定的参数都不再出现在 enabledParams 中
    for (const [k, item] of nextActiveParams.entries()) {
      if (item.allowDownstreamEdit === false) {
        nextEnabledParams = nextEnabledParams.filter((ep) => ep !== k);
      }
    }

    return {
      ...cap,
      enabledParams: nextEnabledParams,
      paramOverrides: Object.keys(nextOverrides).length > 0 ? nextOverrides : undefined,
      invalidatedNotices: nextNotices.length > 0 ? nextNotices : undefined,
      updateTime:
        impact.hasDestructiveChanges || impact.hasLockChanges || impact.hasValueChanges
          ? nowStr
          : cap.updateTime,
    };
  });

  // 2. 级联更新简单应用
  const nextSimpleApps = (db.simpleApps || []).map((app) => {
    const capId = app.config?.capabilityId || app.capability;
    if (!app.config || !affectedCapIds.has(capId)) return app;

    const nextCfg: SimpleAppConfig = {
      ...app.config,
      extraParams: app.config.extraParams ? { ...app.config.extraParams } : undefined,
      paramVersions: { ...(app.config.paramVersions || {}) },
      invalidatedParams: [...(app.config.invalidatedParams || [])],
    };

    // Case 2：重新启用后清除失效标记（不恢复旧值）
    nextCfg.invalidatedParams = (nextCfg.invalidatedParams || []).filter(
      (k) => !reenabledParamSet.has(k)
    );

    // Case 5：删除/禁用参数 → 清空下游历史值并记入 invalidatedParams
    for (const remKey of removedParamSet) {
      const field = SIMPLE_APP_PARAM_FIELD_MAP[remKey];
      let hadValue = false;
      if (field && nextCfg[field] !== undefined) {
        delete (nextCfg as unknown as Record<string, unknown>)[field];
        hadValue = true;
      }
      if (nextCfg.extraParams && remKey in nextCfg.extraParams) {
        delete nextCfg.extraParams[remKey];
        hadValue = true;
      }
      if (hadValue || !nextCfg.invalidatedParams!.includes(remKey)) {
        nextCfg.invalidatedParams = Array.from(new Set([...(nextCfg.invalidatedParams || []), remKey]));
      }
    }

    // Case 3 & Case 4：模型值变更或锁定 → 立即同步为模型最新值
    for (const [key, detail] of valueChangedMap.entries()) {
      const field = SIMPLE_APP_PARAM_FIELD_MAP[key];
      if (field) {
        const coerced = coerceParamValueForField(field, detail.nextValue);
        if (coerced !== undefined) {
          (nextCfg as unknown as Record<string, unknown>)[field] = coerced;
        }
      }
      if (nextCfg.extraParams && key in nextCfg.extraParams) {
        nextCfg.extraParams[key] = detail.nextValue as string | number | boolean | string[];
      }
      nextCfg.paramVersions![key] = detail.valueVersion;
    }

    for (const [lockedKey, modelVal] of lockedParamMap.entries()) {
      const field = SIMPLE_APP_PARAM_FIELD_MAP[lockedKey];
      const hpItem = nextActiveParams.get(lockedKey);
      if (field) {
        const coerced = coerceParamValueForField(field, modelVal);
        if (coerced !== undefined) {
          (nextCfg as unknown as Record<string, unknown>)[field] = coerced;
        }
      }
      if (nextCfg.extraParams && lockedKey in nextCfg.extraParams) {
        nextCfg.extraParams[lockedKey] = modelVal as string | number | boolean | string[];
      }
      nextCfg.paramVersions![lockedKey] = hpItem?.valueVersion ?? 1;
    }

    if (nextCfg.invalidatedParams && nextCfg.invalidatedParams.length === 0) {
      delete nextCfg.invalidatedParams;
    }

    return {
      ...app,
      config: nextCfg,
    };
  });

  // 3. 级联更新对话型应用
  const nextChatApps = (db.chatApps || []).map((chat) => {
    if (!affectedCapIds.has(chat.capabilityId)) return chat;
    const nextChat = {
      ...chat,
      paramVersions: { ...(chat.paramVersions || {}) },
      invalidatedParams: (chat.invalidatedParams || []).filter((k) => !reenabledParamSet.has(k)),
    };

    for (const remKey of removedParamSet) {
      if (remKey === 'top_p') delete nextChat.topP;
      nextChat.invalidatedParams = Array.from(new Set([...nextChat.invalidatedParams, remKey]));
    }

    // 若关闭了工具调用能力，清理已挂载工具提示
    if (impact.disabledCapabilities.some((c) => c.key === 'feature:functionCalling')) {
      nextChat.enabledTools = [];
      nextChat.invalidatedParams = Array.from(
        new Set([...nextChat.invalidatedParams, 'feature:functionCalling'])
      );
    }

    for (const [key, detail] of valueChangedMap.entries()) {
      if (key === 'temperature' && !Number.isNaN(Number(detail.nextValue))) {
        nextChat.temperature = Number(detail.nextValue);
      } else if (key === 'max_tokens' && !Number.isNaN(Number(detail.nextValue))) {
        nextChat.maxTokens = Math.round(Number(detail.nextValue));
      } else if (key === 'top_p' && !Number.isNaN(Number(detail.nextValue))) {
        nextChat.topP = Number(detail.nextValue);
      }
      nextChat.paramVersions[key] = detail.valueVersion;
    }

    for (const [lockedKey, modelVal] of lockedParamMap.entries()) {
      if (lockedKey === 'temperature' && !Number.isNaN(Number(modelVal))) {
        nextChat.temperature = Number(modelVal);
      } else if (lockedKey === 'max_tokens' && !Number.isNaN(Number(modelVal))) {
        nextChat.maxTokens = Math.round(Number(modelVal));
      } else if (lockedKey === 'top_p' && !Number.isNaN(Number(modelVal))) {
        nextChat.topP = Number(modelVal);
      }
      nextChat.paramVersions[lockedKey] = nextActiveParams.get(lockedKey)?.valueVersion ?? 1;
    }

    if (nextChat.invalidatedParams.length === 0) {
      delete (nextChat as { invalidatedParams?: string[] }).invalidatedParams;
    }

    return nextChat;
  });

  // 4. 级联更新管道流应用各阶段
  const nextPipelineApps = (db.pipelineApps || []).map((pipe) => {
    let touched = false;
    const nextStages = (pipe.stages || []).map((st) => {
      if (!affectedCapIds.has(st.capabilityId)) return st;
      touched = true;
      const nextParams = { ...(st.params || {}) };
      const nextVersions = { ...(st.paramVersions || {}) };
      let nextInv = (st.invalidatedParams || []).filter((k) => !reenabledParamSet.has(k));

      for (const remKey of removedParamSet) {
        if (remKey in nextParams) delete nextParams[remKey];
        nextInv = Array.from(new Set([...nextInv, remKey]));
      }
      for (const [key, detail] of valueChangedMap.entries()) {
        if (key in nextParams) nextParams[key] = detail.nextValue;
        nextVersions[key] = detail.valueVersion;
      }
      for (const [lockedKey, modelVal] of lockedParamMap.entries()) {
        nextParams[lockedKey] = modelVal;
        nextVersions[lockedKey] = nextActiveParams.get(lockedKey)?.valueVersion ?? 1;
      }
      return {
        ...st,
        params: nextParams,
        paramVersions: nextVersions,
        invalidatedParams: nextInv.length > 0 ? nextInv : undefined,
      };
    });
    return touched ? { ...pipe, stages: nextStages } : pipe;
  });

  // 5. 级联更新工作流 AI 能力节点
  const nextWorkflowApps = (db.workflowApps || []).map((wf) => {
    let touched = false;
    const nextNodes = (wf.nodes || []).map((node) => {
      const d = (node.data || {}) as Record<string, any>;
      if (typeof d.capabilityId !== 'string' || !affectedCapIds.has(d.capabilityId)) return node;
      touched = true;
      const nextData = { ...d };
      for (const remKey of removedParamSet) {
        const field = SIMPLE_APP_PARAM_FIELD_MAP[remKey];
        if (field && field in nextData) delete nextData[field];
        if (remKey in nextData) delete nextData[remKey];
      }
      for (const [key, detail] of valueChangedMap.entries()) {
        const field = SIMPLE_APP_PARAM_FIELD_MAP[key];
        if (field) nextData[field] = coerceParamValueForField(field, detail.nextValue);
      }
      for (const [lockedKey, modelVal] of lockedParamMap.entries()) {
        const field = SIMPLE_APP_PARAM_FIELD_MAP[lockedKey];
        if (field) nextData[field] = coerceParamValueForField(field, modelVal);
      }
      return { ...node, data: nextData };
    });
    return touched ? { ...wf, nodes: nextNodes } : wf;
  });

  // 更新模型列表自身（绝不修改 db.tasks / 历史日志）
  const exists = (db.models || []).some((m) => m.id === nextModel.id);
  const nextModels = exists
    ? db.models.map((m) => (m.id === nextModel.id ? nextModel : m))
    : [nextModel, ...(db.models || [])];

  const parts: string[] = [];
  if (impact.disabledCapabilities.length > 0) {
    parts.push(`已关闭 ${impact.disabledCapabilities.length} 项能力`);
  }
  if (impact.removedOrDisabledParams.length > 0) {
    parts.push(`已清理 ${impact.removedOrDisabledParams.length} 项禁用超参`);
  }
  if (impact.lockedParams.length > 0) {
    parts.push(`已锁定 ${impact.lockedParams.length} 项只读参数`);
  }
  if (impact.valueChangedParams.length > 0) {
    parts.push(`已实时同步 ${impact.valueChangedParams.length} 项参数默认值`);
  }

  return {
    nextModel,
    nextDb: {
      ...db,
      models: nextModels,
      capabilities: nextCapabilities,
      simpleApps: nextSimpleApps,
      chatApps: nextChatApps,
      pipelineApps: nextPipelineApps,
      workflowApps: nextWorkflowApps,
      // 规则 8：db.tasks 原样保持不可变
      tasks: db.tasks,
    },
    impact,
    summaryMessage:
      parts.length > 0 && impact.fixedReferences.length > 0
        ? `${parts.join('，')}，已同步至 ${impact.fixedReferences.length} 个下游关联项`
        : parts.join('，'),
  };
}

export type DownstreamParamStatus =
  | 'hidden'
  | 'locked'
  | 'available_unexposed'
  | 'exposed_editable';

export interface CapabilityParamGovernanceState {
  key: string;
  label: string;
  status: DownstreamParamStatus;
  modelItem?: ModelHyperparamItem;
  modelDefaultValue: unknown;
  effectiveValue: unknown;
  isOverridden: boolean;
  invalidatedNotice?: CapabilityInvalidatedNotice;
}

/**
 * 查询某个参数在指定「模型 + AI 能力」下的治理状态，供 AI 能力中心、简单应用、工作流、管道流统一渲染 UI：
 * - hidden：模型未启用/已删除该超参（新建与存量均不可再编辑/开放）
 * - locked：模型启用但 allowDownstreamEdit=false（下游只读展示模型值，不可勾选开放或修改）
 * - available_unexposed：模型启用且允许编辑，但 AI 能力尚未勾选开放（Case 2 重新启用后落在此态）
 * - exposed_editable：模型启用、允许编辑且 AI 能力已勾选开放
 */
export function getCapabilityParamGovernanceState(
  model: ModelConfig | undefined,
  capability: AICapability | undefined,
  paramKey: string
): CapabilityParamGovernanceState {
  const label = getParamDisplayLabel(paramKey);
  const invalidatedNotice = capability?.invalidatedNotices?.find(
    (n) => n.kind === 'param' && n.key === paramKey
  );

  if (!model) {
    const isExposed = Boolean(capability?.enabledParams?.includes(paramKey));
    return {
      key: paramKey,
      label,
      status: isExposed ? 'exposed_editable' : 'available_unexposed',
      modelDefaultValue: undefined,
      effectiveValue: capability?.paramOverrides?.[paramKey]?.value,
      isOverridden: Boolean(capability?.paramOverrides?.[paramKey]),
      invalidatedNotice,
    };
  }

  const allDefined = getAllDefinedHyperparamMap(model);
  const activeMap = getActiveHyperparamMap(model);
  const activeItem = activeMap.get(paramKey);
  const definedItem = allDefined.get(paramKey);

  // 如果模型明确关闭全局超参开关，或者该参数在模型超参中被显式禁用，或者模型定义了超参列表但不包含该标准超参 → hidden
  if (model.hyperparametersEnabled === false) {
    return {
      key: paramKey,
      label,
      status: 'hidden',
      modelItem: definedItem,
      modelDefaultValue: definedItem?.value,
      effectiveValue: undefined,
      isOverridden: false,
      invalidatedNotice,
    };
  }

  if (definedItem && definedItem.enabled === false) {
    return {
      key: paramKey,
      label,
      status: 'hidden',
      modelItem: definedItem,
      modelDefaultValue: definedItem.value,
      effectiveValue: undefined,
      isOverridden: false,
      invalidatedNotice,
    };
  }

  // 若该参数属于模型配置超参注册表，且当前模型明确配置了超参列表但未包含此键 → 视作未配置/已删除（hidden）
  const hasExplicitModelHyperparams = Array.isArray(model.hyperparameters) && model.hyperparameters.length > 0;
  if (!activeItem && hasExplicitModelHyperparams && KNOWN_REGISTRY_PARAM_KEYS.has(paramKey)) {
    return {
      key: paramKey,
      label,
      status: 'hidden',
      modelDefaultValue: undefined,
      effectiveValue: undefined,
      isOverridden: false,
      invalidatedNotice,
    };
  }

  if (activeItem && activeItem.allowDownstreamEdit === false) {
    return {
      key: paramKey,
      label,
      status: 'locked',
      modelItem: activeItem,
      modelDefaultValue: activeItem.value,
      effectiveValue: activeItem.value,
      isOverridden: false,
      invalidatedNotice,
    };
  }

  const isExposed = Boolean(capability?.enabledParams?.includes(paramKey));
  const overrideEntry = capability?.paramOverrides?.[paramKey];
  const modelDefaultValue = activeItem?.value ?? findHyperparamSpec(paramKey)?.defaultValue;
  const effectiveValue = overrideEntry !== undefined ? overrideEntry.value : modelDefaultValue;
  const isOverridden =
    overrideEntry !== undefined && !deepEqualValue(overrideEntry.value, modelDefaultValue);

  return {
    key: paramKey,
    label,
    status: isExposed ? 'exposed_editable' : 'available_unexposed',
    modelItem: activeItem,
    modelDefaultValue,
    effectiveValue,
    isOverridden,
    invalidatedNotice,
  };
}

/**
 * 获取模型当前可展示给下游的全部超参数治理视图（包含可编辑项与只读锁定项，不含已禁用/已删除项）。
 */
export function listModelDownstreamHyperparams(
  model: ModelConfig | undefined,
  capability?: AICapability
): CapabilityParamGovernanceState[] {
  if (!model || model.hyperparametersEnabled === false) return [];
  const items: CapabilityParamGovernanceState[] = [];
  for (const hp of model.hyperparameters || []) {
    if (!hp.key?.trim() || hp.enabled === false) continue;
    items.push(getCapabilityParamGovernanceState(model, capability, hp.key.trim()));
  }
  return items;
}

export interface RuntimeRequestedFeatures {
  inputModalities?: ModelInputModality[];
  outputModalities?: ModelOutputModality[];
  functionCalling?: boolean;
  structuredOutputs?: boolean;
  reasoning?: boolean;
  streaming?: boolean;
  webSearch?: boolean;
}

export interface RuntimeGovernanceSuccess {
  ok: true;
  effectiveParams: Record<string, unknown>;
  enforcedLockedParams: Array<{
    key: string;
    modelValue: unknown;
    ignoredDownstreamValue?: unknown;
  }>;
  modelSnapshot: TaskModelSnapshot;
}

export interface RuntimeGovernanceFailure {
  ok: false;
  httpStatus: number;
  errorCode: 'ERR_MODEL_OFFLINE' | 'ERR_MODEL_CAPABILITY_DISABLED' | 'ERR_MODEL_PARAM_DISABLED';
  message: string;
  remediationHint: string;
  affectedKey: string;
  modelSnapshot?: TaskModelSnapshot;
}

export function buildImmutableModelSnapshot(
  model: ModelConfig | undefined,
  activeParams: Record<string, unknown>,
  capturedAt: string
): TaskModelSnapshot {
  if (!model) {
    return {
      id: 'unknown',
      alias: '未知模型',
      provider: '未知',
      type: '语言模型',
      activeHyperparams: { ...activeParams },
      capturedAt,
    };
  }
  const caps = model.capabilities || inferDefaultCapabilities(model);
  return {
    id: model.id,
    alias: model.alias || model.id,
    provider: model.provider,
    type: model.type,
    isOpenSource: model.isOpenSource,
    capabilities: {
      ...caps,
      inputModalities: [...caps.inputModalities],
      outputModalities: [...caps.outputModalities],
    },
    activeHyperparams: { ...activeParams },
    capturedAt,
  };
}

/**
 * 生产后端（/api/apps/test-run, /v1/*）与 Demo 引擎共用的运行时治理校验与参数决议器：
 * - Case 1：显式依赖或请求已关闭的能力 → 拒绝调用，返回 ERR_MODEL_CAPABILITY_DISABLED + 友好提示
 * - Case 5：显式传入已删除或已禁用的模型超参数 → 拒绝调用，返回 ERR_MODEL_PARAM_DISABLED + 友好提示；
 *           未传入该禁用参数时正常放行（零误杀）
 * - Case 4：模型已锁定 allowDownstreamEdit=false 的参数 → 忽略下游/请求覆盖值，强制注入模型最新值，不报错
 * - Case 3：未锁定的已启用参数 → 优先请求参数 > 应用/能力覆盖 > 模型最新默认值
 */
export function resolveEffectiveRuntimeGovernance(input: {
  model: ModelConfig | undefined;
  capability?: AICapability;
  appOverrides?: Record<string, unknown>;
  requestOverrides?: Record<string, unknown>;
  requestedFeatures?: RuntimeRequestedFeatures;
  capturedAt: string;
}): RuntimeGovernanceSuccess | RuntimeGovernanceFailure {
  const { model, capability, appOverrides, requestOverrides, requestedFeatures, capturedAt } = input;

  if (!model || !model.enabled) {
    return {
      ok: false,
      httpStatus: 404,
      errorCode: 'ERR_MODEL_OFFLINE',
      message: model
        ? `模型「${model.alias}（${model.id}）」已在模型配置中停用，当前请求无法继续执行。`
        : '目标底模不存在或已下线，无法执行调用。',
      remediationHint: '请前往「模型管理 → 模型配置」重新启用该模型，或在应用/能力配置中切换可用底模。',
      affectedKey: model?.id || 'model',
    };
  }

  const caps = model.capabilities || inferDefaultCapabilities(model);
  const enabledCaps = getEnabledCapabilityKeySet(model);

  // 1. 校验请求所依赖的模型能力是否开启（Case 1）
  const checkCap = (capKey: string): RuntimeGovernanceFailure | null => {
    if (enabledCaps.has(capKey)) return null;
    const label = getCapabilityDisplayLabel(capKey);
    return {
      ok: false,
      httpStatus: 400,
      errorCode: 'ERR_MODEL_CAPABILITY_DISABLED',
      message: `当前请求依赖模型「${model.alias}」的「${label}」能力，但该能力已在模型配置中关闭。`,
      remediationHint: `请前往「模型管理 → 模型配置」重新开启「${label}」，或移除请求中对该能力的依赖后重试。`,
      affectedKey: capKey,
      modelSnapshot: buildImmutableModelSnapshot(model, {}, capturedAt),
    };
  };

  if (requestedFeatures) {
    for (const m of requestedFeatures.inputModalities || []) {
      const fail = checkCap(`input:${m}`);
      if (fail) return fail;
    }
    for (const m of requestedFeatures.outputModalities || []) {
      const fail = checkCap(`output:${m}`);
      if (fail) return fail;
    }
    if (requestedFeatures.functionCalling) {
      const fail = checkCap('feature:functionCalling');
      if (fail) return fail;
    }
    if (requestedFeatures.structuredOutputs) {
      const fail = checkCap('feature:structuredOutputs');
      if (fail) return fail;
    }
    if (requestedFeatures.reasoning) {
      const fail = checkCap('feature:reasoning');
      if (fail) return fail;
    }
    if (requestedFeatures.webSearch) {
      const fail = checkCap('feature:webSearch');
      if (fail) return fail;
    }
  }

  const activeMap = getActiveHyperparamMap(model);
  const allDefinedMap = getAllDefinedHyperparamMap(model);
  const hasExplicitModelHyperparams =
    Array.isArray(model.hyperparameters) && model.hyperparameters.length > 0;

  // 2. 校验请求方显式传入的超参数是否在模型侧已被禁用或删除（Case 5）
  if (requestOverrides) {
    for (const [key, rawVal] of Object.entries(requestOverrides)) {
      if (rawVal === undefined || rawVal === null || rawVal === '') continue;

      // 若显式传入了深度思考/结构化/搜索等强绑定参数但对应能力关闭，也按能力关闭处理
      if ((key === 'enable_thinking' || key === 'reasoning_effort' || key === 'thinking_budget') && !caps.reasoning) {
        const fail = checkCap('feature:reasoning');
        if (fail) return fail;
      }
      if (key === 'response_format' && typeof rawVal === 'object' && !caps.structuredOutputs) {
        const fail = checkCap('feature:structuredOutputs');
        if (fail) return fail;
      }

      const definedItem = allDefinedMap.get(key);
      const isActive = activeMap.has(key);
      const isDisabledOnModel =
        (model.hyperparametersEnabled === false && (KNOWN_REGISTRY_PARAM_KEYS.has(key) || Boolean(definedItem))) ||
        (definedItem !== undefined && definedItem.enabled === false) ||
        (!isActive && hasExplicitModelHyperparams && KNOWN_REGISTRY_PARAM_KEYS.has(key));

      if (isDisabledOnModel) {
        const label = getParamDisplayLabel(key);
        return {
          ok: false,
          httpStatus: 400,
          errorCode: 'ERR_MODEL_PARAM_DISABLED',
          message: `请求显式传入了超参数「${label}」，但模型「${model.alias}」已将该参数禁用或删除。`,
          remediationHint: `请从请求体中移除 ${key} 参数，或前往「模型管理 → 模型配置」重新启用该超参数。`,
          affectedKey: key,
          modelSnapshot: buildImmutableModelSnapshot(model, {}, capturedAt),
        };
      }
    }
  }

  // 3. 合成生效参数：模型默认值 + 允许覆盖的下游值 + 锁定参数强制覆盖（Case 3 & Case 4）
  const effectiveParams: Record<string, unknown> = {};
  const enforcedLockedParams: Array<{
    key: string;
    modelValue: unknown;
    ignoredDownstreamValue?: unknown;
  }> = [];

  for (const [key, hp] of activeMap.entries()) {
    const capOverride = capability?.paramOverrides?.[key]?.value;
    const appVal = appOverrides?.[key];
    const reqVal = requestOverrides?.[key];
    const downstreamCandidate =
      reqVal !== undefined && reqVal !== null && reqVal !== ''
        ? reqVal
        : appVal !== undefined && appVal !== null && appVal !== ''
          ? appVal
          : capOverride;

    if (hp.allowDownstreamEdit === false) {
      // 规则 3（Case 4）：锁定参数强制使用模型最新值，不报错
      effectiveParams[key] = hp.value;
      if (downstreamCandidate !== undefined && !deepEqualValue(downstreamCandidate, hp.value)) {
        enforcedLockedParams.push({
          key,
          modelValue: hp.value,
          ignoredDownstreamValue: downstreamCandidate,
        });
      }
    } else {
      effectiveParams[key] = downstreamCandidate !== undefined ? downstreamCandidate : hp.value;
    }
  }

  // 若模型未显式配置超参列表但 hyperparametersEnabled !== false，兼容透传未禁用的下游覆盖
  if (!hasExplicitModelHyperparams && model.hyperparametersEnabled !== false) {
    const mergedFallback = { ...(appOverrides || {}), ...(requestOverrides || {}) };
    for (const [k, v] of Object.entries(mergedFallback)) {
      if (v !== undefined && v !== null && v !== '' && !(k in effectiveParams)) {
        effectiveParams[k] = v;
      }
    }
  }

  return {
    ok: true,
    effectiveParams,
    enforcedLockedParams,
    modelSnapshot: buildImmutableModelSnapshot(model, effectiveParams, capturedAt),
  };
}

/**
 * 供 GET /v1/models 与内部模型查询接口返回的标准化治理元数据（实时同步可用性、锁定状态与默认值）
 */
export function buildModelGovernanceMetadata(model: ModelConfig) {
  const caps = model.capabilities || inferDefaultCapabilities(model);
  const activeParams =
    model.hyperparametersEnabled === false
      ? []
      : (model.hyperparameters || [])
          .filter((hp) => hp.enabled !== false)
          .map((hp) => ({
            key: hp.key,
            value: hp.value,
            value_type: hp.valueType || 'string',
            allow_downstream_edit: hp.allowDownstreamEdit !== false,
            value_version: hp.valueVersion ?? 1,
          }));
  return {
    capabilities: {
      input_modalities: caps.inputModalities,
      output_modalities: caps.outputModalities,
      function_calling: caps.functionCalling,
      structured_outputs: caps.structuredOutputs,
      reasoning: caps.reasoning,
      streaming: caps.streaming,
      web_search: caps.webSearch,
      prompt_caching: caps.promptCaching,
    },
    hyperparameters_enabled: model.hyperparametersEnabled !== false,
    hyperparameters: activeParams,
  };
}
