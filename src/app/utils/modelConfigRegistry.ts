import type {
  ModelCapabilities,
  ModelConfig,
  ModelDeployment,
  ModelHyperparamItem,
  ModelHyperparamValueType,
  ModelInputModality,
  ModelMetadataSyncInfo,
  ModelOutputModality,
  ModelProviderChannel,
  ModelType,
} from '../types/platform.ts';

/**
 * 全平台模型调用超参数统一注册表（去重整合自 OpenRouter、Fireworks AI、火山方舟 Ark、
 * 阿里云百炼 DashScope、OpenAI、Anthropic、Google Gemini、Flux/SDXL、可灵 Kling、TTS/ASR、Rerank）。
 * 注意：仅包含「推理调用阶段」超参数，与模型训练/微调超参数（如 learning_rate、lora_rank、epochs）严格隔离。
 */
export interface HyperparamSchemaSpec {
  key: string;
  label: string;
  category: 'sampling' | 'reasoning' | 'image' | 'audio' | 'video' | 'retrieval';
  categoryLabel: string;
  modelTypes: ModelType[];
  valueType: ModelHyperparamValueType;
  defaultValue: string | number | boolean | string[];
  min?: number;
  max?: number;
  step?: number;
  enumOptions?: Array<{ value: string; label: string }>;
  placeholder?: string;
  description: string;
  providers: string[];
}

