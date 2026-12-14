// 平台资产 mock 数据：在真实项目里这些会来自后端 / 全局 store
// 这里集中导出，方便工作流编辑器和对话 Agent 编辑器复用

export interface PlatformAICapability {
  id: string;
  name: string;
  type: 'text' | 'img' | 'audio' | 'video';
  provider: string;
}

export interface PlatformApp {
  id: string;
  name: string;
  capability: string; // 关联的 AI 能力 id
  type: 'simple' | 'workflow' | 'chat';
}

export interface PlatformPreset {
  id: string;
  name: string;
  content: string;
}

export interface PlatformTool {
  id: string;
  name: string;
  description: string;
  category: 'file' | 'shell' | 'git' | 'web' | 'http' | 'code';
  risky?: boolean;
}

export interface PlatformBusinessLine {
  id: string;
  name: string;
  manager: string;
}

export interface PlatformMCPServer {
  id: string;
  name: string;
  description: string;
  endpoint: string;
}

export const PLATFORM_AI_CAPABILITIES: PlatformAICapability[] = [
  { id: 'text/gpt-4o', name: 'GPT-4 Omni (基础版)', type: 'text', provider: 'OpenAI' },
  { id: 'text/claude-3', name: 'Claude 3 Opus (长文版)', type: 'text', provider: 'Anthropic' },
  { id: 'img/midjourney-v6', name: '高级商品图生成', type: 'img', provider: 'Midjourney' },
  { id: 'img/dalle-3', name: '基础插画绘制', type: 'img', provider: 'OpenAI' },
  { id: 'audio/tts-1', name: '标准语音播报', type: 'audio', provider: 'OpenAI' },
  { id: 'video/sora', name: 'Sora 视频生成', type: 'video', provider: 'OpenAI' },
];

export const PLATFORM_APPS: PlatformApp[] = [
  { id: 'app_1001', name: '短视频脚本助手', capability: 'text/gpt-4o', type: 'simple' },
  { id: 'app_1002', name: '电商商品图生成', capability: 'img/midjourney-v6', type: 'simple' },
  { id: 'app_1003', name: '内部HR答疑', capability: 'text/claude-3', type: 'simple' },
  { id: 'app_1004', name: '游戏NPC语音', capability: 'audio/tts-1', type: 'simple' },
  { id: 'app_1005', name: '海外社媒文案排版', capability: 'text/gpt-4o', type: 'simple' },
];

export const PLATFORM_PRESETS: PlatformPreset[] = [
  { id: 'p1', name: '专业资深文案专家', content: '你是一位拥有10年经验的资深营销文案专家，擅长撰写具有极强转化率和传播性的爆款文案。' },
  { id: 'p2', name: '二次元风格画师', content: '你是一个精通日系二次元动漫风格的插画师，画风色彩鲜艳、光影通透、人物具有极强的表现力。' },
  { id: 'p3', name: '影视级镜头语言指导', content: '你是一位好莱坞级别的摄影指导，精通各类镜头推拉摇移、灯光布置，请输出专业的画面描述。' },
];

export const PLATFORM_TOOLS: PlatformTool[] = [
  { id: 'file_read', name: '文件读取', description: '读取项目内任意文件内容', category: 'file' },
  { id: 'file_write', name: '文件写入', description: '创建或修改文件', category: 'file', risky: true },
  { id: 'file_search', name: '文件搜索', description: '按关键字/语义搜索文件', category: 'file' },
  { id: 'shell_exec', name: 'Shell 执行', description: '执行 Shell 命令（高风险）', category: 'shell', risky: true },
  { id: 'git_status', name: 'Git 状态', description: '查看 Git 仓库状态', category: 'git' },
  { id: 'git_diff', name: 'Git Diff', description: '查看变更差异', category: 'git' },
  { id: 'git_commit', name: 'Git 提交', description: '提交变更', category: 'git', risky: true },
  { id: 'web_search', name: '联网搜索', description: '通过搜索引擎获取实时信息', category: 'web' },
  { id: 'http_request', name: 'HTTP 请求', description: '发起 HTTP 请求（受沙箱限制）', category: 'http', risky: true },
  { id: 'code_run', name: '代码执行', description: '在隔离环境执行代码片段', category: 'code', risky: true },
];

export const PLATFORM_BUSINESS_LINES: PlatformBusinessLine[] = [
  { id: 'b_001', name: '海外运营_A组', manager: '张三' },
  { id: 'b_002', name: '国内研发_架构组', manager: '李四' },
  { id: 'b_003', name: '美术外包_C组', manager: '王五' },
  { id: 'b_004', name: '视频编导_D组', manager: '赵六' },
];

export const PLATFORM_MCP_SERVERS: PlatformMCPServer[] = [
  { id: 'mcp_lark', name: 'Lark / 飞书', description: '飞书消息、文档、日历接入', endpoint: 'lark://' },
  { id: 'mcp_db', name: '数据库连接', description: '只读 SQL 查询', endpoint: 'mcp://db' },
  { id: 'mcp_grafana', name: 'Grafana 面板', description: '指标看板访问', endpoint: 'mcp://grafana' },
];
