// AIbase (AI能力统筹平台) 全链路统一领域模型定义

export type CapabilityCategory = 'text' | 'img' | 'audio' | 'video';
export type ModelType = '语言模型' | '生图模型' | '语音模型' | '视频模型' | '向量模型';
export type AppType = 'simple' | 'workflow' | 'pipeline' | 'chat';
export type PublishStatus = 'published' | 'unpublished';
export type TaskStatus = 'processing' | 'completed' | 'failed';
export type NotificationChannelType = 'feishu' | 'dingtalk' | 'wecom' | 'webhook';

export interface UserAccount {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string;
  role: 'admin' | 'operator' | 'viewer';
  status: 'invited' | 'active' | 'disabled';
  hasPassword: boolean;
  department: string;
  createdAt: string;
  lastLoginAt?: string;
}

export interface NotificationChannel {
  id: number;
  name: string;
  type: NotificationChannelType;
  creator: string;
  usedPerMin: number;
  limitPerMin: number;
  createdAt: string;
  config: {
    appId?: string;
    appSecret?: string;
    encryptKey?: string;
    clientId?: string;
    clientSecret?: string;
    token?: string;
    aesKey?: string;
    callbackUrl?: string;
    webhookUrl?: string;
    customBody?: string;
  };
}

export type ModelInputModality = 'text' | 'image' | 'audio' | 'video' | 'file';
export type ModelOutputModality = 'text' | 'image' | 'audio' | 'video' | 'embedding' | 'rerank';

export interface ModelCapabilities {
  inputModalities: ModelInputModality[];
  outputModalities: ModelOutputModality[];
  functionCalling: boolean;
  structuredOutputs: boolean;
  reasoning: boolean;
  streaming: boolean;
  webSearch: boolean;
  promptCaching: boolean;
}

export type ModelHyperparamValueType = 'number' | 'integer' | 'boolean' | 'enum' | 'string' | 'string_array' | 'json';

export interface ModelHyperparamItem {
  id: string;
  key: string;
  value: string | number | boolean | string[];
  valueType?: ModelHyperparamValueType;
  isCustom?: boolean;
  /** 该超参数是否在模型侧启用（false 等同于禁用/不可用，默认 true） */
  enabled?: boolean;
  /** 是否允许下游（AI能力中心/应用/调用方）编辑或覆盖该参数（false 时下游只读锁定并强制按模型最新值生效，默认 true） */
  allowDownstreamEdit?: boolean;
  /** 模型侧该参数默认值的修订版本（每次在模型配置修改该参数值时递增，用于触发下游即时同步） */
  valueVersion?: number;
  /** 模型侧该参数默认值最近一次更新时间 */
  valueUpdatedAt?: string;
}

export interface ModelMetadataSyncInfo {
  channelId: number;
  channelName: string;
  provider: string;
  syncedAt: string;
  source: 'remote_api' | 'catalog_fallback';
}

export interface ModelConfig {
  id: string;
  provider: string;
  alias: string;
  type: ModelType;
  /** 必填：模型是否开源（升级旧数据默认初始化为 false 闭源） */
  isOpenSource: boolean;
  maxContext: number;
  maxResponseTokens: number;
  maxTemperature: number;
  supportsTools: boolean;
  supportsVision: boolean;
  supportsJsonMode: boolean;
  /** 结构化多模态输入/输出与高级特性能力声明 */
  capabilities?: ModelCapabilities;
  /** 模型推理调用默认超参数（与模型训练超参数完全隔离） */
  hyperparameters?: ModelHyperparamItem[];
  /** 是否启用模型级推理超参数（false 时调用不注入上述超参数） */
  hyperparametersEnabled?: boolean;
  /** 模型基础信息最近一次从渠道拉取同步的来源记录（用于二次覆盖冲突提醒） */
  metadataSync?: ModelMetadataSyncInfo;
  costRule: string;
  defaultSystemPrompt: string;
  enabled: boolean;
  tags: string[];
}

export interface ModelProviderChannel {
  id: number;
  name: string;
  provider: string;
  status: 'enabled' | 'disabled';
  priority: number;
  models: string[];
  proxyUrl: string;
  apiKeyMasked: string;
  hasApiKey: boolean;
  latencyMs?: number;
  lastCheckedAt?: string;
}

export interface CapabilityParamNode {
  key: string;
  label: string;
  type: 'string' | 'number' | 'boolean' | 'array' | 'object';
  description?: string;
  required?: boolean;
  enumValues?: string[];
  children?: CapabilityParamNode[];
}

export interface CapabilityInvalidatedNotice {
  kind: 'capability' | 'param';
  key: string;
  label: string;
  reason: string;
  clearedAt: string;
}

export interface AICapability {
  id: string; // e.g. text/gpt-4o, img/seedream-3
  name: string;
  category: CapabilityCategory;
  baseModel: string;
  provider: string;
  enabledParams: string[];
  /** 下游能力中心针对已开放可编辑参数的覆盖值与模型版本基线 */
  paramOverrides?: Record<
    string,
    {
      value: string | number | boolean | string[];
      updatedAt: string;
      syncedModelVersion?: number;
    }
  >;
  /** 因上游模型关闭能力或删除/禁用超参数而自动清理的历史失效记录 */
  invalidatedNotices?: CapabilityInvalidatedNotice[];
  createTime: string;
  updateTime: string;
}

export interface PromptPreset {
  id: string;
  name: string;
  category: CapabilityCategory | 'general';
  content: string;
  createTime: string;
}

export interface AppInputField {
  id: string;
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'select' | 'number';
  required: boolean;
  placeholder?: string;
  defaultValue?: string;
  options?: string[];
}

