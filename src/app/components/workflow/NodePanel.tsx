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
} from 'lucide-react';

export interface NodeType {
  id: string;
  label: string;
  description: string;
  icon: React.ReactNode;
  category: 'trigger' | 'ai' | 'tool' | 'logic' | 'data';
  color: string;
}

const NODE_TYPES: NodeType[] = [
  // Triggers
  {
    id: 'manual-trigger',
    label: '手动触发',
    description: '手动启动工作流',
    icon: <Zap className="w-4 h-4" />,
    category: 'trigger',
    color: 'green',
  },
  {
    id: 'schedule-trigger',
    label: '定时触发',
    description: '按计划自动执行',
    icon: <RotateCw className="w-4 h-4" />,
    category: 'trigger',
    color: 'green',
  },

  // AI Nodes
  {
    id: 'ai-chat',
    label: 'AI 对话',
    description: '调用大语言模型',
    icon: <Brain className="w-4 h-4" />,
    category: 'ai',
    color: 'blue',
  },
  {
    id: 'ai-prompt',
    label: 'AI 推理',
    description: '执行 Prompt 模板',
    icon: <Brain className="w-4 h-4" />,
    category: 'ai',
    color: 'blue',
  },

  // Tool Nodes
  {
    id: 'tool-file-read',
    label: '读取文件',
    description: '读取项目文件内容',
    icon: <Terminal className="w-4 h-4" />,
    category: 'tool',
    color: 'purple',
  },
  {
    id: 'tool-file-write',
    label: '写入文件',
    description: '创建或修改文件',
    icon: <Terminal className="w-4 h-4" />,
    category: 'tool',
    color: 'purple',
  },
  {
    id: 'tool-shell',
    label: 'Shell 命令',
    description: '执行终端命令',
    icon: <Terminal className="w-4 h-4" />,
    category: 'tool',
    color: 'purple',
  },

  // Logic Nodes
  {
    id: 'logic-condition',
    label: '条件分支',
    description: '根据条件选择路径',
    icon: <GitBranch className="w-4 h-4" />,
    category: 'logic',
    color: 'yellow',
  },
  {
    id: 'logic-loop',
    label: '循环',
    description: '重复执行节点',
    icon: <RotateCw className="w-4 h-4" />,
    category: 'logic',
    color: 'orange',
  },

  // Data Nodes
  {
    id: 'data-transform',
    label: '数据转换',
    description: '处理和转换数据',
    icon: <Database className="w-4 h-4" />,
    category: 'data',
    color: 'cyan',
  },
];

const CATEGORY_LABELS = {
  trigger: '触发器',
  ai: 'AI 推理',
  tool: '工具调用',
  logic: '逻辑控制',
  data: '数据处理',
};

const CATEGORY_COLORS = {
  green: 'text-green-400',
  blue: 'text-blue-400',
  purple: 'text-purple-400',
  yellow: 'text-yellow-400',
  orange: 'text-orange-400',
  cyan: 'text-cyan-400',
};

interface NodePanelProps {
  onNodeDragStart?: (nodeType: NodeType) => void;
}

export function NodePanel({ onNodeDragStart }: NodePanelProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedCategories, setExpandedCategories] = useState<string[]>([
    'trigger',
    'ai',
    'tool',
    'logic',
    'data',
  ]);

  const toggleCategory = (category: string) => {
    setExpandedCategories((prev) =>
      prev.includes(category)
        ? prev.filter((c) => c !== category)
        : [...prev, category]
    );
  };

  // Filter nodes by search query
  const filteredNodes = NODE_TYPES.filter(
    (node) =>
      node.label.toLowerCase().includes(searchQuery.toLowerCase()) ||
      node.description.toLowerCase().includes(searchQuery.toLowerCase())
  );

  // Group nodes by category
  const groupedNodes = filteredNodes.reduce((acc, node) => {
    if (!acc[node.category]) {
      acc[node.category] = [];
    }
    acc[node.category].push(node);
    return acc;
  }, {} as Record<string, NodeType[]>);

  const handleDragStart = (event: React.DragEvent, nodeType: NodeType) => {
    event.dataTransfer.setData('application/reactflow', JSON.stringify(nodeType));
    event.dataTransfer.effectAllowed = 'move';
    onNodeDragStart?.(nodeType);
  };

  return (
    <div className="flex flex-col h-full bg-[#0a0a0a]">
      {/* Header */}
      <div className="p-4 border-b border-white/[0.08]">
        <h2 className="text-sm font-medium text-white mb-3">节点面板</h2>

        {/* Search */}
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

      {/* Node Categories */}
      <div className="flex-1 overflow-y-auto p-2">
        {Object.entries(groupedNodes).map(([category, nodes]) => (
          <div key={category} className="mb-2">
            {/* Category Header */}
            <button
              onClick={() => toggleCategory(category)}
              className="w-full px-3 py-2 flex items-center justify-between hover:bg-white/[0.04] rounded-lg transition-colors"
            >
              <span className="text-sm font-medium text-white">
                {CATEGORY_LABELS[category as keyof typeof CATEGORY_LABELS]}
              </span>
              <div className="flex items-center gap-2">
                <span className="text-xs text-white/40">{nodes.length}</span>
                {expandedCategories.includes(category) ? (
                  <ChevronDown className="w-4 h-4 text-white/40" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-white/40" />
                )}
              </div>
            </button>

            {/* Node Cards */}
            {expandedCategories.includes(category) && (
              <div className="mt-1 space-y-1">
                {nodes.map((node) => (
                  <div
                    key={node.id}
                    draggable
                    onDragStart={(e) => handleDragStart(e, node)}
                    className="p-3 bg-white/[0.04] border border-white/[0.08] rounded-lg cursor-move hover:bg-white/[0.06] hover:border-white/[0.12] transition-colors group"
                  >
                    <div className="flex items-start gap-2">
                      <div
                        className={`mt-0.5 ${
                          CATEGORY_COLORS[node.color as keyof typeof CATEGORY_COLORS]
                        }`}
                      >
                        {node.icon}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-white mb-0.5">
                          {node.label}
                        </p>
                        <p className="text-xs text-white/40 line-clamp-2">
                          {node.description}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}

        {/* Empty State */}
        {filteredNodes.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 px-4">
            <Search className="w-12 h-12 text-white/20 mb-3" />
            <p className="text-sm text-white/60 text-center">
              没有找到匹配的节点
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
