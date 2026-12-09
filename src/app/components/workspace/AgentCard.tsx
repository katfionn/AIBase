import { MessageSquare, Workflow, Palette, Circle, Play, Pause, Square, MoreVertical, Edit2, Copy, Trash2 } from 'lucide-react';
import { useState } from 'react';

export type AgentType = 'chat' | 'workflow' | 'canvas';
export type AgentStatus = 'idle' | 'running' | 'paused' | 'error';

interface Agent {
  id: string;
  name: string;
  type: AgentType;
  status: AgentStatus;
  lastActive: string;
  description?: string;
}

interface AgentCardProps {
  agent: Agent;
  onClick: () => void;
  onRun?: () => void;
  onPause?: () => void;
  onStop?: () => void;
  onRename: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

const agentTypeConfig = {
  chat: {
    icon: MessageSquare,
    label: '对话型',
    color: 'from-blue-500 to-cyan-500',
  },
  workflow: {
    icon: Workflow,
    label: '工作流型',
    color: 'from-purple-500 to-pink-500',
  },
  canvas: {
    icon: Palette,
    label: '画布流型',
    color: 'from-orange-500 to-yellow-500',
  },
};

const agentStatusConfig = {
  idle: {
    label: '空闲',
    color: 'text-gray-400',
    dotColor: 'bg-gray-400',
  },
  running: {
    label: '运行中',
    color: 'text-green-400',
    dotColor: 'bg-green-500',
  },
  paused: {
    label: '已暂停',
    color: 'text-yellow-400',
    dotColor: 'bg-yellow-500',
  },
  error: {
    label: '错误',
    color: 'text-red-400',
    dotColor: 'bg-red-500',
  },
};

export function AgentCard({
  agent,
  onClick,
  onRun,
  onPause,
  onStop,
  onRename,
  onDuplicate,
  onDelete,
}: AgentCardProps) {
  const [showMenu, setShowMenu] = useState(false);

  const typeConfig = agentTypeConfig[agent.type];
  const statusConfig = agentStatusConfig[agent.status];
  const TypeIcon = typeConfig.icon;

  return (
    <div
      className="p-5 bg-white/[0.04] border border-white/[0.08] rounded-xl hover:bg-white/[0.06] hover:border-white/[0.12] transition-all cursor-pointer group relative"
      onClick={onClick}
    >
      <div className="flex items-start gap-4">
        {/* Icon */}
        <div className={`w-12 h-12 rounded-lg bg-gradient-to-br ${typeConfig.color} flex items-center justify-center flex-shrink-0`}>
          <TypeIcon className="w-6 h-6 text-white" />
        </div>

        {/* Info */}
        <div className="flex-1 min-w-0">
          {/* Name and Type */}
          <div className="flex items-center gap-2 mb-1">
            <h3 className="text-base font-medium text-white truncate">
              {agent.name}
            </h3>
            <span className="text-xs text-white/40">{typeConfig.label}</span>
          </div>

          {/* Status */}
          <div className="flex items-center gap-2 mb-2">
            <Circle className={`w-2 h-2 fill-current ${statusConfig.color}`} />
            <span className={`text-xs ${statusConfig.color}`}>
              {statusConfig.label}
            </span>
            <span className="text-xs text-white/40">·</span>
            <span className="text-xs text-white/40">{agent.lastActive}</span>
          </div>

          {/* Description */}
          {agent.description && (
            <p className="text-sm text-white/60 line-clamp-1">
              {agent.description}
            </p>
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
          {/* Quick Actions */}
          {agent.status === 'idle' && onRun && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onRun();
              }}
              className="p-2 rounded-lg text-white/60 hover:text-white hover:bg-white/[0.08] transition-colors"
              title="运行"
            >
              <Play className="w-4 h-4" />
            </button>
          )}
          {agent.status === 'running' && onPause && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onPause();
              }}
              className="p-2 rounded-lg text-white/60 hover:text-white hover:bg-white/[0.08] transition-colors"
              title="暂停"
            >
              <Pause className="w-4 h-4" />
            </button>
          )}
          {(agent.status === 'running' || agent.status === 'paused') && onStop && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onStop();
              }}
              className="p-2 rounded-lg text-white/60 hover:text-white hover:bg-white/[0.08] transition-colors"
              title="停止"
            >
              <Square className="w-4 h-4" />
            </button>
          )}

          {/* More Menu */}
          <div className="relative">
            <button
              onClick={(e) => {
                e.stopPropagation();
                setShowMenu(!showMenu);
              }}
              className="p-2 rounded-lg text-white/60 hover:text-white hover:bg-white/[0.08] transition-colors"
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {showMenu && (
              <>
                <div
                  className="fixed inset-0 z-10"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowMenu(false);
                  }}
                />
                <div className="absolute right-0 top-full mt-1 w-40 bg-[#1e1e1e] border border-white/[0.08] rounded-lg shadow-xl z-20 py-1">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowMenu(false);
                      onRename();
                    }}
                    className="w-full px-4 py-2 text-left text-sm text-white hover:bg-white/[0.08] transition-colors flex items-center gap-2"
                  >
                    <Edit2 className="w-4 h-4" />
                    重命名
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowMenu(false);
                      onDuplicate();
                    }}
                    className="w-full px-4 py-2 text-left text-sm text-white hover:bg-white/[0.08] transition-colors flex items-center gap-2"
                  >
                    <Copy className="w-4 h-4" />
                    复制
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowMenu(false);
                      onDelete();
                    }}
                    className="w-full px-4 py-2 text-left text-sm text-red-400 hover:bg-red-500/10 transition-colors flex items-center gap-2"
                  >
                    <Trash2 className="w-4 h-4" />
                    删除
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
