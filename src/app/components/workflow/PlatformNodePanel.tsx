import { useState } from 'react';
import {
  Search,
  Zap,
  Brain,
  Terminal,
  GitBranch,
  RotateCw,
  Database,
  ChevronDown,
  ChevronRight,
  AppWindow,
  Sparkles,
  Type,
  Image as ImageIcon,
  Mic,
  Film,
} from 'lucide-react';
import {
  PLATFORM_AI_CAPABILITIES,
  PLATFORM_APPS,
  PlatformAICapability,
  PlatformApp,
} from '../../data/platform';

// 节点类型：通用节点 + 平台 AI 能力节点 + 平台应用节点
export interface PlatformNodeType {
  id: string;
  label: string;
  description: string;
  category: 'trigger' | 'ai' | 'tool' | 'logic' | 'data' | 'platform-ai' | 'platform-app';
  color: string;
  // 平台节点额外字段
  capabilityId?: string; // platform-ai 关联的能力 id
  appId?: string;        // platform-app 关联的应用 id
  appType?: PlatformApp['type'];
}

const GENERIC_NODES: PlatformNodeType[] = [
  // 触发器
  { id: 'manual-trigger', label: '手动触发', description: '手动启动工作流', category: 'trigger', color: 'green' },
  { id: 'schedule-trigger', label: '定时触发', description: '按 cron 表达式自动执行', category: 'trigger', color: 'green' },
  { id: 'webhook-trigger', label: 'Webhook 触发', description: '由外部 HTTP 调用启动', category: 'trigger', color: 'green' },

  // 工具调用
  { id: 'tool-file-read', label: '读取文件', description: '读取项目文件内容', category: 'tool', color: 'purple' },
  { id: 'tool-file-write', label: '写入文件', description: '创建或修改文件', category: 'tool', color: 'purple' },
  { id: 'tool-shell', label: 'Shell 命令', description: '执行终端命令（需授权）', category: 'tool', color: 'purple' },
  { id: 'tool-http', label: 'HTTP 请求', description: '调用外部 REST API', category: 'tool', color: 'purple' },

  // 逻辑
  { id: 'logic-condition', label: '条件分支', description: '根据条件选择下游路径', category: 'logic', color: 'yellow' },
  { id: 'logic-loop', label: '循环', description: '对列表数据遍历执行', category: 'logic', color: 'orange' },
  { id: 'logic-join', label: '等待聚合', description: '等待多个上游全部完成', category: 'logic', color: 'orange' },

  // 数据处理
  { id: 'data-transform', label: '数据转换', description: 'JSON 映射 / 格式转换', category: 'data', color: 'cyan' },
  { id: 'data-code', label: '代码执行', description: '执行自定义 JS 转换数据', category: 'data', color: 'cyan' },
];

const CATEGORY_LABELS: Record<string, string> = {
  trigger: '触发器',
  ai: 'AI 推理',
  tool: '工具调用',
  logic: '逻辑控制',
  data: '数据处理',
  'platform-ai': '平台 AI 能力',
  'platform-app': '平台应用',
};

const CATEGORY_COLORS: Record<string, string> = {
  green: 'text-green-400',
  blue: 'text-blue-400',
  purple: 'text-purple-400',
  yellow: 'text-yellow-400',
  orange: 'text-orange-400',
  cyan: 'text-cyan-400',
  pink: 'text-pink-400',
  indigo: 'text-indigo-400',
};

const CAPABILITY_ICON: Record<PlatformAICapability['type'], React.ReactNode> = {
  text: <Type className="w-4 h-4" />,
  img: <ImageIcon className="w-4 h-4" />,
  audio: <Mic className="w-4 h-4" />,
  video: <Film className="w-4 h-4" />,
};

const CATEGORY_ICON: Record<string, React.ReactNode> = {
  trigger: <Zap className="w-4 h-4" />,
  ai: <Brain className="w-4 h-4" />,
  tool: <Terminal className="w-4 h-4" />,
  logic: <GitBranch className="w-4 h-4" />,
  data: <Database className="w-4 h-4" />,
  'platform-ai': <Sparkles className="w-4 h-4" />,
  'platform-app': <AppWindow className="w-4 h-4" />,
};

interface PlatformNodePanelProps {
  onNodeDragStart?: (nodeType: PlatformNodeType) => void;
}

