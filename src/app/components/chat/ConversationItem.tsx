import { Circle, MoreVertical, Pin, Archive, Edit2, Trash2 } from 'lucide-react';
import { useState } from 'react';

export type ConversationStatus = 'running' | 'completed' | 'waiting' | 'failed';

interface Conversation {
  id: string;
  title: string;
  lastMessage: string;
  timestamp: string;
  status: ConversationStatus;
  isPinned?: boolean;
  unreadCount?: number;
}

interface ConversationItemProps {
  conversation: Conversation;
  isActive: boolean;
  onClick: () => void;
  onRename: () => void;
  onPin: () => void;
  onArchive: () => void;
  onDelete: () => void;
}

const statusConfig = {
  running: {
    label: '进行中',
    color: 'bg-green-500',
  },
  completed: {
    label: '已完成',
    color: 'bg-gray-400',
  },
  waiting: {
    label: '等待输入',
    color: 'bg-yellow-500',
  },
  failed: {
    label: '失败',
    color: 'bg-red-500',
  },
};

export function ConversationItem({
  conversation,
  isActive,
  onClick,
  onRename,
  onPin,
  onArchive,
  onDelete,
}: ConversationItemProps) {
  const [showMenu, setShowMenu] = useState(false);
  const config = statusConfig[conversation.status];

  return (
    <div
      className={`relative p-3 rounded-lg cursor-pointer transition-all group ${
        isActive
          ? 'bg-blue-500/10 border-l-2 border-blue-500'
          : 'hover:bg-white/[0.04] border-l-2 border-transparent'
      }`}
      onClick={onClick}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          {/* Title */}
          <div className="flex items-center gap-2 mb-1">
            {conversation.isPinned && (
              <Pin className="w-3 h-3 text-blue-400 flex-shrink-0" />
            )}
            <h3
              className={`text-sm font-medium truncate ${
                isActive ? 'text-white' : 'text-white/80'
              }`}
            >
              {conversation.title}
            </h3>
          </div>

          {/* Last Message Preview */}
          <p className="text-xs text-white/60 line-clamp-2 mb-1">
            {conversation.lastMessage}
          </p>

          {/* Status and Timestamp */}
          <div className="flex items-center gap-2 text-xs">
            <div className="flex items-center gap-1">
              <Circle className={`w-1.5 h-1.5 fill-current ${config.color} text-${config.color}`} />
              <span className="text-white/40">{config.label}</span>
            </div>
            <span className="text-white/40">·</span>
            <span className="text-white/40">{conversation.timestamp}</span>
          </div>
        </div>

        {/* Unread Count */}
        {conversation.unreadCount !== undefined && conversation.unreadCount > 0 && (
          <div className="w-5 h-5 rounded-full bg-blue-500 text-white text-xs flex items-center justify-center flex-shrink-0">
            {conversation.unreadCount}
          </div>
        )}

        {/* More Menu */}
        <div className="relative flex-shrink-0">
          <button
            onClick={(e) => {
              e.stopPropagation();
              setShowMenu(!showMenu);
            }}
            className="p-1 rounded opacity-0 group-hover:opacity-100 hover:bg-white/[0.08] transition-opacity"
          >
            <MoreVertical className="w-4 h-4 text-white/60" />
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
                  className="w-full px-3 py-2 text-left text-xs text-white hover:bg-white/[0.08] transition-colors flex items-center gap-2"
                >
                  <Edit2 className="w-3 h-3" />
                  重命名
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowMenu(false);
                    onPin();
                  }}
                  className="w-full px-3 py-2 text-left text-xs text-white hover:bg-white/[0.08] transition-colors flex items-center gap-2"
                >
                  <Pin className="w-3 h-3" />
                  {conversation.isPinned ? '取消固定' : '固定对话'}
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowMenu(false);
                    onArchive();
                  }}
                  className="w-full px-3 py-2 text-left text-xs text-white hover:bg-white/[0.08] transition-colors flex items-center gap-2"
                >
                  <Archive className="w-3 h-3" />
                  归档
                </button>
                <div className="my-1 border-t border-white/[0.08]" />
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowMenu(false);
                    onDelete();
                  }}
                  className="w-full px-3 py-2 text-left text-xs text-red-400 hover:bg-red-500/10 transition-colors flex items-center gap-2"
                >
                  <Trash2 className="w-3 h-3" />
                  删除
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