export const MODEL_HYPERPARAM_REGISTRY: HyperparamSchemaSpec[] = [
  // ============ 1. 采样与解码控制（LLM / VLM） ============
  {
    key: 'temperature',
    label: '采样温度',
    category: 'sampling',
    categoryLabel: '采样与解码',
    modelTypes: ['语言模型'],
    valueType: 'number',
    defaultValue: 0.7,
    min: 0,
    max: 2,
    step: 0.1,
    description: '控制输出随机性，越低越确定，越高越具创造性',
    providers: ['OpenAI', 'OpenRouter', 'Fireworks', '火山引擎', '阿里云', 'Anthropic', 'Google'],
  },
  {
    key: 'top_p',
    label: '核采样阈值 (Top-P)',
    category: 'sampling',
    categoryLabel: '采样与解码',
    modelTypes: ['语言模型'],
    valueType: 'number',
    defaultValue: 0.9,
    min: 0,
    max: 1,
    step: 0.05,
    description: '仅从累积概率达到 Top-P 的最小词集合中采样',
    providers: ['OpenAI', 'OpenRouter', 'Fireworks', '火山引擎', '阿里云', 'Anthropic', 'Google'],
  },
  {
    key: 'top_k',
    label: 'Top-K 截断',
    category: 'sampling',
    categoryLabel: '采样与解码',
    modelTypes: ['语言模型'],
    valueType: 'integer',
    defaultValue: 40,
    min: 0,
    max: 200,
    step: 1,
    description: '每步解码仅保留概率最高的 K 个候选 Token',
    providers: ['OpenRouter', 'Fireworks', '阿里云', 'Anthropic', 'Google'],
  },
  {
    key: 'min_p',
    label: '动态最小概率 (Min-P)',
    category: 'sampling',
    categoryLabel: '采样与解码',
    modelTypes: ['语言模型'],
    valueType: 'number',
    defaultValue: 0.05,
    min: 0,
    max: 1,
    step: 0.01,
    description: '按最高概率 Token 比例过滤低置信长尾词，开源模型常用',
    providers: ['Fireworks', 'OpenRouter', '火山引擎', '自建集群'],
  },
  {
    key: 'max_tokens',
    label: '最大输出 Token',
    category: 'sampling',
    categoryLabel: '采样与解码',
    modelTypes: ['语言模型'],
    valueType: 'integer',
    defaultValue: 2048,
    min: 1,
    max: 131072,
    step: 64,
    description: '单次推理生成的最大输出 Token 上限',
    providers: ['OpenAI', 'OpenRouter', 'Fireworks', '火山引擎', '阿里云', 'Anthropic', 'Google'],
  },
  {
    key: 'max_completion_tokens',
    label: '最大补全 Token（含思考）',
    category: 'sampling',
    categoryLabel: '采样与解码',
    modelTypes: ['语言模型'],
    valueType: 'integer',
    defaultValue: 4096,
    min: 1,
    max: 131072,
    step: 64,
    description: '包含推理链与最终回复的总输出上限（OpenAI 新标准）',
    providers: ['OpenAI', 'OpenRouter', '火山引擎'],
  },
  {
    key: 'frequency_penalty',
    label: '频率惩罚',
    category: 'sampling',
    categoryLabel: '采样与解码',
    modelTypes: ['语言模型'],
    valueType: 'number',
    defaultValue: 0,
    min: -2,
    max: 2,
    step: 0.1,
    description: '按词已出现频次施加惩罚，减少复读',
    providers: ['OpenAI', 'OpenRouter', 'Fireworks', '火山引擎'],
  },
  {
    key: 'presence_penalty',
    label: '存在惩罚',
    category: 'sampling',
    categoryLabel: '采样与解码',
    modelTypes: ['语言模型'],
    valueType: 'number',
    defaultValue: 0,
    min: -2,
    max: 2,
    step: 0.1,
    description: '对已出现过的主题/词汇施加惩罚，鼓励引入新话题',
    providers: ['OpenAI', 'OpenRouter', 'Fireworks', '火山引擎', '阿里云'],
  },
  {
    key: 'repetition_penalty',
    label: '重复惩罚',
    category: 'sampling',
    categoryLabel: '采样与解码',
    modelTypes: ['语言模型'],
    valueType: 'number',
    defaultValue: 1.05,
    min: 0.5,
    max: 2,
    step: 0.05,
    description: '大于 1.0 抑制重复生成（vLLM / 开源权重标准参数）',
    providers: ['Fireworks', 'OpenRouter', '阿里云', '火山引擎', '自建集群'],
  },
  {
    key: 'seed',
    label: '随机种子 (Seed)',
    category: 'sampling',
    categoryLabel: '采样与解码',
    modelTypes: ['语言模型', '生图模型', '视频模型'],
    valueType: 'integer',
    defaultValue: 42,
    min: 0,
    max: 2147483647,
    step: 1,
    description: '固定采样随机数种子以提高复现一致性',
    providers: ['OpenAI', 'OpenRouter', 'Fireworks', '火山引擎', '阿里云', 'Google'],
  },
  {
    key: 'n',
    label: '候选生成数量 (n)',
    category: 'sampling',
    categoryLabel: '采样与解码',
    modelTypes: ['语言模型', '生图模型'],
    valueType: 'integer',
    defaultValue: 1,
    min: 1,
    max: 8,
    step: 1,
    description: '单次调用并行生成的候选结果条数',
    providers: ['OpenAI', 'Fireworks', '阿里云', '火山引擎'],
  },
  {
    key: 'stop',
    label: '停止序列 (Stop)',
    category: 'sampling',
    categoryLabel: '采样与解码',
    modelTypes: ['语言模型'],
    valueType: 'string_array',
    defaultValue: [],
    placeholder: '多个序列用逗号分隔，如 </s>,Observation:',
    description: '命中任一字符串后立即终止输出',
    providers: ['OpenAI', 'OpenRouter', 'Fireworks', '火山引擎', '阿里云', 'Anthropic'],
  },
  {
    key: 'stream',
    label: '流式输出 (Stream)',
    category: 'sampling',
    categoryLabel: '采样与解码',
    modelTypes: ['语言模型'],
    valueType: 'boolean',
    defaultValue: true,
    description: '以 SSE 增量流式返回生成内容',
    providers: ['OpenAI', 'OpenRouter', 'Fireworks', '火山引擎', '阿里云', 'Anthropic', 'Google'],
  },

  // ============ 2. 深度思考、结构化与工具控制 ============
  {
    key: 'reasoning_effort',
    label: '推理思考强度',
    category: 'reasoning',
    categoryLabel: '思考与结构化',
    modelTypes: ['语言模型'],
    valueType: 'enum',
    defaultValue: 'medium',
    enumOptions: [
      { value: 'none', label: 'none（关闭推理）' },
      { value: 'minimal', label: 'minimal（极简）' },
      { value: 'low', label: 'low（低）' },
      { value: 'medium', label: 'medium（中）' },
      { value: 'high', label: 'high（高）' },
      { value: 'xhigh', label: 'xhigh（极高）' },
    ],
    description: '控制推理型模型内部思维链的深度与算力投入',
    providers: ['OpenAI', 'OpenRouter', '火山引擎', 'Google'],
  },
  {
    key: 'enable_thinking',
    label: '开启深度思考',
    category: 'reasoning',
    categoryLabel: '思考与结构化',
    modelTypes: ['语言模型'],
    valueType: 'boolean',
    defaultValue: true,
    description: '控制 Qwen3 / DeepSeek / 豆包思考模型是否输出思维链',
    providers: ['阿里云', '火山引擎', 'DeepSeek', 'Fireworks'],
  },
  {
    key: 'thinking_budget',
    label: '思考预算 Token',
    category: 'reasoning',
    categoryLabel: '思考与结构化',
    modelTypes: ['语言模型'],
    valueType: 'integer',
    defaultValue: 4096,
    min: 0,
    max: 65536,
    step: 256,
    description: '限制内部思维链最多消耗的 Token 数',
    providers: ['Anthropic', 'Google', 'Fireworks', '阿里云', 'OpenRouter'],
  },
  {
    key: 'response_format',
    label: '输出格式约束',
    category: 'reasoning',
    categoryLabel: '思考与结构化',
    modelTypes: ['语言模型'],
    valueType: 'enum',
    defaultValue: 'text',
    enumOptions: [
      { value: 'text', label: 'text（自由文本）' },
      { value: 'json_object', label: 'json_object（严格 JSON）' },
      { value: 'json_schema', label: 'json_schema（Schema 校验）' },
    ],
    description: '强制输出纯文本、合法 JSON 或匹配 JSON Schema',
    providers: ['OpenAI', 'OpenRouter', 'Fireworks', '火山引擎', '阿里云', 'Google'],
  },
  {
    key: 'parallel_tool_calls',
    label: '并行工具调用',
    category: 'reasoning',
    categoryLabel: '思考与结构化',
    modelTypes: ['语言模型'],
    valueType: 'boolean',
    defaultValue: true,
    description: '允许模型在单轮决策中同时触发多个 Function Call',
    providers: ['OpenAI', '火山引擎', '阿里云', 'Fireworks', 'OpenRouter'],
  },
  {
    key: 'tool_choice',
    label: '工具调用策略',
    category: 'reasoning',
    categoryLabel: '思考与结构化',
    modelTypes: ['语言模型'],
    valueType: 'enum',
    defaultValue: 'auto',
    enumOptions: [
      { value: 'auto', label: 'auto（模型自主决策）' },
      { value: 'none', label: 'none（禁止调用工具）' },
      { value: 'required', label: 'required（强制调用工具）' },
    ],
    description: '约束模型是否必须触发已声明的工具函数',
    providers: ['OpenAI', 'OpenRouter', 'Fireworks', '火山引擎', '阿里云', 'Anthropic'],
  },
  {
    key: 'enable_search',
    label: '内置联网搜索',
    category: 'reasoning',
    categoryLabel: '思考与结构化',
    modelTypes: ['语言模型'],
    valueType: 'boolean',
    defaultValue: false,
    description: '启用服务商原生实时搜索增强能力',
    providers: ['阿里云', '火山引擎', 'Google', 'OpenRouter'],
  },
  {
    key: 'logprobs',
    label: '返回对数概率',
    category: 'reasoning',
    categoryLabel: '思考与结构化',
    modelTypes: ['语言模型'],
    valueType: 'boolean',
    defaultValue: false,
    description: '返回每个输出 Token 的 logprob 置信度',
    providers: ['OpenAI', 'OpenRouter', 'Fireworks', '火山引擎', '自建集群'],
  },
  {
    key: 'top_logprobs',
    label: 'Top 对数概率数',
    category: 'reasoning',
    categoryLabel: '思考与结构化',
    modelTypes: ['语言模型'],
    valueType: 'integer',
    defaultValue: 5,
    min: 0,
    max: 20,
    step: 1,
    description: '开启 logprobs 后每个位置返回的候选词概率数量',
    providers: ['OpenAI', 'OpenRouter', 'Fireworks', '火山引擎'],
  },
  {
    key: 'service_tier',
    label: '推理服务等级',
    category: 'reasoning',
    categoryLabel: '思考与结构化',
    modelTypes: ['语言模型'],
    valueType: 'enum',
    defaultValue: 'auto',
    enumOptions: [
      { value: 'auto', label: 'auto（自动调度）' },
      { value: 'default', label: 'default（标准）' },
      { value: 'flex', label: 'flex（低成本弹性）' },
      { value: 'priority', label: 'priority（高优保障）' },
    ],
    description: '控制请求进入标准/弹性/高优吞吐队列',
    providers: ['OpenAI', '火山引擎'],
  },
  {
    key: 'verbosity',
    label: '回复详略度',
    category: 'reasoning',
    categoryLabel: '思考与结构化',
    modelTypes: ['语言模型'],
    valueType: 'enum',
    defaultValue: 'medium',
    enumOptions: [
      { value: 'low', label: 'low（精简）' },
      { value: 'medium', label: 'medium（适中）' },
      { value: 'high', label: 'high（详尽）' },
    ],
    description: '控制生成回复的篇幅详细程度',
    providers: ['OpenAI', 'OpenRouter'],
  },

  // ============ 3. 图像生成参数（T2I / I2I） ============
  {
    key: 'size',
    label: '生成分辨率 (Size)',
    category: 'image',
    categoryLabel: '图像生成',
    modelTypes: ['生图模型'],
    valueType: 'enum',
    defaultValue: '1024x1024',
    enumOptions: [
      { value: '1024x1024', label: '1024×1024 (1:1)' },
      { value: '1024x1792', label: '1024×1792 (9:16 竖版)' },
      { value: '1792x1024', label: '1792×1024 (16:9 横版)' },
      { value: '1280x720', label: '1280×720 (HD)' },
      { value: '720x1280', label: '720×1280 (竖版 HD)' },
      { value: '2048x2048', label: '2048×2048 (2K 超清)' },
    ],
    description: '指定文生图/图生图的像素宽高',
    providers: ['OpenAI', '火山引擎', '阿里云', 'Fireworks', 'OpenRouter'],
  },
  {
    key: 'aspect_ratio',
    label: '画面宽高比',
    category: 'image',
    categoryLabel: '图像生成',
    modelTypes: ['生图模型', '视频模型'],
    valueType: 'enum',
    defaultValue: '1:1',
    enumOptions: [
      { value: '1:1', label: '1:1 方图' },
      { value: '16:9', label: '16:9 宽屏' },
      { value: '9:16', label: '9:16 竖屏' },
      { value: '4:3', label: '4:3 常规' },
      { value: '3:4', label: '3:4 海报' },
      { value: '3:2', label: '3:2 摄影' },
      { value: '21:9', label: '21:9 电影宽幅' },
    ],
    description: '指定生图或视频生成的画幅比例',
    providers: ['Fireworks', 'Google', '火山引擎', '快手可灵', 'OpenRouter'],
  },
  {
    key: 'quality',
    label: '生成画质档位',
    category: 'image',
    categoryLabel: '图像生成',
    modelTypes: ['生图模型'],
    valueType: 'enum',
    defaultValue: 'hd',
    enumOptions: [
      { value: 'standard', label: 'standard（标准）' },
      { value: 'hd', label: 'hd（高清细节）' },
      { value: 'low', label: 'low（快速草稿）' },
      { value: 'medium', label: 'medium（均衡）' },
      { value: 'high', label: 'high（精修）' },
    ],
    description: '控制图像渲染精细度与计费档位',
    providers: ['OpenAI', '火山引擎', '阿里云'],
  },
  {
    key: 'style',
    label: '画面风格倾向',
    category: 'image',
    categoryLabel: '图像生成',
    modelTypes: ['生图模型'],
    valueType: 'enum',
    defaultValue: 'natural',
    enumOptions: [
      { value: 'natural', label: 'natural（自然写实）' },
      { value: 'vivid', label: 'vivid（高饱和商业）' },
      { value: 'photorealistic', label: 'photorealistic（摄影棚拍）' },
      { value: 'anime', label: 'anime（二次元插画）' },
    ],
    description: '控制默认美学风格倾向',
    providers: ['OpenAI', '阿里云', '火山引擎'],
  },
  {
    key: 'guidance_scale',
    label: '提示词引导系数 (CFG)',
    category: 'image',
    categoryLabel: '图像生成',
    modelTypes: ['生图模型', '视频模型'],
    valueType: 'number',
    defaultValue: 7.5,
    min: 1,
    max: 20,
    step: 0.5,
    description: '值越高越严格遵循 Prompt，过低更自由、过高易过饱和',
    providers: ['Fireworks', '火山引擎', '阿里云', '自建集群'],
  },
  {
    key: 'num_inference_steps',
    label: '扩散去噪步数',
    category: 'image',
    categoryLabel: '图像生成',
    modelTypes: ['生图模型', '视频模型'],
    valueType: 'integer',
    defaultValue: 28,
    min: 1,
    max: 100,
    step: 1,
    description: '扩散模型采样步数，步数越高细节越细腻但耗时更长',
    providers: ['Fireworks', '阿里云', '自建集群'],
  },
  {
    key: 'negative_prompt',
    label: '反向提示词',
    category: 'image',
    categoryLabel: '图像生成',
    modelTypes: ['生图模型', '视频模型'],
    valueType: 'string',
    defaultValue: '',
    placeholder: '如 low quality, blurry, watermark, deformed hands',
    description: '指定画面中需要尽量避免出现的元素与瑕疵',
    providers: ['Fireworks', '火山引擎', '阿里云', '快手可灵'],
  },
  {
    key: 'watermark',
    label: '添加平台水印',
    category: 'image',
    categoryLabel: '图像生成',
    modelTypes: ['生图模型', '视频模型'],
    valueType: 'boolean',
    defaultValue: false,
    description: '控制生成图像/视频是否附带 AI 生成标识水印',
    providers: ['火山引擎', '阿里云', '快手可灵'],
  },
  {
    key: 'output_format',
    label: '图像输出格式',
    category: 'image',
    categoryLabel: '图像生成',
    modelTypes: ['生图模型'],
    valueType: 'enum',
    defaultValue: 'png',
    enumOptions: [
      { value: 'png', label: 'png（无损）' },
      { value: 'jpeg', label: 'jpeg（高压缩）' },
      { value: 'webp', label: 'webp（Web 优化）' },
    ],
    description: '返回图像的编码封装格式',
    providers: ['OpenAI', 'Fireworks', '火山引擎', 'Google'],
  },

  // ============ 4. 语音合成与识别参数（TTS / ASR） ============
  {
    key: 'voice',
    label: '默认音色 (Voice)',
    category: 'audio',
    categoryLabel: '语音 TTS/ASR',
    modelTypes: ['语音模型'],
    valueType: 'enum',
    defaultValue: 'alloy',
    enumOptions: [
      { value: 'alloy', label: 'alloy（中性标准）' },
      { value: 'nova', label: 'nova（温暖女声）' },
      { value: 'shimmer', label: 'shimmer（清亮女声）' },
      { value: 'echo', label: 'echo（沉稳男声）' },
      { value: 'onyx', label: 'onyx（低沉播音）' },
      { value: 'zh_female_qingxin', label: '清新女声（火山/百炼）' },
      { value: 'zh_male_chenwen', label: '沉稳男声（火山/百炼）' },
    ],
    description: 'TTS 语音合成的默认发音人音色 ID',
    providers: ['OpenAI', '火山引擎', '阿里云'],
  },
  {
    key: 'speed',
    label: '语音倍速 (Speed)',
    category: 'audio',
    categoryLabel: '语音 TTS/ASR',
    modelTypes: ['语音模型'],
    valueType: 'number',
    defaultValue: 1.0,
    min: 0.25,
    max: 4.0,
    step: 0.05,
    description: 'TTS 合成语速倍率（0.25x ~ 4.0x）',
    providers: ['OpenAI', '火山引擎', '阿里云'],
  },
  {
    key: 'response_audio_format',
    label: '音频输出格式',
    category: 'audio',
    categoryLabel: '语音 TTS/ASR',
    modelTypes: ['语音模型'],
    valueType: 'enum',
    defaultValue: 'mp3',
    enumOptions: [
      { value: 'mp3', label: 'mp3' },
      { value: 'wav', label: 'wav（无损）' },
      { value: 'opus', label: 'opus（低码率实时）' },
      { value: 'aac', label: 'aac' },
      { value: 'flac', label: 'flac' },
      { value: 'pcm', label: 'pcm（原始流）' },
    ],
    description: '语音合成返回的音频编码格式',
    providers: ['OpenAI', '火山引擎', '阿里云'],
  },
  {
    key: 'sample_rate',
    label: '采样率 (Hz)',
    category: 'audio',
    categoryLabel: '语音 TTS/ASR',
    modelTypes: ['语音模型'],
    valueType: 'enum',
    defaultValue: '24000',
    enumOptions: [
      { value: '8000', label: '8000 Hz（电话窄带）' },
      { value: '16000', label: '16000 Hz（语音标准）' },
      { value: '24000', label: '24000 Hz（高清语音）' },
      { value: '44100', label: '44100 Hz（CD 音质）' },
      { value: '48000', label: '48000 Hz（广电母带）' },
    ],
    description: '音频采样频率',
    providers: ['火山引擎', '阿里云', 'OpenAI'],
  },
  {
    key: 'language',
    label: '语音语种',
    category: 'audio',
    categoryLabel: '语音 TTS/ASR',
    modelTypes: ['语音模型'],
    valueType: 'enum',
    defaultValue: 'auto',
    enumOptions: [
      { value: 'auto', label: 'auto（自动检测）' },
      { value: 'zh', label: 'zh（中文）' },
      { value: 'en', label: 'en（英文）' },
      { value: 'ja', label: 'ja（日语）' },
      { value: 'ko', label: 'ko（韩语）' },
    ],
    description: 'ASR 转写或 TTS 合成的语种提示',
    providers: ['OpenAI', 'Fireworks', '火山引擎', '阿里云'],
  },
  {
    key: 'enable_itn',
    label: 'ASR 逆文本归一化',
    category: 'audio',
    categoryLabel: '语音 TTS/ASR',
    modelTypes: ['语音模型'],
    valueType: 'boolean',
    defaultValue: true,
    description: '自动将口语数字/日期/金额转为规范书面格式',
    providers: ['阿里云', '火山引擎'],
  },
  {
    key: 'timestamp_granularities',
    label: 'ASR 时间戳粒度',
    category: 'audio',
    categoryLabel: '语音 TTS/ASR',
    modelTypes: ['语音模型'],
    valueType: 'enum',
    defaultValue: 'segment',
    enumOptions: [
      { value: 'segment', label: 'segment（按句段）' },
      { value: 'word', label: 'word（逐词对齐）' },
    ],
    description: '语音识别返回字幕时间戳的颗粒度',
    providers: ['OpenAI', 'Fireworks'],
  },

  // ============ 5. 视频生成参数（T2V / I2V） ============
  {
    key: 'duration',
    label: '视频时长 (秒)',
    category: 'video',
    categoryLabel: '视频生成',
    modelTypes: ['视频模型'],
    valueType: 'enum',
    defaultValue: '5',
    enumOptions: [
      { value: '4', label: '4 秒' },
      { value: '5', label: '5 秒' },
      { value: '8', label: '8 秒' },
      { value: '10', label: '10 秒' },
      { value: '15', label: '15 秒' },
    ],
    description: '生成视频片段的总时长',
    providers: ['快手可灵', '火山引擎', '阿里云', 'Google', 'OpenAI'],
  },
  {
    key: 'resolution',
    label: '视频分辨率',
    category: 'video',
    categoryLabel: '视频生成',
    modelTypes: ['视频模型'],
    valueType: 'enum',
    defaultValue: '1080p',
    enumOptions: [
      { value: '480p', label: '480p（标清快速）' },
      { value: '720p', label: '720p（高清）' },
      { value: '1080p', label: '1080p（全高清）' },
      { value: '4K', label: '4K（超清）' },
    ],
    description: '视频输出清晰度档位',
    providers: ['快手可灵', '火山引擎', '阿里云', 'Google'],
  },
  {
    key: 'fps',
    label: '视频帧率 (FPS)',
    category: 'video',
    categoryLabel: '视频生成',
    modelTypes: ['视频模型'],
    valueType: 'enum',
    defaultValue: '24',
    enumOptions: [
      { value: '16', label: '16 FPS' },
      { value: '24', label: '24 FPS（电影感）' },
      { value: '30', label: '30 FPS（流畅）' },
      { value: '60', label: '60 FPS（高帧率）' },
    ],
    description: '视频每秒帧数',
    providers: ['快手可灵', '火山引擎', '阿里云'],
  },
  {
    key: 'camera_control',
    label: '运镜控制',
    category: 'video',
    categoryLabel: '视频生成',
    modelTypes: ['视频模型'],
    valueType: 'enum',
    defaultValue: 'auto',
    enumOptions: [
      { value: 'auto', label: 'auto（自动运镜）' },
      { value: 'static', label: 'static（固定机位）' },
      { value: 'pan_left', label: 'pan_left（左摇）' },
      { value: 'pan_right', label: 'pan_right（右摇）' },
      { value: 'zoom_in', label: 'zoom_in（推镜）' },
      { value: 'zoom_out', label: 'zoom_out（拉镜）' },
      { value: 'orbit', label: 'orbit（环绕）' },
    ],
    description: '预设镜头运动轨迹',
    providers: ['快手可灵', '火山引擎', 'Google'],
  },
  {
    key: 'generate_audio',
    label: '同步生成配音/音效',
    category: 'video',
    categoryLabel: '视频生成',
    modelTypes: ['视频模型'],
    valueType: 'boolean',
    defaultValue: true,
    description: '支持音画同生的视频模型自动生成环境音与配乐',
    providers: ['Google', '火山引擎', '快手可灵'],
  },

  // ============ 6. 向量化与重排参数（Embedding / Rerank） ============
  {
    key: 'dimensions',
    label: '向量输出维度',
    category: 'retrieval',
    categoryLabel: '向量与重排',
    modelTypes: ['向量模型'],
    valueType: 'integer',
    defaultValue: 1024,
    min: 64,
    max: 4096,
    step: 64,
    description: '支持 Matryoshka 降维的向量模型输出维度',
    providers: ['OpenAI', '阿里云', '火山引擎', 'Fireworks', 'Google'],
  },
  {
    key: 'encoding_format',
    label: '向量编码格式',
    category: 'retrieval',
    categoryLabel: '向量与重排',
    modelTypes: ['向量模型'],
    valueType: 'enum',
    defaultValue: 'float',
    enumOptions: [
      { value: 'float', label: 'float（浮点数组）' },
      { value: 'base64', label: 'base64（压缩二进制）' },
    ],
    description: '向量响应数据的编码表示方式',
    providers: ['OpenAI', 'Fireworks', 'OpenRouter'],
  },
  {
    key: 'top_n',
    label: '重排返回 Top-N',
    category: 'retrieval',
    categoryLabel: '向量与重排',
    modelTypes: ['向量模型'],
    valueType: 'integer',
    defaultValue: 5,
    min: 1,
    max: 100,
    step: 1,
    description: 'Rerank 重排接口返回的最相关文档条数',
    providers: ['Fireworks', '阿里云', '火山引擎', '自建集群'],
  },
  {
    key: 'return_documents',
    label: '重排回传原文',
    category: 'retrieval',
    categoryLabel: '向量与重排',
    modelTypes: ['向量模型'],
    valueType: 'boolean',
    defaultValue: true,
    description: 'Rerank 响应中是否同时包含原始文档正文',
    providers: ['Fireworks', '阿里云', '自建集群'],
  },
  {
    key: 'normalize',
    label: 'L2 向量归一化',
    category: 'retrieval',
    categoryLabel: '向量与重排',
    modelTypes: ['向量模型'],
    valueType: 'boolean',
    defaultValue: true,
    description: '将输出向量归一化为单位长度以优化余弦检索',
    providers: ['Fireworks', '自建集群', '阿里云'],
  },
];

