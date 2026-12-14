import { useState } from 'react';
import {
  FileText,
  Terminal,
  Search,
  GitBranch,
  Globe,
  Database,
  Code,
  Folder,
  Settings,
} from 'lucide-react';
import { Checkbox } from '../ui/checkbox.tsx';

interface Tool {
  name: string;
  label: string;
  description: string;
  icon: React.ReactNode;
  category: 'file' | 'git' | 'network' | 'other';
}

interface ToolAuthorizationListProps {
  enabledTools: string[];
  onToggle: (toolName: string) => void;
}

const AVAILABLE_TOOLS: Tool[] = [
  // File Operations
  {
    name: 'file_read',
    label: '读取文件',
    description: '读取项目中的文件内容',
    icon: <FileText className="w-4 h-4" />,
    category: 'file',
  },
  {
    name: 'file_write',
    label: '写入文件',
    description: '创建或修改文件',
    icon: <FileText className="w-4 h-4" />,
    category: 'file',
  },
  {
    name: 'file_list',
    label: '列出文件',
    description: '浏览目录结构',
    icon: <Folder className="w-4 h-4" />,
    category: 'file',
  },
  {
    name: 'file_search',
    label: '搜索文件',
    description: '在文件中搜索内容',
    icon: <Search className="w-4 h-4" />,
    category: 'file',
  },

  // Git Operations
  {
    name: 'git_status',
    label: 'Git 状态',
    description: '查看 Git 仓库状态',
    icon: <GitBranch className="w-4 h-4" />,
    category: 'git',
  },
  {
    name: 'git_diff',
    label: 'Git 差异',
    description: '查看代码变更',
    icon: <GitBranch className="w-4 h-4" />,
    category: 'git',
  },
  {
    name: 'git_commit',
    label: 'Git 提交',
    description: '提交代码变更',
    icon: <GitBranch className="w-4 h-4" />,
    category: 'git',
  },

  // Network Operations
  {
    name: 'web_search',
    label: '网络搜索',
    description: '搜索互联网信息',
    icon: <Globe className="w-4 h-4" />,
    category: 'network',
  },
  {
    name: 'web_fetch',
    label: '获取网页',
    description: '读取网页内容',
    icon: <Globe className="w-4 h-4" />,
    category: 'network',
  },

  // Other Operations
  {
    name: 'shell',
    label: 'Shell 命令',
    description: '执行终端命令',
    icon: <Terminal className="w-4 h-4" />,
    category: 'other',
  },
  {
    name: 'code_execute',
    label: '执行代码',
    description: '运行代码片段',
    icon: <Code className="w-4 h-4" />,
    category: 'other',
  },
  {
    name: 'database_query',
    label: '数据库查询',
    description: '查询数据库',
    icon: <Database className="w-4 h-4" />,
    category: 'other',
  },
];

const CATEGORY_LABELS = {
  file: '文件操作',
  git: 'Git 操作',
  network: '网络操作',
  other: '其他工具',
};

const CATEGORY_COLORS = {
  file: 'text-blue-400',
  git: 'text-purple-400',
  network: 'text-green-400',
  other: 'text-yellow-400',
};

export function ToolAuthorizationList({
  enabledTools,
  onToggle,
}: ToolAuthorizationListProps) {
  const [expandedCategories, setExpandedCategories] = useState<string[]>([
    'file',
    'git',
    'network',
    'other',
  ]);

  const toggleCategory = (category: string) => {
    setExpandedCategories((prev) =>
      prev.includes(category)
        ? prev.filter((c) => c !== category)
        : [...prev, category]
    );
  };

  const handleSelectAll = () => {
    AVAILABLE_TOOLS.forEach((tool) => {
      if (!enabledTools.includes(tool.name)) {
        onToggle(tool.name);
      }
    });
  };

  const handleDeselectAll = () => {
    enabledTools.forEach((toolName) => {
      onToggle(toolName);
    });
  };

  const groupedTools = AVAILABLE_TOOLS.reduce((acc, tool) => {
    if (!acc[tool.category]) {
      acc[tool.category] = [];
    }
    acc[tool.category].push(tool);
    return acc;
  }, {} as Record<string, Tool[]>);

  const allSelected = enabledTools.length === AVAILABLE_TOOLS.length;
  const noneSelected = enabledTools.length === 0;

  return (
    <div className="space-y-3">
      {/* Select All / Deselect All */}
      <div className="flex items-center gap-2">
        <button
          onClick={handleSelectAll}
          disabled={allSelected}
          className="flex-1 px-3 py-1.5 text-xs rounded bg-white/[0.04] hover:bg-white/[0.08] text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          全选
        </button>
        <button
          onClick={handleDeselectAll}
          disabled={noneSelected}
          className="flex-1 px-3 py-1.5 text-xs rounded bg-white/[0.04] hover:bg-white/[0.08] text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          全不选
        </button>
      </div>

      {/* Tool Groups */}
      <div className="space-y-2">
        {Object.entries(groupedTools).map(([category, tools]) => (
          <div key={category} className="border border-white/[0.08] rounded-lg">
            {/* Category Header */}
            <button
              onClick={() => toggleCategory(category)}
              className="w-full px-3 py-2 flex items-center justify-between hover:bg-white/[0.02] transition-colors"
            >
              <div className="flex items-center gap-2">
                <Settings
                  className={`w-4 h-4 ${
                    CATEGORY_COLORS[category as keyof typeof CATEGORY_COLORS]
                  }`}
                />
                <span className="text-xs font-medium text-white">
                  {CATEGORY_LABELS[category as keyof typeof CATEGORY_LABELS]}
                </span>
                <span className="text-xs text-white/40">
                  ({tools.filter((t) => enabledTools.includes(t.name)).length}/
                  {tools.length})
                </span>
              </div>
            </button>

            {/* Tools List */}
            {expandedCategories.includes(category) && (
              <div className="border-t border-white/[0.08] p-2 space-y-1">
                {tools.map((tool) => (
                  <div
                    key={tool.name}
                    className="flex items-start gap-3 p-2 rounded hover:bg-white/[0.02] transition-colors"
                  >
                    <Checkbox
                      checked={enabledTools.includes(tool.name)}
                      onChange={() => onToggle(tool.name)}
                    />
                    <div
                      className={`mt-0.5 ${
                        CATEGORY_COLORS[category as keyof typeof CATEGORY_COLORS]
                      }`}
                    >
                      {tool.icon}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-white">{tool.label}</p>
                      <p className="text-xs text-white/40 mt-0.5">
                        {tool.description}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