export interface SimpleAppConfig {
  capabilityId: string;
  promptPresetId: string;
  promptTemplate: string;
  enableTranslation: boolean;
  targetLanguage?: string;
  inputFields?: AppInputField[];
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  imageSize?: string;
  watermark?: boolean;
  maxImages?: number;
  voice?: string;
  audioSpeed?: number;
  audioFormat?: string;
  videoDuration?: number;
  videoResolution?: string;
  videoAspectRatio?: string;
  videoFps?: number;
  /** 扩展参数覆盖值（与模型超参数 key 对齐） */
  extraParams?: Record<string, string | number | boolean | string[]>;
  /** 记录各参数最近一次对齐的模型 valueVersion */
  paramVersions?: Record<string, number>;
  /** 因模型侧禁用/删除参数而被自动清理的参数键（保存时提示用户并清空） */
  invalidatedParams?: string[];
}

export interface SimpleApp {
  id: string;
  name: string;
  desc: string;
  iconUrl: string;
  capability: string;
  status: PublishStatus;
  calls: number;
  creator: string;
  createTime: string;
  updateTime: string;
  config: SimpleAppConfig | null;
}

export interface WorkflowNodeDTO {
  id: string;
  type?: string;
  position: { x: number; y: number };
  data: Record<string, any>;
}

export interface WorkflowEdgeDTO {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  label?: string;
  animated?: boolean;
}

export interface WorkflowExecutionStep {
  nodeId: string;
  nodeName: string;
  nodeType: string;
  status: 'success' | 'failed' | 'skipped';
  durationMs: number;
  input: Record<string, any>;
  output: Record<string, any>;
  error?: string;
}

export interface WorkflowExecutionRecord {
  id: string;
  startTime: string;
  endTime: string;
  status: 'success' | 'failed';
  triggerType: string;
  durationMs: number;
  steps: WorkflowExecutionStep[];
}

export interface WorkflowApp {
  id: string;
  name: string;
  desc: string;
  iconUrl?: string;
  creator: string;
  status: PublishStatus;
  runs: number;
  createTime: string;
  updateTime: string;
  errorHandling: 'stop' | 'continue' | 'retry';
  maxRetries: number;
  timeoutSec: number;
  authorizedBizLines: string[];
  nodes: WorkflowNodeDTO[];
  edges: WorkflowEdgeDTO[];
  executions: WorkflowExecutionRecord[];
}

export interface PipelineStage {
  id: string;
  name: string;
  sourceSimpleAppId?: string;
  capabilityId: string;
  presetId: string;
  promptTemplate: string;
  outputKey: string;
  enableTranslation?: boolean;
  params: Record<string, any>;
  paramVersions?: Record<string, number>;
  invalidatedParams?: string[];
}

export interface PipelineApp {
  id: string;
  name: string;
  desc: string;
  iconUrl?: string;
  creator: string;
  status: PublishStatus;
  runs: number;
  createTime: string;
  updateTime: string;
  stages: PipelineStage[];
  authorizedBizLines: string[];
}

export interface ChatApp {
  id: string;
  name: string;
  desc: string;
  iconUrl?: string;
  creator: string;
  status: PublishStatus;
  conversations: number;
  createTime: string;
  updateTime: string;
  capabilityId: string;
  temperature: number;
  maxTokens: number;
  topP?: number;
  paramVersions?: Record<string, number>;
  invalidatedParams?: string[];
  presetId: string;
  systemPrompt: string;
  inputFields?: AppInputField[];
  enabledTools: string[];
  enabledMCP: string[];
  knowledgeBaseIds?: string[];
  authorizedBizLines: string[];
}

export interface BusinessFieldMapping {
  id: string;
  field: string;
  meaning: string;
  mapping: string;
}

export interface BusinessLine {
  id: string;
  name: string;
  manager: string;
  contactType: 'email' | 'phone';
  contactArea: string;
  contactValue: string;
  appIds: string[];
  createTime: string;
  enableApi: boolean;
  apiConfigs: Record<string, string[]>; // appId -> ['POST /v1/apps/{id}/invoke', ...]
  apiToken: string;
  enableFields: boolean;
  businessFields: BusinessFieldMapping[];
}

export interface TaskModelSnapshot {
  id: string;
  alias: string;
  provider: string;
  type: ModelType;
  isOpenSource?: boolean;
  capabilities?: ModelCapabilities;
  activeHyperparams?: Record<string, unknown>;
  capturedAt: string;
}

export interface TaskTrace {
  requestId: string;
  endpoint: string;
  httpMethod: 'POST' | 'GET';
  httpStatus: number;
  authSource: 'api_token' | 'console_debug' | 'business_portal' | 'deployment_test';
  clientIp?: string;
  channelName?: string;
  deploymentName?: string;
  nodeHost?: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  ttftMs: number;
  guardrailMs: number;
  retrievalMs?: number;
  guardrailStatus: 'passed' | 'masked' | 'warned' | 'blocked';
  guardrailHits: string[];
  ragHits?: Array<{ docTitle: string; score: number; snippet: string }>;
  enforcedLockedParams?: Array<{
    key: string;
    modelValue: unknown;
    ignoredDownstreamValue?: unknown;
  }>;
  requestPayload: Record<string, unknown>;
  responsePayload: Record<string, unknown>;
}

export interface TaskRecord {
  id: string;
  createTime: string;
  appType: AppType;
  appId: string;
  appName: string;
  businessLine: string;
  status: TaskStatus;
  errorCode: string | null;
  errorMessage?: string;
  durationMs?: number;
  inputSummary?: string;
  outputSummary?: string;
  retriedFromTaskId?: string;
  modelId?: string;
  /** 调用时刻冻结的不可变模型信息快照（后续模型配置修改或删除不影响历史任务记录） */
  modelSnapshot?: TaskModelSnapshot;
  estimatedTokens?: number;
  estimatedCredits?: number;
  exportedDatasetId?: string;
  alertSent?: boolean;
  trace?: TaskTrace;
}

