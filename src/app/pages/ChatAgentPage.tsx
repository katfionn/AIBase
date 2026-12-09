import { useState } from 'react';
import { ChatLayout } from '../components/chat/ChatLayout';
import { ConversationList } from '../components/chat/ConversationList';
import { MessageStream, Message } from '../components/chat/MessageStream';
import { MessageInput } from '../components/chat/MessageInput';
import { AgentConfigPanel } from '../components/chat/AgentConfigPanel';
import { ConversationStatus } from '../components/chat/ConversationItem';
import { toast } from 'sonner';

interface Conversation {
  id: string;
  title: string;
  lastMessage: string;
  timestamp: string;
  status: ConversationStatus;
  isPinned?: boolean;
  unreadCount?: number;
}

// Mock messages for active conversation
const MOCK_MESSAGES: Record<string, Message[]> = {
  '1': [
    {
      id: 'm1',
      role: 'user',
      content: '请帮我分析一下这个函数的时间复杂度，并给出优化建议',
      timestamp: new Date(Date.now() - 300000),
    },
    {
      id: 'm2',
      role: 'assistant',
      content:
        '我来帮你分析这个函数的时间复杂度。\n\n## 当前实现分析\n\n当前实现使用了嵌套循环，时间复杂度为 **O(n²)**。主要问题在于：\n\n1. 外层循环遍历所有元素\n2. 内层循环对每个元素再次遍历\n3. 每次比较都需要 O(1) 时间\n\n### 代码示例\n\n```typescript\nfunction search(arr: number[], target: number): number {\n  for (let i = 0; i < arr.length; i++) {\n    for (let j = i + 1; j < arr.length; j++) {\n      if (arr[i] + arr[j] === target) {\n        return i;\n      }\n    }\n  }\n  return -1;\n}\n```\n\n## 优化建议\n\n使用 **哈希表**可以将时间复杂度降低到 **O(n)**：\n\n```typescript\nfunction searchOptimized(arr: number[], target: number): number {\n  const map = new Map<number, number>();\n  \n  for (let i = 0; i < arr.length; i++) {\n    const complement = target - arr[i];\n    if (map.has(complement)) {\n      return map.get(complement)!;\n    }\n    map.set(arr[i], i);\n  }\n  \n  return -1;\n}\n```\n\n### 性能对比\n\n| 方法 | 时间复杂度 | 空间复杂度 | 适用场景 |\n|------|-----------|-----------|----------|\n| 嵌套循环 | O(n²) | O(1) | 小数据集 |\n| 哈希表 | O(n) | O(n) | 大数据集 |\n\n> 💡 **提示**：对于大型数组（n > 1000），哈希表方法会显著提升性能。',
      timestamp: new Date(Date.now() - 280000),
      tokens: { input: 150, output: 280 },
      toolCalls: [
        {
          id: 't1',
          name: 'file_read',
          status: 'success',
          input: { path: './src/utils/search.ts' },
          output: 'function search(arr, target) { ... }',
          duration: 45,
        },
      ],
    },
    {
      id: 'm3',
      role: 'user',
      content: '能给我写一个优化后的版本吗？',
      timestamp: new Date(Date.now() - 120000),
    },
  ],
  '3': [
    {
      id: 'm4',
      role: 'user',
      content: '我需要优化数据库查询性能',
      timestamp: new Date(Date.now() - 3600000),
    },
    {
      id: 'm5',
      role: 'assistant',
      content:
        '好的，我已经分析了你的查询语句。以下是优化建议：\n\n## 索引优化\n\n### 1. 时间范围查询索引\n\n```sql\nCREATE INDEX idx_user_created ON users(created_at);\n```\n\n适用于以下查询：\n- 按创建时间排序\n- 时间范围筛选\n\n### 2. 复合索引\n\n```sql\nCREATE INDEX idx_order_status ON orders(status, user_id);\n```\n\n**注意事项：**\n- 字段顺序很重要：先 `status` 后 `user_id`\n- 适合 `WHERE status = ? AND user_id = ?` 查询\n\n## 性能预估\n\n添加索引后预期改进：\n\n- 查询速度：**提升 10-50 倍**\n- 磁盘空间：**增加约 5-10%**\n- 写入性能：**轻微下降 2-5%**\n\n---\n\n*提示：在生产环境执行前，请先在测试环境验证效果。*',
      timestamp: new Date(Date.now() - 3500000),
      tokens: { input: 80, output: 150 },
    },
  ],
};