const HYPERPARAM_MAP = new Map(MODEL_HYPERPARAM_REGISTRY.map((s) => [s.key, s]));

export function findHyperparamSpec(key: string): HyperparamSchemaSpec | undefined {
  return HYPERPARAM_MAP.get(key.trim());
}

export const INPUT_MODALITY_LABELS: Record<ModelInputModality, string> = {
  text: '文本输入',
  image: '图片输入',
  audio: '音频输入',
  video: '视频输入',
  file: '文档/PDF 输入',
};

export const OUTPUT_MODALITY_LABELS: Record<ModelOutputModality, string> = {
  text: '文本输出',
  image: '图片输出',
  audio: '音频输出',
  video: '视频输出',
  embedding: '向量输出',
  rerank: '重排打分输出',
};

export const MODEL_FEATURE_LABELS: Array<{
  key: keyof Pick<
    ModelCapabilities,
    'functionCalling' | 'structuredOutputs' | 'reasoning' | 'streaming' | 'webSearch' | 'promptCaching'
  >;
  label: string;
  shortLabel: string;
}> = [
  { key: 'functionCalling', label: '工具/函数调用 (Tools)', shortLabel: '工具调用' },
  { key: 'structuredOutputs', label: '结构化 JSON 输出', shortLabel: 'JSON Schema' },
  { key: 'reasoning', label: '深度思考 / 思维链 (CoT)', shortLabel: '深度思考' },
  { key: 'streaming', label: '流式输出 (SSE)', shortLabel: '流式输出' },
  { key: 'webSearch', label: '原生联网搜索', shortLabel: '联网搜索' },
  { key: 'promptCaching', label: '上下文前缀缓存', shortLabel: '上下文缓存' },
];