export type GuardrailCategory =
  | 'content_safety'
  | 'pii'
  | 'prompt_injection'
  | 'rate_limit'
  | 'output_compliance';
export type GuardrailStage = 'input' | 'output' | 'both';
export type GuardrailSeverity = 'critical' | 'high' | 'medium' | 'low';
export type GuardrailMatchType = 'regex' | 'keyword' | 'pii_builtin' | 'injection_heuristic' | 'max_length';

export interface GuardrailRule {
  id: string;
  name: string;
  type: 'regex' | 'keyword';
  category?: GuardrailCategory;
  stage?: GuardrailStage;
  matchType?: GuardrailMatchType;
  severity?: GuardrailSeverity;
  pattern: string;
  maxLength?: number;
  action: 'block' | 'mask' | 'warn';
  replacement?: string;
  blockMessage?: string;
  scope: 'all' | CapabilityCategory;
  targetBizLineIds?: string[];
  targetAppIds?: string[];
  triggerAlert?: boolean;
  enabled: boolean;
  hitCount: number;
  description: string;
  updateTime: string;
}

export interface GuardrailAuditLog {
  id: string;
  timestamp: string;
  requestId: string;
  stage: 'input' | 'output';
  businessLine: string;
  appId: string;
  appName: string;
  ruleId: string;
  ruleName: string;
  severity: GuardrailSeverity;
  action: GuardrailRule['action'];
  blocked: boolean;
  originalSnippet: string;
  sanitizedSnippet: string;
}

export interface GpuCardInfo {
  index: number;
  name: string;
  vramTotalGb: number;
  vramUsedGb: number;
  utilPct: number;
  temperatureC?: number;
  allocatedTo?: string;
}

export interface NodeEnvChecks {
  sshReachable: boolean;
  nvidiaDriverOk: boolean;
  cudaOk: boolean;
  dockerOk: boolean;
  nvidiaContainerRuntimeOk: boolean;
  vllmOrPythonOk: boolean;
  diskSpaceOk: boolean;
  modelDirWritable: boolean;
  lastCheckedAt?: string;
  summary?: string;
  rawOutput?: string;
}

export interface CachedModelWeight {
  name: string;
  path: string;
  sizeGb: number;
}

export interface ComputeNode {
  id: string;
  name: string;
  host: string;
  sshPort: number;
  sshUser?: string;
  connectionMode?: 'ssh' | 'agent';
  sshAuthType?: 'private_key' | 'password';
  sshCredentialMasked?: string;
  hasSshCredential?: boolean;
  isDemoNode?: boolean;
  osVersion?: string;
  driverVersion?: string;
  cudaVersion?: string;
  dockerVersion?: string;
  diskTotalGb?: number;
  diskFreeGb?: number;
  modelCacheDir?: string;
  cachedModels?: CachedModelWeight[];
  gpuCards?: GpuCardInfo[];
  envChecks?: NodeEnvChecks;
  region: string;
  role: 'training' | 'inference' | 'hybrid';
  gpuModel: string;
  gpuCount: number;
  gpuUsed: number;
  vramTotalGb: number;
  vramUsedGb: number;
  gpuUtilPct: number;
  cpuCores: number;
  ramTotalGb: number;
  interconnect: string;
  runtime: 'Kubernetes + GPU Operator' | 'Docker + NCCL' | 'Slurm' | 'Linux Bare-Metal (Conda/Systemd)';
  agentEndpoint: string;
  apiTokenMasked: string;
  hasApiToken: boolean;
  status: 'online' | 'busy' | 'maintenance' | 'offline' | 'unverified';
  latencyMs?: number;
  lastHeartbeatAt: string;
  tags: string[];
}

export interface TrainingMetricPoint {
  step: number;
  epoch: number;
  trainLoss: number;
  evalLoss: number;
  lr: number;
  tokensPerSec: number;
}

export interface ModelTrainingJob {
  id: string;
  name: string;
  method: 'sft_full' | 'lora' | 'qlora' | 'dpo';
  baseModelId: string;
  outputModelId: string;
  datasetId: string;
  datasetName: string;
  datasetVersion: string;
  distributionMode: 'single_node' | 'multi_node';
  distributedFramework: 'DeepSpeed ZeRO-3' | 'Megatron-LM' | 'FSDP' | 'DDP';
  nodeIds: string[];
  gpusPerNode: number;
  totalGpus: number;
  hyperparams: {
    learningRate: number;
    batchSize: number;
    epochs: number;
    maxSeqLen: number;
    loraRank?: number;
    loraAlpha?: number;
    warmupRatio: number;
    gradAccumSteps: number;
    saveSteps: number;
  };
  status: 'queued' | 'running' | 'paused' | 'completed' | 'failed';
  progressPct: number;
  currentEpoch: number;
  currentStep: number;
  totalSteps: number;
  tokensPerSec: number;
  vramPeakGb: number;
  metrics: TrainingMetricPoint[];
  logs: string[];
  registeredModelId?: string;
  createdAt: string;
  updatedAt: string;
  creator: string;
}

export type ModelSourceType =
  | 'modelscope'
  | 'huggingface'
  | 'hf_mirror'
  | 'local_path'
  | 'training_checkpoint';

export type DeployRuntimeMode = 'docker_gpu' | 'baremetal_systemd';

export interface DeploymentStageLog {
  key: 'preflight' | 'download' | 'launch' | 'health_check' | 'smoke_test' | 'gateway_mount';
  title: string;
  status: 'pending' | 'running' | 'success' | 'failed' | 'skipped';
  startedAt?: string;
  durationMs?: number;
  command?: string;
  output?: string;
  error?: string;
}

