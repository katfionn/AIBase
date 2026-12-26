import { useState } from 'react';
import { Modal } from '../ui/Modal';
import { Input } from '../ui/Input';
import { Button } from '../ui/Button';
import { GlassSelect } from '../obsidian/GlassSelect';

interface WorkflowSettings {
  name: string;
  description: string;
  errorHandling: 'stop' | 'continue' | 'retry';
  maxRetries: number;
  timeout: number;
}

interface WorkflowSettingsDialogProps {
  isOpen: boolean;
  onClose: () => void;
  settings: WorkflowSettings;
  onSave: (settings: WorkflowSettings) => void;
}

export function WorkflowSettingsDialog({
  isOpen,
  onClose,
  settings,
  onSave,
}: WorkflowSettingsDialogProps) {
  const [localSettings, setLocalSettings] = useState<WorkflowSettings>(settings);
  const [isSaving, setIsSaving] = useState(false);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await new Promise((resolve) => setTimeout(resolve, 500));
      onSave(localSettings);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="工作流设置" size="md">
      <div className="space-y-4">
        {/* Basic Info */}
        <div>
          <h3 className="text-sm font-medium text-white mb-3">基本信息</h3>
          <div className="space-y-3">
            <Input
              label="工作流名称"
              value={localSettings.name}
              onChange={(e) =>
                setLocalSettings({ ...localSettings, name: e.target.value })
              }
              placeholder="输入工作流名称"
            />
            <div>
              <label className="block text-xs text-white/60 mb-2">
                工作流描述
              </label>
              <textarea
                value={localSettings.description}
                onChange={(e) =>
                  setLocalSettings({
                    ...localSettings,
                    description: e.target.value,
                  })
                }
                placeholder="输入工作流描述..."
                rows={3}
                className="w-full px-3 py-2 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white placeholder:text-white/40 resize-none focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>
        </div>

        {/* Error Handling */}
        <div>
          <h3 className="text-sm font-medium text-white mb-3">错误处理</h3>
          <div className="space-y-3">
            <div>
              <label className="block text-xs text-white/60 mb-2">
                错误处理策略
              </label>
              <GlassSelect
                value={localSettings.errorHandling}
                onChange={(e) =>
                  setLocalSettings({
                    ...localSettings,
                    errorHandling: e.target.value as any,
                  })
                }
                className="w-full px-3 py-2 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="stop">遇到错误停止</option>
                <option value="continue">继续执行后续节点</option>
                <option value="retry">自动重试</option>
              </GlassSelect>
            </div>

            {localSettings.errorHandling === 'retry' && (
              <Input
                label="最大重试次数"
                type="number"
                value={localSettings.maxRetries}
                onChange={(e) =>
                  setLocalSettings({
                    ...localSettings,
                    maxRetries: parseInt(e.target.value) || 0,
                  })
                }
                min={1}
                max={10}
              />
            )}
          </div>
        </div>

        {/* Timeout */}
        <div>
          <h3 className="text-sm font-medium text-white mb-3">超时设置</h3>
          <Input
            label="执行超时时间（秒）"
            type="number"
            value={localSettings.timeout}
            onChange={(e) =>
              setLocalSettings({
                ...localSettings,
                timeout: parseInt(e.target.value) || 0,
              })
            }
            min={10}
            max={3600}
            placeholder="600"
          />
          <p className="text-xs text-white/40 mt-1">
            0 表示无超时限制，建议设置为 60-600 秒
          </p>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-3 pt-4 border-t border-white/[0.08]">
          <Button
            variant="secondary"
            onClick={onClose}
            disabled={isSaving}
            className="flex-1"
          >
            取消
          </Button>
          <Button
            variant="primary"
            onClick={handleSave}
            loading={isSaving}
            className="flex-1"
          >
            保存
          </Button>
        </div>
      </div>
    </Modal>
  );
}