/**
 * 根据模型类型、ID 与旧版布尔字段推导结构化多模态能力
 */
export function inferDefaultCapabilities(
  model: Partial<ModelConfig> & { id?: string; type?: ModelType }
): ModelCapabilities {
  const idLower = String(model.id || '').toLowerCase();
  const type: ModelType = model.type || '语言模型';
  const existing = model.capabilities;

  if (existing) {
    return {
      inputModalities:
        Array.isArray(existing.inputModalities) && existing.inputModalities.length > 0
          ? existing.inputModalities
          : ['text'],
      outputModalities:
        Array.isArray(existing.outputModalities) && existing.outputModalities.length > 0
          ? existing.outputModalities
          : ['text'],
      functionCalling: Boolean(existing.functionCalling),
      structuredOutputs: Boolean(existing.structuredOutputs),
      reasoning: Boolean(existing.reasoning),
      streaming: existing.streaming !== false,
      webSearch: Boolean(existing.webSearch),
      promptCaching: Boolean(existing.promptCaching),
    };
  }

  if (type === '生图模型') {
    const inputs: ModelInputModality[] = model.supportsVision ? ['text', 'image'] : ['text'];
    return {
      inputModalities: inputs,
      outputModalities: ['image'],
      functionCalling: false,
      structuredOutputs: false,
      reasoning: false,
      streaming: false,
      webSearch: false,
      promptCaching: false,
    };
  }
  if (type === '语音模型') {
    const isAsr = /whisper|asr|paraformer|sensevoice|transcrib/.test(idLower);
    const isTts = /tts|speech|cosyvoice|voice|audio/.test(idLower) && !isAsr;
    return {
      inputModalities: isAsr ? ['audio'] : isTts ? ['text'] : ['text', 'audio'],
      outputModalities: isAsr ? ['text'] : isTts ? ['audio'] : ['text', 'audio'],
      functionCalling: false,
      structuredOutputs: false,
      reasoning: false,
      streaming: true,
      webSearch: false,
      promptCaching: false,
    };
  }
  if (type === '视频模型') {
    return {
      inputModalities: model.supportsVision ? ['text', 'image'] : ['text'],
      outputModalities: ['video'],
      functionCalling: false,
      structuredOutputs: false,
      reasoning: false,
      streaming: false,
      webSearch: false,
      promptCaching: false,
    };
  }
  if (type === '向量模型') {
    const isRerank = /rerank|bge-rerank/.test(idLower);
    return {
      inputModalities: ['text'],
      outputModalities: isRerank ? ['rerank'] : ['embedding'],
      functionCalling: false,
      structuredOutputs: false,
      reasoning: false,
      streaming: false,
      webSearch: false,
      promptCaching: false,
    };
  }

  // 语言模型
  const inputs: ModelInputModality[] = ['text'];
  if (model.supportsVision || /4o|claude-3|gemini|vl|vision|qvq|seed-1\.5/.test(idLower)) {
    inputs.push('image');
  }
  if (/gemini-2\.5|gpt-4o-audio|omni/.test(idLower)) {
    inputs.push('audio');
  }
  if (/gemini-2\.5|claude-3\.7|gpt-4o/.test(idLower)) {
    inputs.push('file');
  }
  const isReasoning = /r1|o1|o3|o4|thinking|qwq|reasoner|claude-3-7/.test(idLower);
  return {
    inputModalities: Array.from(new Set(inputs)),
    outputModalities: ['text'],
    functionCalling: model.supportsTools ?? true,
    structuredOutputs: model.supportsJsonMode ?? true,
    reasoning: isReasoning,
    streaming: true,
    webSearch: /gemini|doubao|qwen/.test(idLower),
    promptCaching: /claude|gpt-4|gemini|deepseek/.test(idLower),
  };
}