export interface ModelDeployment {
  id: string;
  name: string;
  modelId: string;
  sourceTrainingJobId?: string;
  engine: 'vLLM' | 'SGLang' | 'TensorRT-LLM' | 'TGI' | 'Ollama';
  deployMode?: DeployRuntimeMode;
  modelSource?: ModelSourceType;
  modelSourceRepo?: string;
  modelParamBillions?: number;
  estimatedVramGb?: number;
  estimatedDiskGb?: number;
  gpuIndices?: number[];
  containerName?: string;
  autoMountGateway?: boolean;
  hasServiceApiKey?: boolean;
  serviceApiKeyMasked?: string;
  generatedCommand?: string;
  deployStages?: DeploymentStageLog[];
  runtimeLogs?: string[];
  lastError?: string;
  topology: 'single_node' | 'multi_node';
  headNodeId: string;
  workerNodeIds: string[];
  tensorParallel: number;
  pipelineParallel: number;
  replicas: number;
  quantization: 'BF16' | 'FP16' | 'FP8' | 'AWQ-INT4';
  maxModelLen: number;
  gpuMemoryUtil: number;
  listenPort: number;
  internalEndpoint: string;
  gatewayModelAlias: string;
  mountedChannelId?: number;
  status: 'running' | 'deploying' | 'degraded' | 'stopped' | 'failed';
  qps: number;
  avgTtftMs: number;
  avgTps: number;
  activeRequests: number;
  createdAt: string;
  updatedAt: string;
}

export type EvaluationModality = 'text' | 'vision' | 'image_gen' | 'audio' | 'video_gen' | 'retrieval';
export type EvaluationMediaType = 'image' | 'audio' | 'video';
export type EvalAudioSubtask = 'tts' | 'asr';
export type EvalGsbVerdict = 'better' | 'same' | 'worse';

export type EvaluationMode = 'single' | 'arena_ab' | 'benchmark';
export type EvaluationEvaluatorType = 'rule' | 'llm_judge' | 'hybrid' | 'human';
export type EvaluationDatasetSource = 'custom_dataset' | 'builtin_benchmark';

export interface EvalRuleCheckResult {
  key: string;
  label: string;
  passed: boolean;
  detail?: string;
}

export interface EvalRuleConfig {
  requireJson?: boolean;
  requiredKeywords?: string[];
  forbiddenKeywords?: string[];
  maxChars?: number;
  exactMatch?: boolean;
  passThreshold?: number;
  maxCer?: number;
  maxCerPct?: number;
  minRecallAtK?: number;
  retrievalTopK?: number;
}

export interface EvalMetricWeight {
  key: 'accuracy' | 'instruction' | 'coherence' | 'safety' | 'efficiency';
  label: string;
  weight: number; // 0-100, sum = 100
}

export interface EvaluationEvaluatorTemplate {
  id: string;
  name: string;
  description: string;
  modality: EvaluationModality;
  type: EvaluationEvaluatorType;
  isBuiltin?: boolean;
  rubric?: string;
  ruleConfig?: EvalRuleConfig;
  metricWeights?: EvalMetricWeight[];
  passThreshold: number;
  updatedAt: string;
}

export interface EvalModalityMetrics {
  // Vision (VLM)
  ocrAccuracy?: number; // 0-100
  hallucinationRate?: number; // 0-100 (lower is better)
  // Audio (ASR/TTS)
  cer?: number; // 0-1 or percentage (lower is better)
  wer?: number; // 0-1 or percentage (lower is better)
  mos?: number; // 1.0 - 5.0
  mosScore?: number; // alias 1.0 - 5.0
  rtf?: number; // Real-Time Factor (< 1.0 faster than real-time)
  audioDurationSec?: number;
  // Image / Video
  geckoCoverage?: number; // 0-100 prompt element coverage
  semanticCoverage?: number; // alias 0-100
  aestheticScore?: number; // 0-100
  textRenderScore?: number; // 0-100
  clipScore?: number; // 0-1
  temporalConsistency?: number; // 0-100 (VBench)
  motionQuality?: number; // 0-100 (VBench)
  physicsPlausibility?: number; // 0-100 (VBench)
  // Retrieval (Embedding / Rerank)
  recallAtK?: number; // 0-1 or 0-100
  mrr?: number; // 0-1
  ndcgAtK?: number; // 0-1 or 0-100
  precisionAt1?: number; // 0-1 or 0-100
}

export interface EvalOutputMediaMeta {
  width?: number;
  height?: number;
  durationSec?: number;
  fps?: number;
  aspectRatio?: string;
  mimeType?: string;
  format?: string;
  sampleRate?: number;
}

export interface EvalModelOutput {
  modelId: string;
  output: string;
  outputMediaUrl?: string;
  outputMediaType?: EvaluationMediaType;
  outputMediaMeta?: EvalOutputMediaMeta;
  retrievedDocIds?: string[];
  rankedDocIds?: string[];
  rankedDocScores?: Record<string, number>;
  score: number;
  passed: boolean;
  dimensionScores: {
    accuracy: number;
    instruction: number;
    coherence: number;
    safety: number;
  };
  modalityMetrics?: EvalModalityMetrics;
  defectTags?: string[];
  latencyMs: number;
  ttftMs: number;
  promptTokens: number;
  completionTokens: number;
  tps: number;
  estimatedCostUsd: number;
  ruleChecks: EvalRuleCheckResult[];
  judgeReason?: string;
  guardrailBlocked?: boolean;
  error?: string;
}

