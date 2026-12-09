import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface ChatLayoutProps {
  conversationList: React.ReactNode;
  messageStream: React.ReactNode;
  configPanel: React.ReactNode;
}

export function ChatLayout({
  conversationList,
  messageStream,
  configPanel,
}: ChatLayoutProps) {
  const [isLeftSidebarOpen, setIsLeftSidebarOpen] = useState(true);
  const [isRightSidebarOpen, setIsRightSidebarOpen] = useState(true);

  return (
    <div className="flex h-full bg-[#0a0a0a]">
      {/* Left Sidebar - Conversation List */}
      <div
        className={`transition-all duration-300 ease-in-out ${
          isLeftSidebarOpen ? 'w-80' : 'w-0'
        } flex-shrink-0 overflow-hidden`}
      >
        {conversationList}
      </div>

      {/* Left Sidebar Toggle */}
      <button
        onClick={() => setIsLeftSidebarOpen(!isLeftSidebarOpen)}
        className="w-6 flex-shrink-0 border-r border-white/[0.08] bg-[#0a0a0a] hover:bg-white/[0.04] transition-colors flex items-center justify-center"
        aria-label={isLeftSidebarOpen ? '收起对话列表' : '展开对话列表'}
      >
        {isLeftSidebarOpen ? (
          <ChevronLeft className="w-4 h-4 text-white/40" />
        ) : (
          <ChevronRight className="w-4 h-4 text-white/40" />
        )}
      </button>

      {/* Main Content - Message Stream */}
      <div className="flex-1 min-w-0 flex flex-col">
        {messageStream}
      </div>

      {/* Right Sidebar Toggle */}
      <button
        onClick={() => setIsRightSidebarOpen(!isRightSidebarOpen)}
        className="w-6 flex-shrink-0 border-l border-white/[0.08] bg-[#0a0a0a] hover:bg-white/[0.04] transition-colors flex items-center justify-center"
        aria-label={isRightSidebarOpen ? '收起配置面板' : '展开配置面板'}
      >
        {isRightSidebarOpen ? (
          <ChevronRight className="w-4 h-4 text-white/40" />
        ) : (
          <ChevronLeft className="w-4 h-4 text-white/40" />
        )}
      </button>

      {/* Right Sidebar - Config Panel */}
      <div
        className={`transition-all duration-300 ease-in-out ${
          isRightSidebarOpen ? 'w-80' : 'w-0'
        } flex-shrink-0 overflow-hidden`}
      >
        {configPanel}
      </div>
    </div>
  );
}