/**
 * 归一化模型配置（关键升级约束：旧数据缺少 isOpenSource 时一律初始化为 false 闭源）
 */
export function normalizeModelConfig(raw: Partial<ModelConfig> & { id: string }): ModelConfig {
  const type: ModelType = raw.type || '语言模型';
  const capabilities = inferDefaultCapabilities({ ...raw, type });
  const isOpenSource = typeof raw.isOpenSource === 'boolean' ? raw.isOpenSource : false;

  const supportsVision = capabilities.inputModalities.includes('image');
  const supportsTools = capabilities.functionCalling;
  const supportsJsonMode = capabilities.structuredOutputs;

  const hyperparameters: ModelHyperparamItem[] = Array.isArray(raw.hyperparameters)
    ? raw.hyperparameters
        .filter((h) => h && typeof h.key === 'string' && h.key.trim().length > 0)
        .map((h, idx) => ({
          id: h.id || `hp_${idx + 1}`,
          key: h.key.trim(),
          value: h.value,
          valueType: h.valueType || findHyperparamSpec(h.key)?.valueType || 'string',
          isCustom: h.isCustom ?? !findHyperparamSpec(h.key),
          enabled: h.enabled ?? true,
          allowDownstreamEdit: h.allowDownstreamEdit ?? true,
          valueVersion: typeof h.valueVersion === 'number' && h.valueVersion >= 1 ? h.valueVersion : 1,
          valueUpdatedAt: h.valueUpdatedAt,
        }))
    : [];

  return {
    id: raw.id.trim(),
    provider: raw.provider || 'OpenAI',
    alias: raw.alias?.trim() || raw.id.trim(),
    type,
    isOpenSource,
    maxContext: typeof raw.maxContext === 'number' && raw.maxContext > 0 ? raw.maxContext : 128000,
    maxResponseTokens:
      typeof raw.maxResponseTokens === 'number' && raw.maxResponseTokens >= 0
        ? raw.maxResponseTokens
        : type === '语言模型'
          ? 8192
          : 0,
    maxTemperature:
      typeof raw.maxTemperature === 'number' && raw.maxTemperature >= 0
        ? raw.maxTemperature
        : 2.0,
    supportsTools,
    supportsVision,
    supportsJsonMode,
    capabilities,
    hyperparameters,
    hyperparametersEnabled: raw.hyperparametersEnabled ?? true,
    metadataSync: raw.metadataSync,
    costRule: raw.costRule || '1.0 积分 / 1K Tokens',
    defaultSystemPrompt: raw.defaultSystemPrompt || '',
    enabled: raw.enabled ?? true,
    tags: Array.isArray(raw.tags) ? raw.tags : [],
  };
}