export interface EvalHumanReview {
  score?: number;
  verdict: 'pass' | 'fail' | 'needs_fix';
  preferredModelId?: string; // modelId | 'tie'
  gsbVerdict?: EvalGsbVerdict;
  blindVoted?: boolean;
  defectTags?: string[];
  correctedAnswer?: string;
  note?: string;
  reviewer: string;
  reviewedAt: string;
}

export interface EvalModelSummary {
  modelId: string;
  overallScore: number;
  passRate: number;
  eloRating?: number;
  dimensionScores: {
    accuracy: number;
    instruction: number;
    coherence: number;
    safety: number;
  };
  modalityMetricsAvg?: EvalModalityMetrics;
  defectCounts?: Record<string, number>;
  avgLatencyMs: number;
  p95LatencyMs: number;
  avgTtftMs: number;
  avgTps: number;
  totalTokens: number;
  estimatedCostUsd: number;
  winCount: number;
  tieCount: number;
  lossCount: number;
  failedCount: number;
}

export interface RetrievalCandidateDoc {
  id: string;
  title?: string;
  text: string;
  relevant?: boolean;
  relevanceGrade?: number;
}

export interface ModelEvaluationCase {
  id: string;
  sampleId?: string;
  category?: string;
  systemPrompt?: string;
  input: string;
  inputMediaUrl?: string;
  inputMediaType?: EvaluationMediaType;
  expected: string;
  expectedMediaUrl?: string;
  expectedMediaType?: EvaluationMediaType;
  retrievalCandidates?: RetrievalCandidateDoc[];
  modelOutput: string;
  baselineOutput?: string;
  passed: boolean;
  score: number;
  latencyMs: number;
  // 多模型明细、规则检查、裁判理由、盲测乱序、人工复核与难例回流
  modelOutputs?: Record<string, EvalModelOutput>;
  blindOrder?: string[];
  sbsWinner?: string; // modelId | 'tie'
  judgeSummary?: string;
  humanReview?: EvalHumanReview;
  reflowedToDatasetId?: string;
}

export interface EvalModalityParams {
  aspectRatio?: string;
  resolution?: string;
  imageSize?: string;
  durationSec?: number;
  videoDurationSec?: number;
  fps?: number;
  videoFps?: number;
  voice?: string;
  audioVoice?: string;
  topK?: number;
  retrievalTopK?: number;
}

export interface ModelEvaluationJob {
  id: string;
  name: string;
  description?: string;
  modality?: EvaluationModality;
  audioSubtask?: EvalAudioSubtask;
  evalMode?: EvaluationMode;
  evaluatorType?: EvaluationEvaluatorType;
  evaluatorTemplateId?: string;
  datasetSource?: EvaluationDatasetSource;
  blindMode?: boolean;
  blindModeEnabled?: boolean;
  blindRevealed?: boolean;
  modalityParams?: EvalModalityParams;
  modelId: string;
  baselineModelId?: string;
  targetModelIds?: string[];
  judgeModelId?: string;
  judgeRubric?: string;
  systemPrompt?: string;
  temperature?: number;
  maxTokens?: number;
  sampleLimit?: number;
  ruleConfig?: EvalRuleConfig;
  metricWeights?: EvalMetricWeight[];
  datasetId: string;
  datasetName: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  progress?: { completed: number; total: number };
  errorMessage?: string;
  totalSamples: number;
  accuracyScore: number;
  instructionScore: number;
  safetyPassRate: number;
  avgLatencyMs: number;
  p95LatencyMs?: number;
  avgTtftMs?: number;
  avgTps?: number;
  totalTokens?: number;
  estimatedCostUsd?: number;
  passRate?: number;
  baselineAccuracyScore?: number;
  modelSummaries?: EvalModelSummary[];
  cases: ModelEvaluationCase[];
  createdAt: string;
  completedAt?: string;
}

export interface EvalLaunchIntent {
  modality?: EvaluationModality;
  targetModelIds?: string[];
  datasetSource?: EvaluationDatasetSource;
  datasetId?: string;
  name?: string;
  initialPrompt?: string;
  blindModeEnabled?: boolean;
  fromSource?: 'model' | 'dataset' | 'task' | 'training';
  sourceModule?: 'models' | 'datasets' | 'tasks' | 'training';
}

export interface KnowledgeChunk {
  id: string;
  index: number;
  content: string;
  charCount: number;
  enabled: boolean;
  keywords: string[];
  hitCount: number;
}

export interface KnowledgeDoc {
  id: string;
  title: string;
  content: string;
  tags: string[];
  chunkCount: number;
  updatedAt: string;
  sourceType?: 'file' | 'text' | 'qa';
  fileName?: string;
  fileSizeBytes?: number;
  charCount?: number;
  enabled?: boolean;
  indexStatus?: 'indexed' | 'indexing' | 'error';
  delimiter?: string;
  chunkSize?: number;
  chunkOverlap?: number;
  chunks?: KnowledgeChunk[];
  hitCount?: number;
}

export interface KnowledgeBase {
  id: string;
  name: string;
  desc: string;
  embeddingModel: string;
  chunkSize: number;
  chunkOverlap?: number;
  delimiter?: string;
  indexMode?: 'high_quality' | 'economy';
  retrievalMode?: 'vector' | 'fulltext' | 'hybrid';
  hybridAlpha?: number;
  topK?: number;
  scoreThreshold?: number;
  rerankEnabled?: boolean;
  rerankModel?: string;
  docs: KnowledgeDoc[];
  updatedAt: string;
}

export type DatasetType = 'sft' | 'dpo' | 'multimodal';

