import { useState } from 'react';
import {
  Settings,
  ChevronDown,
  ChevronRight,
  Save,
  RotateCcw,
  Download,
  Trash2,
  MessageSquare,
  Zap,
  TrendingUp,
} from 'lucide-react';
import { SystemPromptEditor } from './SystemPromptEditor';
import { ToolAuthorizationList } from './ToolAuthorizationList';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { GlassSelect } from '../obsidian/GlassSelect';

interface AgentConfigPanelProps {
  agentName: string;
  agentType: 'chat' | 'workflow' | 'canvas';
  createdAt: Date;
  status: 'online' | 'offline';
  systemPrompt: string;
  modelTier: 'auto' | 'high' | 'medium' | 'low';
  tools: string[];
  stats: {
    totalConversations: number;
    totalMessages: number;
    totalTokens: number;
    avgResponseTime?: number;
  };
  onSaveSystemPrompt: (prompt: string) => void;
  onChangeModelTier: (tier: string) => void;
  onToggleTool: (toolName: string) => void;
  onClearAllConversations: () => void;
  onExportConversations: () => void;
}

export function AgentConfigPanel({
  agentName = 'AI Agent',
  agentType = 'chat',
  createdAt,
  status = 'online',
  systemPrompt = '',
  modelTier = 'auto',
  tools = [],
  stats,
  onSaveSystemPrompt,
  onChangeModelTier,
  onToggleTool,
  onClearAllConversations,
  onExportConversations,
}: AgentConfigPanelProps) {
  const [showSystemPrompt, setShowSystemPrompt] = useState(true);
  const [showModelTier, setShowModelTier] = useState(true);
  const [showTools, setShowTools] = useState(true);
  const [showStats, setShowStats] = useState(true);
  const [isClearDialogOpen, setIsClearDialogOpen] = useState(false);

  const formatDate = (date: Date) => {
    return new Date(date).toLocaleDateString('zh-CN', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  };

  const modelTierOptions = [
    { value: 'auto', label: '自动选择', description: '根据任务复杂度自动选择' },
    { value: 'high', label: '高性能', description: '最强大的模型，成本较高' },
    { value: 'medium', label: '中等', description: '平衡性能和成本' },
    { value: 'low', label: '低成本', description: '快速响应，成本低' },
  ];

  return (
    <div className="flex flex-col h-full bg-[#0a0a0a] border-l border-white/[0.08]">
      {/* Header */}
      <div className="p-4 border-b border-white/[0.08]">
        <div className="flex items-center gap-2 mb-1">
          <Settings className="w-4 h-4 text-white/60" />
          <h2 className="text-sm font-medium text-white">Agent 配置</h2>
        </div>
        <p className="text-xs text-white/40">调整参数和工具设置</p>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Agent Info Card */}
        <div className="bg-white/[0.04] border border-white/[0.08] rounded-lg p-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center flex-shrink-0">
              <span className="text-white text-sm font-medium">
                {agentName.charAt(0).toUpperCase()}
              </span>
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="text-sm font-medium text-white mb-1">{agentName}</h3>
              <div className="flex items-center gap-2 text-xs text-white/60">
                <span>对话型 Agent</span>
                <span>·</span>
                <div className="flex items-center gap-1">
                  <div
                    className={`w-1.5 h-1.5 rounded-full ${
                      status === 'online' ? 'bg-green-500' : 'bg-gray-500'
                    }`}
                  />
                  <span>{status === 'online' ? '在线' : '离线'}</span>
                </div>
              </div>
              <p className="text-xs text-white/40 mt-1">
                创建于 {formatDate(createdAt)}
              </p>
            </div>
          </div>
        </div>

        {/* System Prompt Editor */}
        <div className="bg-white/[0.04] border border-white/[0.08] rounded-lg">
          <button
            onClick={() => setShowSystemPrompt(!showSystemPrompt)}
            className="w-full p-3 flex items-center justify-between hover:bg-white/[0.02] transition-colors"
          >
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-white">系统提示词</span>
            </div>
            {showSystemPrompt ? (
              <ChevronDown className="w-4 h-4 text-white/40" />
            ) : (
              <ChevronRight className="w-4 h-4 text-white/40" />
            )}
          </button>
          {showSystemPrompt && (
            <div className="border-t border-white/[0.08] p-3">
              <SystemPromptEditor
                value={systemPrompt}
                onSave={onSaveSystemPrompt}
              />
            </div>
          )}
        </div>

        {/* Model Tier Selector */}
        <div className="bg-white/[0.04] border border-white/[0.08] rounded-lg">
          <button
            onClick={() => setShowModelTier(!showModelTier)}
            className="w-full p-3 flex items-center justify-between hover:bg-white/[0.02] transition-colors"
          >
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-white">模型层级</span>
            </div>
            {showModelTier ? (
              <ChevronDown className="w-4 h-4 text-white/40" />
            ) : (
              <ChevronRight className="w-4 h-4 text-white/40" />
            )}
          </button>
          {showModelTier && (
            <div className="border-t border-white/[0.08] p-3 space-y-2">
              <GlassSelect
                value={modelTier}
                onChange={(e) => onChangeModelTier(e.target.value)}
                className="w-full px-3 py-2 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {modelTierOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </GlassSelect>
              <p className="text-xs text-white/40">
                {modelTierOptions.find((o) => o.value === modelTier)?.description}
              </p>
              {modelTier !== 'auto' && (
                <p className="text-xs text-yellow-400/80">
                  ⚠️ 更改模型层级后需要开始新对话才能生效
                </p>
              )}
            </div>
          )}
        </div>

        {/* Tool Authorization */}
        <div className="bg-white/[0.04] border border-white/[0.08] rounded-lg">
          <button
            onClick={() => setShowTools(!showTools)}
            className="w-full p-3 flex items-center justify-between hover:bg-white/[0.02] transition-colors"
          >
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-white">工具授权</span>
              <span className="text-xs text-white/40">
                ({tools.length} 个已启用)
              </span>
            </div>
            {showTools ? (
              <ChevronDown className="w-4 h-4 text-white/40" />
            ) : (
              <ChevronRight className="w-4 h-4 text-white/40" />
            )}
          </button>
          {showTools && (
            <div className="border-t border-white/[0.08] p-3">
              <ToolAuthorizationList
                enabledTools={tools}
                onToggle={onToggleTool}
              />
            </div>
          )}
        </div>

        {/* Statistics */}
        <div className="bg-white/[0.04] border border-white/[0.08] rounded-lg">
          <button
            onClick={() => setShowStats(!showStats)}
            className="w-full p-3 flex items-center justify-between hover:bg-white/[0.02] transition-colors"
          >
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-white">使用统计</span>
            </div>
            {showStats ? (
              <ChevronDown className="w-4 h-4 text-white/40" />
            ) : (
              <ChevronRight className="w-4 h-4 text-white/40" />
            )}
          </button>
          {showStats && (
            <div className="border-t border-white/[0.08] p-3 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-blue-400" />
                  <span className="text-sm text-white/60">总对话数</span>
                </div>
                <span className="text-sm font-medium text-white">
                  {stats.totalConversations}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-green-400" />
                  <span className="text-sm text-white/60">总消息数</span>
                </div>
                <span className="text-sm font-medium text-white">
                  {stats.totalMessages}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Zap className="w-4 h-4 text-yellow-400" />
                  <span className="text-sm text-white/60">Token 消耗</span>
                </div>
                <div className="flex items-center gap-1">
                  <span className="text-sm font-medium text-white">
                    {stats.totalTokens.toLocaleString()}
                  </span>
                  <TrendingUp className="w-3 h-3 text-green-400" />
                </div>
              </div>
              {stats.avgResponseTime && (
                <div className="flex items-center justify-between">
                  <span className="text-sm text-white/60">平均响应时间</span>
                  <span className="text-sm font-medium text-white">
                    {stats.avgResponseTime}ms
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Quick Actions */}
        <div className="space-y-2">
          <h3 className="text-xs font-medium text-white/60 px-1">快捷操作</h3>
          <Button
            variant="secondary"
            onClick={onExportConversations}
            className="w-full flex items-center justify-center gap-2"
          >
            <Download className="w-4 h-4" />
            导出对话记录
          </Button>
          <Button
            variant="danger"
            onClick={() => setIsClearDialogOpen(true)}
            className="w-full flex items-center justify-center gap-2"
          >
            <Trash2 className="w-4 h-4" />
            清空所有对话
          </Button>
        </div>
      </div>

      {/* Clear Confirmation Dialog */}
      <ConfirmDialog
        isOpen={isClearDialogOpen}
        onClose={() => setIsClearDialogOpen(false)}
        onConfirm={() => {
          onClearAllConversations();
          setIsClearDialogOpen(false);
        }}
        title="清空所有对话"
        message="确定要删除所有对话记录吗？此操作不可恢复。"
        confirmText="清空"
        cancelText="取消"
        isDangerous={true}
      />
    </div>
  );
}
