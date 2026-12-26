import { useState } from 'react';
import { MessageSquare, Workflow, Palette, ChevronRight } from 'lucide-react';
import { toast } from 'sonner';
import { Modal } from '../ui/Modal';
import { Input } from '../ui/Input';
import { Button } from '../ui/Button';
import { Checkbox } from '../ui/Checkbox';
import { AgentType } from './AgentCard';
import { GlassSelect } from '../obsidian/GlassSelect';

interface CreateAgentDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (agent: {
    name: string;
    type: AgentType;
    systemPrompt?: string;
    modelTier: string;
    tools: string[];
    triggerType?: string;
  }) => Promise<void>;
}

const agentTypes = [
  {
    type: 'chat' as AgentType,
    icon: MessageSquare,
    label: '对话型 Agent',
    description: '通过自然语言对话执行任务，支持工具调用和长期记忆',
    color: 'from-blue-500 to-cyan-500',
  },
  {
    type: 'workflow' as AgentType,
    icon: Workflow,
    label: '工作流型 Agent',
    description: '可视化编排自动化流程，支持触发器和条件分支',
    color: 'from-purple-500 to-pink-500',
  },
  {
    type: 'canvas' as AgentType,
    icon: Palette,
    label: '画布流型 Agent',
    description: '数据流管线，适合多模态处理和复杂计算',
    color: 'from-orange-500 to-yellow-500',
  },
];

const availableTools = [
  { id: 'file_read', label: '读取文件', description: '读取项目内文件' },
  { id: 'file_write', label: '写入文件', description: '创建或修改文件' },
  { id: 'file_search', label: '搜索文件', description: '关键字或语义搜索' },
  { id: 'shell_exec', label: 'Shell 命令', description: '执行命令行操作' },
  { id: 'git_status', label: 'Git 状态', description: '查看 Git 状态' },
  { id: 'git_diff', label: 'Git 差异', description: '查看文件变更' },
  { id: 'git_commit', label: 'Git 提交', description: '提交代码变更' },
  { id: 'web_search', label: '网络搜索', description: '联网搜索信息' },
  { id: 'http_request', label: 'HTTP 请求', description: '发起 API 调用' },
];