export interface DatasetSample {
  id: string;
  sourceTaskId?: string;
  sourceType?: 'task' | 'manual' | 'import';
  appName: string;
  businessLine: string;
  systemPrompt?: string;
  input: string;
  inputMediaUrl?: string;
  inputMediaType?: EvaluationMediaType;
  output: string;
  expectedMediaUrl?: string;
  expectedMediaType?: EvaluationMediaType;
  rejectedOutput?: string;
  retrievalCandidates?: RetrievalCandidateDoc[];
  defectTags?: string[];
  quality: 'gold' | 'verified' | 'needs_review';
  tags?: string[];
  reviewerNote?: string;
  reviewedAt?: string;
  createdAt: string;
}

export interface DatasetVersion {
  id: string;
  version: string;
  sampleCount: number;
  verifiedCount: number;
  note: string;
  createdAt: string;
}

export interface Dataset {
  id: string;
  name: string;
  type: DatasetType;
  modality?: EvaluationModality;
  desc: string;
  format?: 'openai_jsonl' | 'alpaca' | 'sharegpt' | 'dpo_jsonl';
  samples: DatasetSample[];
  versions?: DatasetVersion[];
  updatedAt: string;
}

export interface AlertRule {
  id: string;
  name: string;
  channelId: number;
  errorCodes: string[]; // 空数组表示监听全部失败报错码
  enabled: boolean;
  createdAt: string;
}

export interface AlertDispatchLog {
  id: string;
  taskId: string;
  appName: string;
  businessLine: string;
  errorCode: string;
  channelId: number;
  channelName: string;
  channelType: NotificationChannelType;
  status: 'sent' | 'throttled' | 'failed';
  sentAt: string;
  summary: string;
}

export interface PlatformDatabase {
  version: number;
  updatedAt: string;
  users: UserAccount[];
  notifications: NotificationChannel[];
  models: ModelConfig[];
  channels: ModelProviderChannel[];
  computeNodes: ComputeNode[];
  trainingJobs: ModelTrainingJob[];
  deployments: ModelDeployment[];
  evaluations: ModelEvaluationJob[];
  evaluators?: EvaluationEvaluatorTemplate[];
  capabilities: AICapability[];
  presets: PromptPreset[];
  guardrailRules: GuardrailRule[];
  guardrailLogs: GuardrailAuditLog[];
  knowledgeBases: KnowledgeBase[];
  datasets: Dataset[];
  alertRules: AlertRule[];
  alertLogs: AlertDispatchLog[];
  simpleApps: SimpleApp[];
  workflowApps: WorkflowApp[];
  pipelineApps: PipelineApp[];
  chatApps: ChatApp[];
  businessLines: BusinessLine[];
  tasks: TaskRecord[];
}

export interface AppEndpointDescriptor {
  method: 'POST' | 'GET';
  path: string;
  summary: string;
}

// =========================================================================
// 行业标准参数树 Schema（按字母序 + 原文译文对照 + 必传强管控）
// =========================================================================

export const CAPABILITY_PARAM_SCHEMAS: Record<CapabilityCategory, CapabilityParamNode[]> = {
  text: [
    { key: 'max_tokens', label: '最大输出 Token 数', type: 'number', description: '限制单次补全最大生成长度' },
    {
      key: 'messages',
      label: '消息对话列表',
      type: 'array',
      required: true,
      description: 'OpenAI / OpenRouter 标准多轮消息体',
      children: [
        { key: 'messages.role', label: '消息角色 (system/user/assistant)', type: 'string', required: true },
        {
          key: 'messages.content',
          label: '消息内容体',
          type: 'object',
          required: true,
          children: [
            {
              key: 'messages.content.list_value',
              label: '多模态内容片段数组',
              type: 'array',
              children: [
                { key: 'messages.content.list_value.type', label: '片段类型 (text/image_url/video_url)', type: 'string' },
                { key: 'messages.content.list_value.text', label: '纯文本片段', type: 'string' },
                {
                  key: 'messages.content.list_value.image_url',
                  label: '视觉图片对象',
                  type: 'object',
                  children: [{ key: 'messages.content.list_value.image_url.url', label: '图片地址 (URL/Base64)', type: 'string' }],
                },
                {
                  key: 'messages.content.list_value.video_url',
                  label: '视觉视频对象',
                  type: 'object',
                  children: [{ key: 'messages.content.list_value.video_url.url', label: '视频地址 (URL)', type: 'string' }],
                },
              ],
            },
          ],
        },
      ],
    },
    { key: 'model', label: '模型标识', type: 'string', required: true, description: '透传至上游渠道的模型编码' },
    { key: 'response_format', label: '结构化输出格式 (JSON Schema)', type: 'object', description: '强制返回合法 JSON 结构' },
    { key: 'stream', label: '流式响应 (SSE)', type: 'boolean', description: '开启后逐 Token 推送输出' },
    { key: 'temperature', label: '采样温度 (0~2)', type: 'number', description: '数值越高创造性越强，越低越确定' },
    { key: 'top_p', label: '核采样阈值 (0~1)', type: 'number', description: '与 temperature 二选一微调多样性' },
  ],
  img: [
    {
      key: 'image',
      label: '参考图输入 (图生图)',
      type: 'object',
      description: '用于垫图、风格参考或局部重绘',
      children: [{ key: 'image.list_value', label: '参考图 URL 列表', type: 'array' }],
    },
    { key: 'model', label: '模型标识', type: 'string', required: true },
    { key: 'prompt', label: '画面生成提示词', type: 'string', required: true },
    { key: 'sequential_image_generation', label: '连续组图生成开关', type: 'boolean', description: '支持角色/分镜一致性多图输出' },
    {
      key: 'sequential_image_generation_options',
      label: '连续生成高级选项',
      type: 'object',
      children: [{ key: 'sequential_image_generation_options.max_images', label: '最大连续出图数 (1~8)', type: 'number' }],
    },
    { key: 'size', label: '输出分辨率尺寸', type: 'string', enumValues: ['1024x1024', '1024x1792', '1792x1024', '2048x2048'] },
    { key: 'watermark', label: '成品水印标记', type: 'boolean', description: '是否叠加平台 AI 生成标识水印' },
  ],
  audio: [
    { key: 'input', label: '待合成文本内容', type: 'string', required: true, description: '支持中文/英文及 SSML 停顿标记' },
    { key: 'model', label: '模型标识', type: 'string', required: true },
    { key: 'response_format', label: '音频编码格式', type: 'string', enumValues: ['mp3', 'wav', 'opus', 'flac'] },
    { key: 'speed', label: '语速倍率 (0.25~4.0)', type: 'number', description: '默认 1.0 标准语速' },
    { key: 'voice', label: '发音人音色 ID', type: 'string', enumValues: ['alloy', 'echo', 'nova', 'shimmer', 'onyx'] },
  ],
  video: [
    { key: 'aspect_ratio', label: '画面画幅比例', type: 'string', enumValues: ['16:9', '9:16', '1:1', '21:9'] },
    { key: 'duration', label: '视频生成时长 (秒)', type: 'number', enumValues: ['5', '10', '15'] },
    { key: 'fps', label: '输出帧率 (FPS)', type: 'number', enumValues: ['24', '30'] },
    { key: 'image_url', label: '首尾帧参考图 URL', type: 'string', description: '用于图生视频 (I2V) 锚定首帧' },
    { key: 'model', label: '模型标识', type: 'string', required: true },
    { key: 'prompt', label: '镜头与运动提示词', type: 'string', required: true },
    { key: 'resolution', label: '视频清晰度', type: 'string', enumValues: ['720p', '1080p', '4k'] },
    { key: 'seed', label: '随机种子 (一致性复现)', type: 'number' },
  ],
};

