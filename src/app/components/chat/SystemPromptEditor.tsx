import { useState } from 'react';
import { Save, RotateCcw } from 'lucide-react';
import { Button } from '../ui/Button';
import { GlassSelect } from '../obsidian/GlassSelect';

interface SystemPromptEditorProps {
  value: string;
  onSave: (prompt: string) => void;
}

const DEFAULT_PROMPT = '你是一个有帮助的 AI 助手。请尽力回答用户的问题，提供准确、详细的信息。';

const PRESET_PROMPTS = [
  {
    label: '默认助手',
    value: DEFAULT_PROMPT,
  },
  {
    label: '代码助手',
    value:
      '你是一个专业的编程助手。擅长多种编程语言，能够帮助用户编写、调试和优化代码。请提供清晰的代码示例和详细的解释。',
  },
  {
    label: '技术文档助手',
    value:
      '你是一个技术文档编写专家。擅长将复杂的技术概念以清晰、易懂的方式表达。请使用 Markdown 格式组织内容，包括代码示例、图表和步骤说明。',
  },
  {
    label: '代码审查助手',
    value:
      '你是一个代码审查专家。请仔细分析代码的质量、性能、安全性和可维护性。提供具体的改进建议，并解释原因。',
  },
  {
    label: '测试助手',
    value:
      '你是一个测试工程专家。擅长编写单元测试、集成测试和端到端测试。请提供完整的测试用例，包括边界情况和错误处理。',
  },
];

const MAX_CHARS = 5000;

export function SystemPromptEditor({ value, onSave }: SystemPromptEditorProps) {
  const [prompt, setPrompt] = useState(value);
  const [isSaving, setIsSaving] = useState(false);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await new Promise((resolve) => setTimeout(resolve, 500));
      onSave(prompt);
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = () => {
    setPrompt(DEFAULT_PROMPT);
  };

  const handlePresetChange = (presetValue: string) => {
    setPrompt(presetValue);
  };

  const charCount = prompt.length;
  const showCharCount = charCount > MAX_CHARS * 0.8;
  const hasChanges = prompt !== value;

  return (
    <div className="space-y-3">
      {/* Preset Selector */}
      <div>
        <label className="block text-xs text-white/60 mb-1">预设模板</label>
        <GlassSelect
          onChange={(e) => handlePresetChange(e.target.value)}
          className="w-full px-3 py-2 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <option value="">选择预设模板...</option>
          {PRESET_PROMPTS.map((preset, index) => (
            <option key={index} value={preset.value}>
              {preset.label}
            </option>
          ))}
        </GlassSelect>
      </div>

      {/* Prompt Textarea */}
      <div>
        <label className="block text-xs text-white/60 mb-1">系统提示词</label>
        <div className="relative">
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="输入系统提示词..."
            rows={8}
            maxLength={MAX_CHARS}
            className="w-full px-3 py-2 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white placeholder:text-white/40 resize-none focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          {showCharCount && (
            <div className="absolute bottom-2 right-2 text-xs text-white/40">
              {charCount} / {MAX_CHARS}
            </div>
          )}
        </div>
        <p className="text-xs text-white/40 mt-1">
          定义 AI 的行为、角色和回答风格
        </p>
      </div>

      {/* Action Buttons */}
      <div className="flex items-center gap-2">
        <Button
          variant="secondary"
          onClick={handleReset}
          className="flex-1 flex items-center justify-center gap-2"
          disabled={prompt === DEFAULT_PROMPT}
        >
          <RotateCcw className="w-4 h-4" />
          重置
        </Button>
        <Button
          variant="primary"
          onClick={handleSave}
          loading={isSaving}
          disabled={!hasChanges}
          className="flex-1 flex items-center justify-center gap-2"
        >
          <Save className="w-4 h-4" />
          保存
        </Button>
      </div>
    </div>
  );
}