/**
 * 将模型配置中的推理超参数转为运行时可直接合并进上游 API 请求体的键值对象。
 * 当 hyperparametersEnabled === false 时严格返回空对象（不注入任何模型级超参数）。
 */
export function buildActiveHyperparamPayload(
  model: ModelConfig | undefined,
  overrides?: Record<string, unknown>
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const lockedKeys = new Set<string>();
  const disabledKeys = new Set<string>();

  if (model && model.hyperparametersEnabled !== false && Array.isArray(model.hyperparameters)) {
    for (const item of model.hyperparameters) {
      const key = item.key.trim();
      if (!key) continue;
      if (item.enabled === false) {
        disabledKeys.add(key);
        continue;
      }
      if (item.allowDownstreamEdit === false) {
        lockedKeys.add(key);
      }
      if (item.value === '' || item.value === undefined || item.value === null) continue;
      const spec = findHyperparamSpec(key);
      const vt = item.valueType || spec?.valueType || 'string';

      if (vt === 'number') {
        const num = Number(item.value);
        if (!Number.isNaN(num)) result[key] = num;
      } else if (vt === 'integer') {
        const num = Math.round(Number(item.value));
        if (!Number.isNaN(num)) result[key] = num;
      } else if (vt === 'boolean') {
        result[key] =
          typeof item.value === 'boolean'
            ? item.value
            : String(item.value).toLowerCase() === 'true';
      } else if (vt === 'string_array') {
        if (Array.isArray(item.value)) {
          const arr = item.value.map((s) => String(s).trim()).filter(Boolean);
          if (arr.length > 0) result[key] = arr;
        } else {
          const arr = String(item.value)
            .split(/[,，\n]/)
            .map((s) => s.trim())
            .filter(Boolean);
          if (arr.length > 0) result[key] = arr;
        }
      } else if (vt === 'json') {
        if (typeof item.value === 'string') {
          try {
            result[key] = JSON.parse(item.value);
          } catch {
            result[key] = item.value;
          }
        } else {
          result[key] = item.value;
        }
      } else if (key === 'response_format' && typeof item.value === 'string') {
        if (item.value === 'json_object') {
          result[key] = { type: 'json_object' };
        } else if (item.value !== 'text') {
          result[key] = { type: item.value };
        }
      } else {
        result[key] = item.value;
      }
    }
  } else if (model && model.hyperparametersEnabled === false && Array.isArray(model.hyperparameters)) {
    for (const item of model.hyperparameters) {
      if (item.key?.trim()) disabledKeys.add(item.key.trim());
    }
  }

  if (overrides) {
    for (const [k, v] of Object.entries(overrides)) {
      if (v === undefined || v === null || v === '') continue;
      if (lockedKeys.has(k) || disabledKeys.has(k)) continue;
      result[k] = v;
    }
  }
  return result;
}

/**
 * 全链路模型可用性（A & B -> C -> D 前置条件）判定：
 * - A: 模型已在「模型配置」启用 (enabled === true)
 * - B: 存在已启用且配置了真实密钥的渠道，或存在运行中的自建推理部署
 */
export interface ModelReadinessStatus {
  ready: boolean;
  code: 'READY' | 'NOT_FOUND' | 'DISABLED' | 'NO_CHANNEL' | 'MISSING_API_KEY';
  reason?: string;
  suggestion?: string;
  activeChannelName?: string;
  activeChannelId?: number;
  isSelfHosted?: boolean;
  missingKeyOnly?: boolean;
}

export function getModelReadiness(
  model: ModelConfig | undefined,
  channels: ModelProviderChannel[],
  deployments: ModelDeployment[]
): ModelReadinessStatus {
  if (!model) {
    return {
      ready: false,
      code: 'NOT_FOUND',
      reason: '所选模型在平台模型库中不存在',
      suggestion: '请前往「模型管理 → 模型配置」登记或重新选择底模',
    };
  }
  if (!model.enabled) {
    return {
      ready: false,
      code: 'DISABLED',
      reason: `模型「${model.id}」已在模型配置中停用`,
      suggestion: '请前往「模型管理 → 模型配置」启用该模型或切换至其他底模',
    };
  }
  const runningDep = (deployments || []).find(
    (d) => d.status === 'running' && (d.gatewayModelAlias === model.id || d.modelId === model.id)
  );
  if (runningDep) {
    return {
      ready: true,
      code: 'READY',
      activeChannelName: `自建部署 · ${runningDep.name}`,
      activeChannelId: runningDep.mountedChannelId,
      isSelfHosted: true,
    };
  }
  const matchedEnabled = (channels || [])
    .filter((c) => c.status === 'enabled' && c.models.some((m) => m.trim() === model.id.trim()))
    .sort((a, b) => Number(b.hasApiKey) - Number(a.hasApiKey) || b.priority - a.priority);

  if (matchedEnabled.length === 0) {
    return {
      ready: false,
      code: 'NO_CHANNEL',
      reason: `模型「${model.id}」尚未挂载至任何已启用的供应商渠道`,
      suggestion: '请前往「模型管理 → 供应商渠道」启用并关联该模型',
    };
  }
  const withKey = matchedEnabled.find((c) => c.hasApiKey);
  if (!withKey) {
    return {
      ready: false,
      code: 'MISSING_API_KEY',
      missingKeyOnly: true,
      activeChannelName: matchedEnabled[0].name,
      activeChannelId: matchedEnabled[0].id,
      reason: `模型「${model.id}」关联渠道「${matchedEnabled[0].name}」尚未配置真实 API Key`,
      suggestion: '请前往「模型管理 → 供应商渠道」编辑该渠道并填写 API Key',
    };
  }
  return {
    ready: true,
    code: 'READY',
    activeChannelName: withKey.name,
    activeChannelId: withKey.id,
    isSelfHosted: false,
  };
}

