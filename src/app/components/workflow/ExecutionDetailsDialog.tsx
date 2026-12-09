import { useState } from 'react';
import {
  Clock,
  CheckCircle2,
  XCircle,
  Loader2,
  ChevronDown,
  ChevronRight,
  Copy,
  Check,
} from 'lucide-react';
import { Modal } from '../ui/Modal';
import { copyToClipboard } from '../../utils/clipboard';

interface NodeExecution {
  nodeId: string;
  nodeName: string;
  nodeType: string;
  status: 'pending' | 'running' | 'success' | 'failed';
  startTime?: Date;
  endTime?: Date;
  duration?: number;
  input?: any;
  output?: any;
  error?: string;
}

interface ExecutionDetails {
  id: string;
  status: 'running' | 'success' | 'failed' | 'cancelled';
  startTime: Date;
  endTime?: Date;
  duration?: number;
  triggerType: string;
  nodes: NodeExecution[];
}

interface ExecutionDetailsDialogProps {
  isOpen: boolean;
  onClose: () => void;
  execution: ExecutionDetails | null;
}

const statusConfig = {
  pending: {
    label: '待执行',
    icon: <Clock className="w-4 h-4" />,
    color: 'text-gray-400',
  },
  running: {
    label: '执行中',
    icon: <Loader2 className="w-4 h-4 animate-spin" />,
    color: 'text-blue-400',
  },
  success: {
    label: '成功',
    icon: <CheckCircle2 className="w-4 h-4" />,
    color: 'text-green-400',
  },
  failed: {
    label: '失败',
    icon: <XCircle className="w-4 h-4" />,
    color: 'text-red-400',
  },
};

export function ExecutionDetailsDialog({
  isOpen,
  onClose,
  execution,
}: ExecutionDetailsDialogProps) {
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());
  const [copiedData, setCopiedData] = useState<string | null>(null);

  if (!execution) return null;

  const toggleNodeExpand = (nodeId: string) => {
    setExpandedNodes((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) {
        next.delete(nodeId);
      } else {
        next.add(nodeId);
      }
      return next;
    });
  };

  const handleCopy = async (data: any, label: string) => {
    const success = await copyToClipboard(JSON.stringify(data, null, 2));
    if (success) {
      setCopiedData(label);
      setTimeout(() => setCopiedData(null), 2000);
    }
  };

  const formatTime = (date: Date) => {
    return new Date(date).toLocaleString('zh-CN');
  };

  const formatDuration = (ms?: number) => {
    if (!ms) return '-';
    if (ms < 1000) return `${ms}ms`;
    return `${(ms / 1000).toFixed(2)}s`;
  };

  const overallStatus = statusConfig[execution.status as keyof typeof statusConfig] || statusConfig.pending;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="执行详情" size="lg">
      <div className="space-y-4">
        {/* Overview Card */}
        <div className="p-4 bg-white/[0.04] border border-white/[0.08] rounded-lg">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-xs text-white/40 mb-1">执行状态</p>
              <div className="flex items-center gap-2">
                <span className={overallStatus.color}>{overallStatus.icon}</span>
                <span className={`text-sm font-medium ${overallStatus.color}`}>
                  {overallStatus.label}
                </span>
              </div>
            </div>
            <div>
              <p className="text-xs text-white/40 mb-1">总执行时长</p>
              <p className="text-sm text-white">
                {formatDuration(execution.duration)}
              </p>
            </div>
            <div>
              <p className="text-xs text-white/40 mb-1">开始时间</p>
              <p className="text-sm text-white">
                {formatTime(execution.startTime)}
              </p>
            </div>
            <div>
              <p className="text-xs text-white/40 mb-1">触发方式</p>
              <p className="text-sm text-white">{execution.triggerType}</p>
            </div>
          </div>
        </div>

        {/* Node Executions Timeline */}
        <div>
          <h3 className="text-sm font-medium text-white mb-3">执行步骤</h3>
          <div className="space-y-2 max-h-96 overflow-y-auto">
            {execution.nodes.map((node, index) => {
              const nodeStatus = statusConfig[node.status];
              const isExpanded = expandedNodes.has(node.nodeId);

              return (
                <div
                  key={node.nodeId}
                  className="border border-white/[0.08] rounded-lg overflow-hidden"
                >
                  {/* Node Header */}
                  <button
                    onClick={() => toggleNodeExpand(node.nodeId)}
                    className="w-full p-3 flex items-center justify-between hover:bg-white/[0.02] transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex items-center justify-center w-6 h-6 rounded-full bg-white/[0.08] text-xs text-white/60">
                        {index + 1}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={nodeStatus.color}>
                          {nodeStatus.icon}
                        </span>
                        <span className="text-sm text-white">
                          {node.nodeName}
                        </span>
                        <span className="text-xs text-white/40">
                          ({node.nodeType})
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      {node.duration !== undefined && (
                        <span className="text-xs text-white/40">
                          {formatDuration(node.duration)}
                        </span>
                      )}
                      {isExpanded ? (
                        <ChevronDown className="w-4 h-4 text-white/40" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-white/40" />
                      )}
                    </div>
                  </button>

                  {/* Node Details */}
                  {isExpanded && (
                    <div className="border-t border-white/[0.08] p-3 space-y-3 bg-black/20">
                      {/* Input Data */}
                      {node.input && (
                        <div>
                          <div className="flex items-center justify-between mb-2">
                            <span className="text-xs font-medium text-white/60">
                              输入数据
                            </span>
                            <button
                              onClick={() =>
                                handleCopy(node.input, `input-${node.nodeId}`)
                              }
                              className="p-1 rounded hover:bg-white/[0.08] text-white/40 hover:text-white transition-colors"
                            >
                              {copiedData === `input-${node.nodeId}` ? (
                                <Check className="w-3 h-3 text-green-400" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                          <pre className="text-xs bg-black/30 border border-white/[0.08] rounded p-2 overflow-x-auto max-h-32">
                            <code className="text-white/80">
                              {JSON.stringify(node.input, null, 2)}
                            </code>
                          </pre>
                        </div>
                      )}

                      {/* Output Data */}
                      {node.output && (
                        <div>
                          <div className="flex items-center justify-between mb-2">
                            <span className="text-xs font-medium text-white/60">
                              输出数据
                            </span>
                            <button
                              onClick={() =>
                                handleCopy(node.output, `output-${node.nodeId}`)
                              }
                              className="p-1 rounded hover:bg-white/[0.08] text-white/40 hover:text-white transition-colors"
                            >
                              {copiedData === `output-${node.nodeId}` ? (
                                <Check className="w-3 h-3 text-green-400" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                          <pre className="text-xs bg-black/30 border border-white/[0.08] rounded p-2 overflow-x-auto max-h-32">
                            <code className="text-white/80">
                              {JSON.stringify(node.output, null, 2)}
                            </code>
                          </pre>
                        </div>
                      )}

                      {/* Error Message */}
                      {node.error && (
                        <div>
                          <span className="text-xs font-medium text-red-400 block mb-2">
                            错误信息
                          </span>
                          <div className="text-xs bg-red-500/10 border border-red-500/30 rounded p-2 text-red-400">
                            {node.error}
                          </div>
                        </div>
                      )}

                      {/* Execution Time */}
                      {node.startTime && (
                        <div className="text-xs text-white/40">
                          执行时间：{formatTime(node.startTime)}
                          {node.endTime &&
                            ` - ${formatTime(node.endTime)}`}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </Modal>
  );
}
