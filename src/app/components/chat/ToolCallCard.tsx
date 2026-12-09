import { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FileText,
  Terminal,
  Search,
  Code,
  Zap,
  Copy,
  Check,
  Loader2,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { ToolCall } from './MessageStream';
import { copyToClipboard } from '../../utils/clipboard';

interface ToolCallCardProps {
  toolCall: ToolCall;
}

const toolIcons: Record<string, React.ReactNode> = {
  file_read: <FileText className="w-4 h-4" />,
  file_write: <FileText className="w-4 h-4" />,
  shell: <Terminal className="w-4 h-4" />,
  web_search: <Search className="w-4 h-4" />,
  code_execute: <Code className="w-4 h-4" />,
  default: <Zap className="w-4 h-4" />,
};

const statusConfig = {
  pending: {
    label: '待执行',
    borderColor: 'border-white/[0.08]',
    bgColor: 'bg-white/[0.02]',
    icon: null,
  },
  running: {
    label: '执行中',
    borderColor: 'border-blue-500/50',
    bgColor: 'bg-blue-500/5',
    icon: <Loader2 className="w-4 h-4 text-blue-400 animate-spin" />,
  },
  success: {
    label: '成功',
    borderColor: 'border-green-500/50',
    bgColor: 'bg-green-500/5',
    icon: <CheckCircle2 className="w-4 h-4 text-green-400" />,
  },
  failed: {
    label: '失败',
    borderColor: 'border-red-500/50',
    bgColor: 'bg-red-500/5',
    icon: <XCircle className="w-4 h-4 text-red-400" />,
  },
};

export function ToolCallCard({ toolCall }: ToolCallCardProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [copiedInput, setCopiedInput] = useState(false);
  const [copiedOutput, setCopiedOutput] = useState(false);

  const config = statusConfig[toolCall.status];
  const icon = toolIcons[toolCall.name] || toolIcons.default;

  const handleCopyInput = async () => {
    const success = await copyToClipboard(JSON.stringify(toolCall.input, null, 2));
    if (success) {
      setCopiedInput(true);
      setTimeout(() => setCopiedInput(false), 2000);
    }
  };

  const handleCopyOutput = async () => {
    if (toolCall.output) {
      const outputStr =
        typeof toolCall.output === 'string'
          ? toolCall.output
          : JSON.stringify(toolCall.output, null, 2);
      const success = await copyToClipboard(outputStr);
      if (success) {
        setCopiedOutput(true);
        setTimeout(() => setCopiedOutput(false), 2000);
      }
    }
  };

  return (
    <div
      className={`border rounded-lg transition-all ${config.borderColor} ${config.bgColor}`}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between p-3 cursor-pointer hover:bg-white/[0.02] transition-colors"
        onClick={() => setIsExpanded(!isExpanded)}
      >
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <div className="text-blue-400 flex-shrink-0">{icon}</div>
          <span className="text-sm font-medium text-white truncate">
            {toolCall.name}
          </span>
          <div className="flex items-center gap-1.5 flex-shrink-0">
            {config.icon}
            <span className="text-xs text-white/40">{config.label}</span>
          </div>
          {toolCall.duration !== undefined && (
            <span className="text-xs text-white/40">{toolCall.duration}ms</span>
          )}
        </div>

        <button className="p-1 text-white/40 hover:text-white transition-colors">
          {isExpanded ? (
            <ChevronDown className="w-4 h-4" />
          ) : (
            <ChevronRight className="w-4 h-4" />
          )}
        </button>
      </div>

      {/* Expanded Details */}
      {isExpanded && (
        <div className="border-t border-white/[0.08] p-3 space-y-3">
          {/* Input Parameters */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-white/60">输入参数</span>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  handleCopyInput();
                }}
                className="p-1 rounded hover:bg-white/[0.08] text-white/40 hover:text-white transition-colors"
                aria-label="复制输入"
              >
                {copiedInput ? (
                  <Check className="w-3.5 h-3.5 text-green-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
            <pre className="text-xs bg-black/20 border border-white/[0.08] rounded p-2 overflow-x-auto">
              <code className="text-white/80">
                {JSON.stringify(toolCall.input, null, 2)}
              </code>
            </pre>
          </div>

          {/* Output Result */}
          {(toolCall.output || toolCall.error) && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-white/60">
                  {toolCall.error ? '错误信息' : '输出结果'}
                </span>
                {toolCall.output && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCopyOutput();
                    }}
                    className="p-1 rounded hover:bg-white/[0.08] text-white/40 hover:text-white transition-colors"
                    aria-label="复制输出"
                  >
                    {copiedOutput ? (
                      <Check className="w-3.5 h-3.5 text-green-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
              </div>
              <pre
                className={`text-xs bg-black/20 border rounded p-2 overflow-x-auto max-h-60 ${
                  toolCall.error
                    ? 'border-red-500/30 text-red-400'
                    : 'border-white/[0.08] text-white/80'
                }`}
              >
                <code>
                  {toolCall.error
                    ? toolCall.error
                    : typeof toolCall.output === 'string'
                    ? toolCall.output
                    : JSON.stringify(toolCall.output, null, 2)}
                </code>
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
