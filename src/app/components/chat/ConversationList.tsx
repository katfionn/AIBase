import { Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { ConversationItem, ConversationStatus } from './ConversationItem';
import { Button } from '../ui/Button';

interface Conversation {
  id: string;
  title: string;
  lastMessage: string;
  timestamp: string;
  status: ConversationStatus;
  isPinned?: boolean;
  unreadCount?: number;
}

interface ConversationListProps {
  conversations: Conversation[];
  activeConversationId: string | null;
  onConversationClick: (id: string) => void;
  onNewConversation: () => void;
  onRenameConversation: (id: string) => void;
  onPinConversation: (id: string) => void;
  onArchiveConversation: (id: string) => void;
  onDeleteConversation: (id: string) => void;
}

export function ConversationList({
  conversations,
  activeConversationId,
  onConversationClick,
  onNewConversation,
  onRenameConversation,
  onPinConversation,
  onArchiveConversation,
  onDeleteConversation,
}: ConversationListProps) {
  const [searchQuery, setSearchQuery] = useState('');

  // Filter conversations by search query
  const filteredConversations = conversations.filter((conv) =>
    conv.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
    conv.lastMessage.toLowerCase().includes(searchQuery.toLowerCase())
  );

  // Sort: pinned first, then by timestamp
  const sortedConversations = [...filteredConversations].sort((a, b) => {
    if (a.isPinned && !b.isPinned) return -1;
    if (!a.isPinned && b.isPinned) return 1;
    return 0; // Keep original order for same pin status
  });

  return (
    <div className="flex flex-col h-full bg-[#0a0a0a] border-r border-white/[0.08]">
      {/* Header */}
      <div className="p-4 border-b border-white/[0.08]">
        <Button
          variant="primary"
          onClick={onNewConversation}
          className="w-full flex items-center justify-center gap-2"
        >
          <Plus className="w-4 h-4" />
          新建对话
        </Button>
      </div>

      {/* Search */}
      <div className="px-4 py-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/40" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜索对话..."
            className="w-full pl-9 pr-3 py-2 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white placeholder:text-white/40 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
      </div>

      {/* Conversation List */}
      <div className="flex-1 overflow-y-auto px-2">
        {sortedConversations.length > 0 ? (
          <div className="space-y-1">
            {sortedConversations.map((conversation) => (
              <ConversationItem
                key={conversation.id}
                conversation={conversation}
                isActive={conversation.id === activeConversationId}
                onClick={() => onConversationClick(conversation.id)}
                onRename={() => onRenameConversation(conversation.id)}
                onPin={() => onPinConversation(conversation.id)}
                onArchive={() => onArchiveConversation(conversation.id)}
                onDelete={() => onDeleteConversation(conversation.id)}
              />
            ))}
          </div>
        ) : (
          /* Empty State */
          <div className="flex flex-col items-center justify-center h-full text-center px-4">
            <div className="w-16 h-16 rounded-full bg-white/[0.04] flex items-center justify-center mb-4">
              <Search className="w-8 h-8 text-white/20" />
            </div>
            <p className="text-sm text-white/60 mb-2">
              {searchQuery ? '没有找到匹配的对话' : '还没有对话'}
            </p>
            {!searchQuery && (
              <p className="text-xs text-white/40">
                点击上方按钮创建新对话
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