export function CreateAgentDialog({ isOpen, onClose, onSubmit }: CreateAgentDialogProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [selectedType, setSelectedType] = useState<AgentType | null>(null);

  // Form state
  const [name, setName] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [modelTier, setModelTier] = useState('auto');
  const [selectedTools, setSelectedTools] = useState<string[]>([
    'file_read',
    'file_write',
    'file_search',
  ]);
  const [triggerType, setTriggerType] = useState('manual');

  const [nameError, setNameError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const handleClose = () => {
    if (!isLoading) {
      setStep(1);
      setSelectedType(null);
      setName('');
      setSystemPrompt('');
      setModelTier('auto');
      setSelectedTools(['file_read', 'file_write', 'file_search']);
      setTriggerType('manual');
      setNameError(null);
      onClose();
    }
  };

  const handleTypeSelect = (type: AgentType) => {
    setSelectedType(type);
    setStep(2);
  };

  const handleBack = () => {
    setStep(1);
  };

  const validateName = (value: string): string | null => {
    if (!value.trim()) {
      return 'Agent 名称不能为空';
    }
    if (value.length < 2) {
      return 'Agent 名称至少需要 2 个字符';
    }
    if (value.length > 50) {
      return 'Agent 名称不能超过 50 个字符';
    }
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const nameValidation = validateName(name);
    setNameError(nameValidation);

    if (nameValidation || !selectedType) {
      toast.error('请修正表单错误后再提交');
      return;
    }

    setIsLoading(true);

    try {
      await onSubmit({
        name: name.trim(),
        type: selectedType,
        systemPrompt: systemPrompt.trim() || undefined,
        modelTier,
        tools: selectedTools,
        triggerType: selectedType !== 'chat' ? triggerType : undefined,
      });

      toast.success('Agent 创建成功！');
      handleClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : '创建 Agent 失败';
      toast.error(message);
    } finally {
      setIsLoading(false);
    }
  };

  const toggleTool = (toolId: string) => {
    setSelectedTools((prev) =>
      prev.includes(toolId)
        ? prev.filter((id) => id !== toolId)
        : [...prev, toolId]
    );
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={step === 1 ? '新建 Agent' : `新建${agentTypes.find((t) => t.type === selectedType)?.label}`}
      size="lg"
    >
      {step === 1 ? (
        /* Step 1: Select Agent Type */
        <div className="space-y-3">
          {agentTypes.map((type) => {
            const Icon = type.icon;
            return (
              <button
                key={type.type}
                onClick={() => handleTypeSelect(type.type)}
                className="w-full p-4 bg-white/[0.04] border border-white/[0.08] rounded-xl hover:bg-white/[0.06] hover:border-white/[0.12] transition-all text-left group"
              >
                <div className="flex items-start gap-4">
                  <div className={`w-12 h-12 rounded-lg bg-gradient-to-br ${type.color} flex items-center justify-center flex-shrink-0`}>
                    <Icon className="w-6 h-6 text-white" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="text-base font-medium text-white mb-1">
                      {type.label}
                    </h3>
                    <p className="text-sm text-white/60">{type.description}</p>
                  </div>
                  <ChevronRight className="w-5 h-5 text-white/40 group-hover:text-white/80 transition-colors flex-shrink-0" />
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        /* Step 2: Configure Agent */
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Agent Name */}
          <Input
            label="Agent 名称"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (nameError) setNameError(null);
            }}
            onBlur={() => setNameError(validateName(name))}
            error={nameError}
            placeholder="我的 Agent"
            disabled={isLoading}
            required
          />

          {/* System Prompt (Chat Agent only) */}
          {selectedType === 'chat' && (
            <div>
              <label className="block text-sm font-medium text-white/80 mb-2">
                System Prompt <span className="text-white/40">(可选)</span>
              </label>
              <textarea
                value={systemPrompt}
                onChange={(e) => setSystemPrompt(e.target.value)}
                className="w-full px-4 py-3 bg-white/[0.04] border border-white/[0.08] rounded-lg text-white placeholder:text-white/40 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                placeholder="你是一个有帮助的 AI 助手..."
                rows={4}
                disabled={isLoading}
              />
            </div>
          )}

          {/* Model Tier */}
          <div>
            <label className="block text-sm font-medium text-white/80 mb-2">
              模型层级
            </label>
            <GlassSelect
              value={modelTier}
              onChange={(e) => setModelTier(e.target.value)}
              className="w-full px-4 py-3 bg-white/[0.04] border border-white/[0.08] rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              disabled={isLoading}
            >
              <option value="auto">Auto（自动选择）</option>
              <option value="high">High（高性能）</option>
              <option value="medium">Medium（中等）</option>
              <option value="low">Low（低成本）</option>
            </GlassSelect>
          </div>

          {/* Tools (Chat Agent only) */}
          {selectedType === 'chat' && (
            <div>
              <label className="block text-sm font-medium text-white/80 mb-3">
                工具授权
              </label>
              <div className="space-y-2 max-h-60 overflow-y-auto pr-2">
                {availableTools.map((tool) => (
                  <div
                    key={tool.id}
                    className="p-3 bg-white/[0.04] border border-white/[0.08] rounded-lg"
                  >
                    <Checkbox
                      label={
                        <div>
                          <div className="font-medium text-white">{tool.label}</div>
                          <div className="text-xs text-white/60">{tool.description}</div>
                        </div>
                      }
                      checked={selectedTools.includes(tool.id)}
                      onChange={() => toggleTool(tool.id)}
                      disabled={isLoading}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Trigger Type (Workflow/Canvas only) */}
          {(selectedType === 'workflow' || selectedType === 'canvas') && (
            <div>
              <label className="block text-sm font-medium text-white/80 mb-2">
                触发方式
              </label>
              <GlassSelect
                value={triggerType}
                onChange={(e) => setTriggerType(e.target.value)}
                className="w-full px-4 py-3 bg-white/[0.04] border border-white/[0.08] rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                disabled={isLoading}
              >
                <option value="manual">手动触发</option>
                <option value="cron">定时触发</option>
                <option value="event">事件触发</option>
                <option value="webhook">Webhook</option>
              </GlassSelect>
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center gap-3 pt-4">
            <Button
              type="button"
              variant="secondary"
              onClick={handleBack}
              disabled={isLoading}
              className="flex-1"
            >
              返回
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={isLoading}
              className="flex-1"
            >
              {isLoading ? '创建中...' : '创建 Agent'}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