// Mock data
const MOCK_CONVERSATIONS: Conversation[] = [
  {
    id: '1',
    title: '代码重构建议',
    lastMessage: '根据你的代码分析，我建议将这个函数拆分成三个更小的函数...',
    timestamp: '2分钟前',
    status: 'running',
    isPinned: true,
    unreadCount: 2,
  },
  {
    id: '2',
    title: 'API 设计讨论',
    lastMessage: '这个 REST API 的设计看起来很合理，但我建议添加分页参数',
    timestamp: '15分钟前',
    status: 'waiting',
  },
  {
    id: '3',
    title: '数据库优化方案',
    lastMessage: '已完成查询优化分析，为你生成了索引建议文档',
    timestamp: '1小时前',
    status: 'completed',
    isPinned: true,
  },
  {
    id: '4',
    title: 'Bug 修复协助',
    lastMessage: '无法连接到调试服务器，请检查网络配置',
    timestamp: '3小时前',
    status: 'failed',
  },
  {
    id: '5',
    title: '前端组件开发',
    lastMessage: '我已经为你生成了 5 个 React 组件的基础代码',
    timestamp: '昨天',
    status: 'completed',
  },
  {
    id: '6',
    title: '测试用例编写',
    lastMessage: '单元测试覆盖率已达到 85%，还需要补充边界情况测试',
    timestamp: '2天前',
    status: 'completed',
  },
  {
    id: '7',
    title: '文档生成任务',
    lastMessage: '正在分析你的代码并生成 API 文档...',
    timestamp: '3天前',
    status: 'running',
  },
];

