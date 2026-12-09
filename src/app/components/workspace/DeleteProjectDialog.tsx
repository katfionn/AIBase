import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Input } from '../ui/Input';
import { Button } from '../ui/Button';

interface DeleteProjectDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void>;
  projectName: string;
}

export function DeleteProjectDialog({
  isOpen,
  onClose,
  onConfirm,
  projectName,
}: DeleteProjectDialogProps) {
  const [confirmName, setConfirmName] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);

  const isNameMatch = confirmName === projectName;

  const handleClose = () => {
    if (!isDeleting) {
      setConfirmName('');
      onClose();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!isNameMatch) {
      return;
    }

    setIsDeleting(true);

    try {
      await onConfirm();
      handleClose();
    } catch (error) {
      // Error is handled by parent
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title="删除项目" size="md">
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Warning Icon */}
        <div className="flex justify-center">
          <div className="w-16 h-16 rounded-full bg-red-500/10 border border-red-500/20 flex items-center justify-center">
            <AlertTriangle className="w-8 h-8 text-red-500" />
          </div>
        </div>

        {/* Warning Message */}
        <div className="text-center space-y-2">
          <h3 className="text-lg font-semibold text-white">
            确定要删除此项目吗？
          </h3>
          <p className="text-white/60 text-sm">
            此操作将永久删除项目 <span className="text-white font-medium">"{projectName}"</span>
          </p>
        </div>

        {/* Warning Details */}
        <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-lg space-y-2">
          <p className="text-sm text-red-400 font-medium">⚠️ 警告：此操作不可恢复</p>
          <ul className="text-xs text-red-400/80 space-y-1 ml-4">
            <li>• 所有 Agent 配置将被删除</li>
            <li>• 对话记录和执行历史将丢失</li>
            <li>• 工作流和画布流定义将被清除</li>
            <li>• 本地文件不会被删除（仅删除 PFlow 项目配置）</li>
          </ul>
        </div>

        {/* Confirmation Input */}
        <div>
          <label className="block text-sm font-medium text-white/80 mb-2">
            请输入项目名称 <span className="text-red-400">"{projectName}"</span> 以确认删除
          </label>
          <Input
            value={confirmName}
            onChange={(e) => setConfirmName(e.target.value)}
            placeholder="输入项目名称"
            disabled={isDeleting}
            autoComplete="off"
          />
          {confirmName && !isNameMatch && (
            <p className="mt-1.5 text-sm text-red-400">
              项目名称不匹配
            </p>
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-3 pt-2">
          <Button
            type="button"
            variant="secondary"
            onClick={handleClose}
            disabled={isDeleting}
            className="flex-1"
          >
            取消
          </Button>
          <Button
            type="submit"
            variant="danger"
            loading={isDeleting}
            disabled={!isNameMatch}
            className="flex-1"
          >
            {isDeleting ? '删除中...' : '永久删除'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