export function PlatformNodePanel({ onNodeDragStart }: PlatformNodePanelProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedCategories, setExpandedCategories] = useState<string[]>([
    'trigger',
    'platform-ai',
    'platform-app',
    'tool',
    'logic',
    'data',
  ]);

  const toggleCategory = (category: string) => {
    setExpandedCategories((prev) =>
      prev.includes(category) ? prev.filter((c) => c !== category) : [...prev, category]
    );
  };

  // 平台 AI 能力 → AI 节点
  const platformAINodes: PlatformNodeType[] = PLATFORM_AI_CAPABILITIES.map((cap) => ({
    id: `platform-ai-${cap.id}`,
    label: cap.name,
    description: `${cap.provider} · ${cap.id}`,
    category: 'platform-ai',
    color: cap.type === 'text' ? 'blue' : cap.type === 'img' ? 'pink' : cap.type === 'audio' ? 'cyan' : 'indigo',
    capabilityId: cap.id,
  }));

  // 平台应用 → 应用调用节点
  const platformAppNodes: PlatformNodeType[] = PLATFORM_APPS.map((app) => ({
    id: `platform-app-${app.id}`,
    label: app.name,
    description: `${app.id} · ${app.capability}`,
    category: 'platform-app',
    color: 'indigo',
    appId: app.id,
    appType: app.type,
  }));

  const allNodes = [...GENERIC_NODES, ...platformAINodes, ...platformAppNodes];

  const filtered = allNodes.filter(
    (n) =>
      n.label.toLowerCase().includes(searchQuery.toLowerCase()) ||
      n.description.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const grouped = filtered.reduce((acc, n) => {
    if (!acc[n.category]) acc[n.category] = [];
    acc[n.category].push(n);
    return acc;
  }, {} as Record<string, PlatformNodeType[]>);

  const handleDragStart = (event: React.DragEvent, nodeType: PlatformNodeType) => {
    event.dataTransfer.setData('application/reactflow', JSON.stringify(nodeType));
    event.dataTransfer.effectAllowed = 'move';
    onNodeDragStart?.(nodeType);
  };

  // 显示顺序：触发器 → 平台 AI 能力 → 平台应用 → 工具 → 逻辑 → 数据
  const categoryOrder = ['trigger', 'platform-ai', 'platform-app', 'tool', 'logic', 'data'];

  return (
    <div className="flex flex-col h-full bg-[#0a0a0a]">
      <div className="p-4 border-b border-white/[0.08]">
        <h2 className="text-sm font-medium text-white mb-3">节点面板</h2>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/40" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜索节点..."
            className="w-full pl-9 pr-3 py-2 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white placeholder:text-white/40 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2">
        {categoryOrder.map((category) => {
          const nodes = grouped[category];
          if (!nodes || nodes.length === 0) return null;
          const isExpanded = expandedCategories.includes(category);
          const isPlatform = category === 'platform-ai' || category === 'platform-app';

          return (
            <div key={category} className="mb-2">
              <button
                onClick={() => toggleCategory(category)}
                className={`w-full px-3 py-2 flex items-center justify-between rounded-lg transition-colors ${
                  isPlatform ? 'hover:bg-blue-500/10' : 'hover:bg-white/[0.04]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className={isPlatform ? 'text-blue-400' : 'text-white/60'}>
                    {CATEGORY_ICON[category]}
                  </span>
                  <span className={`text-sm font-medium ${isPlatform ? 'text-blue-300' : 'text-white'}`}>
                    {CATEGORY_LABELS[category]}
                  </span>
                  {isPlatform && (
                    <span className="text-[10px] bg-blue-500/20 text-blue-300 border border-blue-500/30 rounded px-1.5 py-0.5 font-medium">
                      平台
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-white/40">{nodes.length}</span>
                  {isExpanded ? (
                    <ChevronDown className="w-4 h-4 text-white/40" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-white/40" />
                  )}
                </div>
              </button>

              {isExpanded && (
                <div className="mt-1 space-y-1">
                  {nodes.map((node) => {
                    const icon =
                      node.category === 'platform-ai' && node.capabilityId
                        ? CAPABILITY_ICON[
                            PLATFORM_AI_CAPABILITIES.find((c) => c.id === node.capabilityId)!.type
                          ]
                        : CATEGORY_ICON[node.category];
                    return (
                      <div
                        key={node.id}
                        draggable
                        onDragStart={(e) => handleDragStart(e, node)}
                        className={`p-3 border rounded-lg cursor-move transition-colors group ${
                          isPlatform
                            ? 'bg-blue-500/5 border-blue-500/20 hover:bg-blue-500/10 hover:border-blue-500/40'
                            : 'bg-white/[0.04] border-white/[0.08] hover:bg-white/[0.06] hover:border-white/[0.12]'
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          <div className={`mt-0.5 ${CATEGORY_COLORS[node.color] || 'text-white/60'}`}>{icon}</div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-white mb-0.5">{node.label}</p>
                            <p className="text-xs text-white/40 line-clamp-2">{node.description}</p>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 px-4">
            <Search className="w-12 h-12 text-white/20 mb-3" />
            <p className="text-sm text-white/60 text-center">没有找到匹配的节点</p>
          </div>
        )}
      </div>
    </div>
  );
}