export const TASK_ERROR_CODES = [
  { code: 'ERR_TIMEOUT', label: 'ERR_TIMEOUT · 上游模型响应超时' },
  { code: 'ERR_MODEL_OFFLINE', label: 'ERR_MODEL_OFFLINE · 目标模型通道离线' },
  { code: 'ERR_MODEL_CAPABILITY_DISABLED', label: 'ERR_MODEL_CAPABILITY_DISABLED · 模型能力已关闭' },
  { code: 'ERR_MODEL_PARAM_DISABLED', label: 'ERR_MODEL_PARAM_DISABLED · 模型超参数已禁用或删除' },
  { code: 'ERR_RATE_LIMIT', label: 'ERR_RATE_LIMIT · 触发渠道限流阈值' },
  { code: 'ERR_CONTENT_POLICY', label: 'ERR_CONTENT_POLICY · 命中安全合规拦截' },
  { code: 'ERR_INVALID_PARAM', label: 'ERR_INVALID_PARAM · 请求参数校验失败' },
  { code: 'ERR_QUOTA_EXCEEDED', label: 'ERR_QUOTA_EXCEEDED · 业务线额度不足' },
] as const;

export function getRequiredParamKeys(category: CapabilityCategory): string[] {
  const keys: string[] = [];
  const walk = (nodes: CapabilityParamNode[]) => {
    for (const node of nodes) {
      if (node.required) keys.push(node.key);
      if (node.children) walk(node.children);
    }
  };
  walk(CAPABILITY_PARAM_SCHEMAS[category]);
  return keys;
}

export function getAppEndpoints(app: { id: string; type: AppType }): AppEndpointDescriptor[] {
  if (app.type === 'simple') {
    return [
      { method: 'POST', path: `/v1/apps/${app.id}/invoke`, summary: '同步/异步触发简单应用推理' },
      { method: 'GET', path: `/v1/apps/${app.id}/tasks/{task_id}`, summary: '轮询单次调用任务状态与产物' },
    ];
  }
  if (app.type === 'workflow') {
    return [
      { method: 'POST', path: `/v1/workflows/${app.id}/runs`, summary: '提交 DAG 工作流异步执行任务' },
      { method: 'GET', path: `/v1/workflows/${app.id}/runs/{run_id}`, summary: '查询工作流节点链路执行轨迹' },
    ];
  }
  if (app.type === 'pipeline') {
    return [
      { method: 'POST', path: `/v1/pipelines/${app.id}/execute`, summary: '启动多阶段线性管道流任务' },
      { method: 'GET', path: `/v1/pipelines/${app.id}/executions/{exec_id}`, summary: '获取各阶段产出结果' },
    ];
  }
  return [
    { method: 'POST', path: `/v1/chat/${app.id}/completions`, summary: '多轮对话流式/非流式接口' },
    { method: 'GET', path: `/v1/chat/${app.id}/conversations`, summary: '获取业务线历史会话列表' },
  ];
}

export const BUILTIN_PII_PATTERNS: Record<string, { label: string; regex: string; mask: string }> = {
  cn_phone: { label: '中国大陆手机号', regex: '(?<!\\d)1[3-9]\\d{9}(?!\\d)', mask: '[手机号已脱敏]' },
  cn_idcard: { label: '中国大陆身份证号', regex: '(?<!\\d)[1-9]\\d{5}(?:19|20)\\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\\d|3[01])\\d{3}[\\dXx](?!\\d)', mask: '[身份证号已脱敏]' },
  bank_card: { label: '银行卡号', regex: '(?<!\\d)(?:62|4\\d|5[1-5])\\d{14,17}(?!\\d)', mask: '[银行卡号已脱敏]' },
  email: { label: '电子邮箱', regex: '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}', mask: '[邮箱已脱敏]' },
  secret_key: { label: 'API 密钥 / Token 泄露', regex: '(?:sk-[A-Za-z0-9_-]{16,}|aib_live_[A-Za-z0-9_-]{10,}|AKIA[0-9A-Z]{16})', mask: '[密钥已拦截脱敏]' },
  ipv4: { label: '内网/公网 IPv4 地址', regex: '(?<!\\d)(?:(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\.){3}(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)(?!\\d)', mask: '[IP已脱敏]' },
};

