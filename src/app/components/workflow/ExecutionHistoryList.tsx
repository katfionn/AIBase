import { Clock, CheckCircle2, XCircle, Loader2, Ban } from 'lucide-react';

export interface ExecutionRecord {
  id: string;
  startTime: Date;
  endTime?: Date;
  status: 'running' | 'success' | 'failed' | 'cancelled';
  triggerType: 'manual' | 'schedule' | 'webhook';
  duration?: number;
}

interface ExecutionHistoryListProps {
  records: ExecutionRecord[];
  onViewDetails: (recordId: string) => void;
}

const statusConfig = {
  running: {
    label: '运行中',
    icon: <Loader2 className="w-4 h-4 animate-spin" />,
    color: 'text-blue-400',
    bgColor: 'bg-blue-500/10',
  },
  success: {
    label: '成功',
    icon: <CheckCircle2 className="w-4 h-4" />,
    color: 'text-green-400',
    bgColor: 'bg-green-500/10',
  },
  failed: {
    label: '失败',
    icon: <XCircle className="w-4 h-4" />,
    color: 'text-red-400',
    bgColor: 'bg-red-500/10',
  },
  cancelled: {
    label: '已取消',
    icon: <Ban className="w-4 h-4" />,
    color: 'text-gray-400',
    bgColor: 'bg-gray-500/10',
  },
};

const triggerTypeLabels = {
  manual: '手动触发',
  schedule: '定时触发',
  webhook: 'Webhook',
};

export function ExecutionHistoryList({
  records,
  onViewDetails,
}: ExecutionHistoryListProps) {
  const formatTime = (date: Date) => {
    return new Date(date).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  };

  const formatDuration = (ms?: number) => {
    if (!ms) return '-';
    if (ms < 1000) return `${ms}ms`;
    return `${(ms / 1000).toFixed(1)}s`;
  };

  if (records.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full py-8">
        <Clock className="w-12 h-12 text-white/20 mb-3" />
        <p className="text-sm text-white/60">暂无执行记录</p>
        <p className="text-xs text-white/40 mt-1">
          运行工作流后将在此显示执行历史
        </p>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead>
          <tr className="border-b border-white/[0.08]">
            <th className="px-4 py-2 text-left text-xs font-medium text-white/60">
              执行 ID
            </th>
            <th className="px-4 py-2 text-left text-xs font-medium text-white/60">
              触发时间
            </th>
            <th className="px-4 py-2 text-left text-xs font-medium text-white/60">
              状态
            </th>
            <th className="px-4 py-2 text-left text-xs font-medium text-white/60">
              执行时长
            </th>
            <th className="px-4 py-2 text-left text-xs font-medium text-white/60">
              触发方式
            </th>
            <th className="px-4 py-2 text-left text-xs font-medium text-white/60">
              操作
            </th>
          </tr>
        </thead>
        <tbody>
          {records.map((record) => {
            const config = statusConfig[record.status];
            return (
              <tr
                key={record.id}
                className="border-b border-white/[0.08] hover:bg-white/[0.02] transition-colors"
              >
                <td className="px-4 py-3">
                  <span className="text-sm text-white/80 font-mono">
                    {record.id.slice(0, 8)}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <span className="text-sm text-white/60">
                    {formatTime(record.startTime)}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <div
                    className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-full ${config.bgColor}`}
                  >
                    <span className={config.color}>{config.icon}</span>
                    <span className={`text-xs ${config.color}`}>
                      {config.label}
                    </span>
                  </div>
                </td>
                <td className="px-4 py-3">
                  <span className="text-sm text-white/60">
                    {formatDuration(record.duration)}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <span className="text-sm text-white/60">
                    {triggerTypeLabels[record.triggerType]}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <button
                    onClick={() => onViewDetails(record.id)}
                    className="text-sm text-blue-400 hover:text-blue-300 transition-colors"
                  >
                    查看详情
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