/**
 * 渠道拉取到的单个模型标准化基础信息
 */
export interface DiscoveredRemoteModelMetadata {
  id: string;
  alias: string;
  provider: string;
  type: ModelType;
  isOpenSource: boolean;
  maxContext: number;
  maxResponseTokens: number;
  capabilities: ModelCapabilities;
  hyperparameters: ModelHyperparamItem[];
  source: 'remote_api' | 'catalog_fallback';
  rawSupportedParameters?: string[];
}

const KNOWN_OPEN_SOURCE_PATTERNS = [
  /qwen/i,
  /deepseek/i,
  /llama/i,
  /mistral/i,
  /mixtral/i,
  /gemma/i,
  /yi-/i,
  /glm-4-9b|chatglm/i,
  /flux\.1-(dev|schnell)/i,
  /sdxl|stable-diffusion/i,
  /whisper/i,
  /bge-|m3e-|gte-|e5-|nomic-embed/i,
  /cosyvoice|sensevoice|paraformer/i,
  /wan2\.|wanx-open|cogvideo|hunyuanvideo/i,
];

function inferTypeFromModelId(id: string, arch?: { output_modalities?: string[]; input_modalities?: string[] }): ModelType {
  const out = arch?.output_modalities || [];
  if (out.includes('image')) return '生图模型';
  if (out.includes('video')) return '视频模型';
  if (out.includes('audio') || out.includes('speech')) return '语音模型';
  if (out.includes('embeddings') || out.includes('embedding') || out.includes('rerank')) return '向量模型';

  const lower = id.toLowerCase();
  if (/embed|bge-|rerank|text-embedding/.test(lower)) return '向量模型';
  if (/seedream|dall-e|gpt-image|flux|imagen|midjourney|wanx.*t2i|sdxl|kolors/.test(lower)) return '生图模型';
  if (/kling|sora|veo|seedance|runway|video|t2v|i2v/.test(lower)) return '视频模型';
  if (/tts|whisper|asr|cosyvoice|sensevoice|paraformer|seed-audio|speech/.test(lower)) return '语音模型';
  return '语言模型';
}

function buildRecommendedHyperparams(
  type: ModelType,
  supportedParams?: string[],
  capabilities?: ModelCapabilities
): ModelHyperparamItem[] {
  const keys: string[] = [];
  if (supportedParams && supportedParams.length > 0) {
    const priorityOrder = [
      'temperature',
      'top_p',
      'max_tokens',
      'max_completion_tokens',
      'top_k',
      'min_p',
      'repetition_penalty',
      'frequency_penalty',
      'presence_penalty',
      'reasoning_effort',
      'enable_thinking',
      'response_format',
      'seed',
    ];
    for (const k of priorityOrder) {
      if (supportedParams.includes(k) && findHyperparamSpec(k)) {
        keys.push(k);
      }
      if (keys.length >= 6) break;
    }
  }
  if (keys.length === 0) {
    if (type === '语言模型') {
      keys.push('temperature', 'top_p', 'max_tokens');
      if (capabilities?.reasoning) keys.push('enable_thinking');
    } else if (type === '生图模型') {
      keys.push('size', 'quality', 'guidance_scale', 'watermark');
    } else if (type === '语音模型') {
      keys.push('voice', 'speed', 'response_audio_format');
    } else if (type === '视频模型') {
      keys.push('duration', 'resolution', 'fps', 'aspect_ratio');
    } else if (type === '向量模型') {
      keys.push(capabilities?.outputModalities.includes('rerank') ? 'top_n' : 'dimensions', 'normalize');
    }
  }
  return keys
    .map((k, idx) => {
      const spec = findHyperparamSpec(k);
      if (!spec) return null;
      return {
        id: `hp_sync_${idx + 1}_${k}`,
        key: spec.key,
        value: spec.defaultValue,
        valueType: spec.valueType,
        isCustom: false,
      } as ModelHyperparamItem;
    })
    .filter((x): x is ModelHyperparamItem => x !== null);
}

/**
 * 归一化各家上游 /v1/models（OpenAI / OpenRouter / Fireworks / 火山方舟 / 百炼 / Ollama）响应
 */