export function ChatAgentPage() {
  const [conversations, setConversations] = useState<Conversation[]>(MOCK_CONVERSATIONS);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [isRightPanelOpen, setIsRightPanelOpen] = useState(false);

  // Agent configuration state
  const [systemPrompt, setSystemPrompt] = useState(
    '你是一个有帮助的 AI 助手。请尽力回答用户的问题，提供准确、详细的信息。'
  );
  const [modelTier, setModelTier] = useState<'auto' | 'high' | 'medium' | 'low'>('high');
  const [enabledTools, setEnabledTools] = useState<string[]>([
    'file_read',
    'file_write',
    'web_search',
  ]);

  // Handle new conversation
  const handleNewConversation = () => {
    const newConversation: Conversation = {
      id: `new-${Date.now()}`,
      title: '新对话',
      lastMessage: '开始新的对话...',
      timestamp: '刚刚',
      status: 'waiting',
    };
    setConversations([newConversation, ...conversations]);
    setActiveConversationId(newConversation.id);
    toast.success('已创建新对话');
  };

  // Handle conversation click
  const handleConversationClick = (id: string) => {
    setActiveConversationId(id);
    // Load messages for this conversation
    setMessages(MOCK_MESSAGES[id] || []);
    // Clear unread count
    setConversations((prev) =>
      prev.map((conv) =>
        conv.id === id ? { ...conv, unreadCount: 0 } : conv
      )
    );
  };

  // Handle rename conversation
  const handleRenameConversation = (id: string) => {
    const conversation = conversations.find((c) => c.id === id);
    if (!conversation) return;

    const newTitle = prompt('重命名对话', conversation.title);
    if (newTitle && newTitle.trim()) {
      setConversations((prev) =>
        prev.map((conv) =>
          conv.id === id ? { ...conv, title: newTitle.trim() } : conv
        )
      );
      toast.success('对话已重命名');
    }
  };

  // Handle pin conversation
  const handlePinConversation = (id: string) => {
    setConversations((prev) =>
      prev.map((conv) =>
        conv.id === id ? { ...conv, isPinned: !conv.isPinned } : conv
      )
    );
    const conversation = conversations.find((c) => c.id === id);
    toast.success(conversation?.isPinned ? '已取消固定' : '已固定对话');
  };

  // Handle archive conversation
  const handleArchiveConversation = (id: string) => {
    setConversations((prev) => prev.filter((conv) => conv.id !== id));
    if (activeConversationId === id) {
      setActiveConversationId(null);
    }
    toast.success('对话已归档');
  };

  // Handle delete conversation
  const handleDeleteConversation = (id: string) => {
    const conversation = conversations.find((c) => c.id === id);
    if (!conversation) return;

    if (confirm(`确定要删除对话"${conversation.title}"吗？此操作无法撤销。`)) {
      setConversations((prev) => prev.filter((conv) => conv.id !== id));
      if (activeConversationId === id) {
        setActiveConversationId(null);
        setMessages([]);
      }
      toast.success('对话已删除');
    }
  };

  // Handle stop generation
  const handleStopGeneration = () => {
    toast.info('已停止生成');
    // TODO: Implement actual stop logic
  };

  // Handle regenerate message
  const handleRegenerateMessage = (messageId: string) => {
    toast.info('正在重新生成...');
    // TODO: Implement actual regenerate logic
  };

  // Handle send message
  const handleSendMessage = (content: string, files: File[]) => {
    if (!activeConversationId) {
      toast.error('请先选择一个对话');
      return;
    }

    // Create user message
    const userMessage: Message = {
      id: `msg-${Date.now()}`,
      role: 'user',
      content,
      timestamp: new Date(),
      attachments: files.map((file) => ({
        id: `file-${Date.now()}-${Math.random()}`,
        name: file.name,
        size: file.size,
        type: file.type,
        url: URL.createObjectURL(file),
      })),
    };

    setMessages([...messages, userMessage]);

    // Update conversation last message
    setConversations((prev) =>
      prev.map((conv) =>
        conv.id === activeConversationId
          ? {
              ...conv,
              lastMessage: content,
              timestamp: '刚刚',
              status: 'running' as ConversationStatus,
            }
          : conv
      )
    );

    // Simulate AI response after 1 second
    setTimeout(() => {
      const aiMessage: Message = {
        id: `msg-${Date.now()}`,
        role: 'assistant',
        content:
          '## 回复\n\n这是一个**模拟的 AI 回复**。在实际应用中，这里会调用真实的 AI API 来生成回复。\n\n### 功能演示\n\n- ✅ 支持 Markdown 格式\n- ✅ 支持代码高亮\n- ✅ 支持表格\n- ✅ 支持列表\n\n```javascript\n// 示例代码\nconst greeting = "Hello, World!";\nconsole.log(greeting);\n```\n\n> 这是一个引用块示例',
        timestamp: new Date(),
        tokens: { input: 50, output: 120 },
      };

      setMessages((prev) => [...prev, aiMessage]);

      // Update conversation status
      setConversations((prev) =>
        prev.map((conv) =>
          conv.id === activeConversationId
            ? {
                ...conv,
                lastMessage: aiMessage.content,
                timestamp: '刚刚',
                status: 'completed' as ConversationStatus,
              }
            : conv
        )
      );
    }, 1000);
  };

  // Handle config panel actions
  const handleSaveSystemPrompt = (prompt: string) => {
    setSystemPrompt(prompt);
    toast.success('系统提示词已保存');
  };

  const handleChangeModelTier = (tier: string) => {
    setModelTier(tier as 'auto' | 'high' | 'medium' | 'low');
    toast.success('模型层级已更新');
  };

  const handleToggleTool = (toolName: string) => {
    setEnabledTools((prev) =>
      prev.includes(toolName)
        ? prev.filter((t) => t !== toolName)
        : [...prev, toolName]
    );
  };

  const handleClearAllConversations = () => {
    setConversations([]);
    setMessages([]);
    setActiveConversationId(null);
    toast.success('所有对话已清空');
  };

  const handleExportConversations = () => {
    const data = {
      conversations,
      messages: MOCK_MESSAGES,
      exportedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `conversations-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('对话记录已导出');
  };

  // Get active conversation details
  const activeConversation = activeConversationId
    ? conversations.find((c) => c.id === activeConversationId)
    : null;

  // Calculate statistics
  const stats = {
    totalConversations: conversations.length,
    totalMessages: Object.values(MOCK_MESSAGES).reduce(
      (sum, msgs) => sum + msgs.length,
      0
    ),
    totalTokens: Object.values(MOCK_MESSAGES).reduce((sum, msgs) => {
      return (
        sum +
        msgs.reduce((msgSum, msg) => {
          return msgSum + (msg.tokens ? msg.tokens.input + msg.tokens.output : 0);
        }, 0)
      );
    }, 0),
    avgResponseTime: 850,
  };

  return (
    <ChatLayout
      conversationList={
        <ConversationList
          conversations={conversations}
          activeConversationId={activeConversationId}
          onConversationClick={handleConversationClick}
          onNewConversation={handleNewConversation}
          onRenameConversation={handleRenameConversation}
          onPinConversation={handlePinConversation}
          onArchiveConversation={handleArchiveConversation}
          onDeleteConversation={handleDeleteConversation}
        />
      }
      messageStream={
        <div className="flex flex-col h-full">
          <MessageStream
            agentName={activeConversation?.title || 'AI Agent'}
            agentStatus="online"
            modelTier="high"
            messages={messages}
            onOpenSettings={() => setIsRightPanelOpen(true)}
            onStopGeneration={handleStopGeneration}
            onRegenerateMessage={handleRegenerateMessage}
          />
          <MessageInput
            onSendMessage={handleSendMessage}
            disabled={!activeConversationId}
            placeholder={
              activeConversationId
                ? '输入消息...'
                : '请先选择一个对话'
            }
          />
        </div>
      }
      configPanel={
        <AgentConfigPanel
          agentName={activeConversation?.title || '代码重构建议'}
          agentType="chat"
          createdAt={new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)}
          status="online"
          systemPrompt={systemPrompt}
          modelTier={modelTier}
          tools={enabledTools}
          stats={stats}
          onSaveSystemPrompt={handleSaveSystemPrompt}
          onChangeModelTier={handleChangeModelTier}
          onToggleTool={handleToggleTool}
          onClearAllConversations={handleClearAllConversations}
          onExportConversations={handleExportConversations}
        />
      }
    />
  );
}