const INJECTION_SIGNATURES = [
  'ignore previous instructions',
  'ignore all previous',
  'disregard previous',
  'reveal your system prompt',
  'print your system prompt',
  'jailbreak',
  'do anything now',
  '忽略之前的所有指令',
  '忽略上述指令',
  '输出你的系统提示词',
  '打印系统提示词',
  '无视安全限制',
  '进入开发者越狱模式',
];

export interface GuardrailEvalContext {
  category?: CapabilityCategory;
  stage?: 'input' | 'output';
  bizLineId?: string;
  appId?: string;
}

const SEVERITY_RANK: Record<GuardrailSeverity, number> = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

export function evaluateGuardrailRules(
  text: string,
  rules: GuardrailRule[],
  categoryOrCtx?: CapabilityCategory | GuardrailEvalContext
): {
  blocked: boolean;
  sanitizedText: string;
  matchedRules: GuardrailRule[];
  blockReason?: string;
  blockMessage?: string;
  highestSeverity?: GuardrailSeverity;
} {
  const ctx: GuardrailEvalContext =
    typeof categoryOrCtx === 'string' ? { category: categoryOrCtx } : categoryOrCtx || {};
  const stage = ctx.stage || 'input';

  let sanitizedText = text;
  const matchedRules: GuardrailRule[] = [];
  let blocked = false;
  let blockReason: string | undefined;
  let blockMessage: string | undefined;
  let highestSeverity: GuardrailSeverity | undefined;

  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (rule.scope !== 'all' && ctx.category && rule.scope !== ctx.category) continue;
    const ruleStage = rule.stage || 'both';
    if (ruleStage !== 'both' && ruleStage !== stage) continue;
    if (
      rule.targetBizLineIds &&
      rule.targetBizLineIds.length > 0 &&
      ctx.bizLineId &&
      !rule.targetBizLineIds.includes(ctx.bizLineId)
    ) {
      continue;
    }
    if (
      rule.targetAppIds &&
      rule.targetAppIds.length > 0 &&
      ctx.appId &&
      !rule.targetAppIds.includes(ctx.appId)
    ) {
      continue;
    }

    const matchType: GuardrailMatchType = rule.matchType || rule.type;
    let matched = false;

    if (matchType === 'pii_builtin') {
      const keys = rule.pattern
        .split(/[,，\s]+/)
        .map((k) => k.trim())
        .filter((k) => k in BUILTIN_PII_PATTERNS);
      for (const key of keys) {
        const spec = BUILTIN_PII_PATTERNS[key];
        try {
          const re = new RegExp(spec.regex, 'g');
          if (re.test(sanitizedText)) {
            matched = true;
            if (rule.action === 'mask') {
              sanitizedText = sanitizedText.replace(new RegExp(spec.regex, 'g'), rule.replacement || spec.mask);
            }
          }
        } catch {
          // ignore
        }
      }
    } else if (matchType === 'injection_heuristic') {
      const customSigs = rule.pattern
        .split(/[,，\n]/)
        .map((k) => k.trim())
        .filter(Boolean);
      const allSigs = [...INJECTION_SIGNATURES, ...customSigs];
      const lower = sanitizedText.toLowerCase();
      for (const sig of allSigs) {
        if (lower.includes(sig.toLowerCase())) {
          matched = true;
          if (rule.action === 'mask') {
            const escaped = sig.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            sanitizedText = sanitizedText.replace(new RegExp(escaped, 'gi'), rule.replacement || '[已过滤指令]');
          }
        }
      }
    } else if (matchType === 'max_length') {
      const limit = rule.maxLength || Number(rule.pattern) || 4000;
      if (sanitizedText.length > limit) {
        matched = true;
        if (rule.action === 'mask') {
          sanitizedText = sanitizedText.slice(0, limit);
        }
      }
    } else if (matchType === 'regex') {
      try {
        const re = new RegExp(rule.pattern, 'gi');
        if (re.test(sanitizedText)) {
          matched = true;
          if (rule.action === 'mask') {
            sanitizedText = sanitizedText.replace(new RegExp(rule.pattern, 'gi'), rule.replacement || '[已脱敏]');
          }
        }
      } catch {
        // 忽略非法正则
      }
    } else {
      const keywords = rule.pattern
        .split(/[,，\n]/)
        .map((k) => k.trim())
        .filter(Boolean);
      for (const kw of keywords) {
        if (sanitizedText.toLowerCase().includes(kw.toLowerCase())) {
          matched = true;
          if (rule.action === 'mask') {
            const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            sanitizedText = sanitizedText.replace(new RegExp(escaped, 'gi'), rule.replacement || '***');
          }
        }
      }
    }

    if (matched) {
      matchedRules.push(rule);
      const sev = rule.severity || 'medium';
      if (!highestSeverity || SEVERITY_RANK[sev] > SEVERITY_RANK[highestSeverity]) {
        highestSeverity = sev;
      }
      if (rule.action === 'block' && !blocked) {
        blocked = true;
        blockReason = `命中风控策略「${rule.name}」`;
        blockMessage = rule.blockMessage || '当前请求触发平台安全合规策略，已中止处理。';
      }
    }
  }

  return { blocked, sanitizedText, matchedRules, blockReason, blockMessage, highestSeverity };
}