export function normalizeRemoteModelsCatalog(
  rawPayload: unknown,
  provider: string,
  source: 'remote_api' | 'catalog_fallback' = 'remote_api'
): DiscoveredRemoteModelMetadata[] {
  const obj = rawPayload as Record<string, unknown> | null;
  const rawList: Array<Record<string, unknown>> = Array.isArray(obj?.data)
    ? (obj.data as Array<Record<string, unknown>>)
    : Array.isArray(obj?.models)
      ? (obj.models as Array<Record<string, unknown>>)
      : Array.isArray(rawPayload)
        ? (rawPayload as Array<Record<string, unknown>>)
        : [];

  const dedup = new Map<string, DiscoveredRemoteModelMetadata>();

  for (const item of rawList) {
    const id = String(item.id || item.name || item.model || '').trim();
    if (!id) continue;

    const arch = (item.architecture as Record<string, unknown> | undefined) || {};
    const rawInputs = Array.isArray(arch.input_modalities)
      ? (arch.input_modalities as string[])
      : Array.isArray(item.input_modalities)
        ? (item.input_modalities as string[])
        : undefined;
    const rawOutputs = Array.isArray(arch.output_modalities)
      ? (arch.output_modalities as string[])
      : Array.isArray(item.output_modalities)
        ? (item.output_modalities as string[])
        : undefined;
    const supportedParams = Array.isArray(item.supported_parameters)
      ? (item.supported_parameters as string[])
      : undefined;

    const type = inferTypeFromModelId(id, {
      input_modalities: rawInputs,
      output_modalities: rawOutputs,
    });

    const baseCaps = inferDefaultCapabilities({ id, type });
    const mappedInputs: ModelInputModality[] = rawInputs
      ? (rawInputs
          .map((m) => (m === 'pdf' ? 'file' : m))
          .filter((m): m is ModelInputModality =>
            ['text', 'image', 'audio', 'video', 'file'].includes(m)
          ) as ModelInputModality[])
      : baseCaps.inputModalities;

    const mappedOutputs: ModelOutputModality[] = rawOutputs
      ? (rawOutputs
          .map((m) => (m === 'embeddings' ? 'embedding' : m === 'speech' ? 'audio' : m))
          .filter((m): m is ModelOutputModality =>
            ['text', 'image', 'audio', 'video', 'embedding', 'rerank'].includes(m)
          ) as ModelOutputModality[])
      : baseCaps.outputModalities;

    const capabilities: ModelCapabilities = {
      ...baseCaps,
      inputModalities: mappedInputs.length > 0 ? Array.from(new Set(mappedInputs)) : baseCaps.inputModalities,
      outputModalities: mappedOutputs.length > 0 ? Array.from(new Set(mappedOutputs)) : baseCaps.outputModalities,
      functionCalling: supportedParams
        ? supportedParams.includes('tools') || supportedParams.includes('tool_choice')
        : baseCaps.functionCalling,
      structuredOutputs: supportedParams
        ? supportedParams.includes('response_format') || supportedParams.includes('structured_outputs')
        : baseCaps.structuredOutputs,
      reasoning: supportedParams
        ? supportedParams.includes('reasoning') ||
          supportedParams.includes('include_reasoning') ||
          supportedParams.includes('reasoning_effort') ||
          baseCaps.reasoning
        : baseCaps.reasoning,
    };

    const rawCtx =
      Number(item.context_length) ||
      Number(item.max_context_length) ||
      Number(item.context_window) ||
      Number((item.top_provider as Record<string, unknown> | undefined)?.context_length) ||
      0;
    const rawOut =
      Number((item.top_provider as Record<string, unknown> | undefined)?.max_completion_tokens) ||
      Number(item.max_output_tokens) ||
      Number(item.max_tokens) ||
      0;

    const isOpenSource =
      typeof item.is_open_source === 'boolean'
        ? item.is_open_source
        : KNOWN_OPEN_SOURCE_PATTERNS.some((re) => re.test(id));

    const maxContext =
      rawCtx > 0
        ? rawCtx
        : type === '语言模型'
          ? 128000
          : type === '向量模型'
            ? 8192
            : 4096;
    const maxResponseTokens =
      rawOut > 0 ? rawOut : type === '语言模型' ? Math.min(16384, Math.round(maxContext / 4)) : 0;

    dedup.set(id, {
      id,
      alias: String(item.name || '').trim() && String(item.name).trim() !== id ? String(item.name).trim() : id,
      provider,
      type,
      isOpenSource,
      maxContext,
      maxResponseTokens,
      capabilities,
      hyperparameters: buildRecommendedHyperparams(type, supportedParams, capabilities),
      source,
      rawSupportedParameters: supportedParams,
    });
  }

  return Array.from(dedup.values());
}

/**
 * 为本地/离线兜底生成与渠道挂载模型匹配的基础信息（仅在 Demo 模式真实上游探测失败时使用）
 */
export function buildFallbackCatalogForChannel(
  channel: ModelProviderChannel
): DiscoveredRemoteModelMetadata[] {
  const pseudoItems = channel.models.map((id) => ({
    id,
    name: id,
  }));
  return normalizeRemoteModelsCatalog({ data: pseudoItems }, channel.provider, 'catalog_fallback');
}

export interface MetadataSyncConflict {
  hasConflict: boolean;
  modelId: string;
  previousChannelId?: number;
  previousChannelName?: string;
  previousSyncedAt?: string;
  previousSync?: ModelMetadataSyncInfo;
  isSameChannel?: boolean;
}

/**
 * 检查某个模型是否已有既往渠道同步记录（用于触发「已被某某渠道同步过」二次确认提醒）
 */
export function detectMetadataSyncConflict(
  existingModel: ModelConfig | undefined,
  incomingChannel: number | { id: number; name?: string }
): MetadataSyncConflict {
  const incomingChannelId = typeof incomingChannel === 'number' ? incomingChannel : incomingChannel.id;
  if (!existingModel?.metadataSync) {
    return {
      hasConflict: false,
      modelId: existingModel?.id || '',
    };
  }
  return {
    hasConflict: true,
    modelId: existingModel.id,
    previousChannelId: existingModel.metadataSync.channelId,
    previousChannelName: existingModel.metadataSync.channelName,
    previousSyncedAt: existingModel.metadataSync.syncedAt,
    previousSync: existingModel.metadataSync,
    isSameChannel: existingModel.metadataSync.channelId === incomingChannelId,
  };
}

/**
 * 将拉取到的模型基础信息合并/覆盖到 ModelConfig，并写入 metadataSync 来源溯源
 */
export function applySyncedMetadataToModel(
  existingModel: ModelConfig | undefined,
  discovered: DiscoveredRemoteModelMetadata,
  channel: { id: number; name: string; provider: string },
  syncedAt: string
): ModelConfig {
  const tags: string[] = [];
  if (discovered.type === '语言模型') {
    if (discovered.maxContext >= 1000) tags.push(`${Math.round(discovered.maxContext / 1000)}k`);
    if (discovered.capabilities.inputModalities.includes('image')) tags.push('视觉');
    if (discovered.capabilities.functionCalling) tags.push('工具调用');
    if (discovered.capabilities.reasoning) tags.push('深度思考');
  } else if (discovered.type === '生图模型') {
    tags.push('文生图');
    if (discovered.capabilities.inputModalities.includes('image')) tags.push('图生图');
  } else if (discovered.type === '语音模型') {
    if (discovered.capabilities.outputModalities.includes('audio')) tags.push('TTS');
    if (discovered.capabilities.inputModalities.includes('audio')) tags.push('ASR');
  } else if (discovered.type === '视频模型') {
    tags.push('视频生成');
    if (discovered.capabilities.inputModalities.includes('image')) tags.push('图生视频');
  } else {
    tags.push(discovered.capabilities.outputModalities.includes('rerank') ? '重排' : '向量化');
  }

  return normalizeModelConfig({
    ...existingModel,
    id: discovered.id,
    provider: existingModel?.provider || channel.provider,
    alias: existingModel?.alias && existingModel.alias !== discovered.id ? existingModel.alias : discovered.alias,
    type: discovered.type,
    isOpenSource: discovered.isOpenSource,
    maxContext: discovered.maxContext,
    maxResponseTokens: discovered.maxResponseTokens,
    capabilities: discovered.capabilities,
    hyperparameters: discovered.hyperparameters,
    hyperparametersEnabled: existingModel?.hyperparametersEnabled ?? true,
    metadataSync: {
      channelId: channel.id,
      channelName: channel.name,
      provider: channel.provider,
      syncedAt,
      source: discovered.source,
    },
    costRule: existingModel?.costRule || '1.0 积分 / 1K Tokens',
    defaultSystemPrompt: existingModel?.defaultSystemPrompt || '',
    enabled: existingModel?.enabled ?? true,
    tags: tags.length > 0 ? tags : existingModel?.tags || [],
  });
}
