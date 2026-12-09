import { useState } from 'react';
import { FolderOpen } from 'lucide-react';
import { toast } from 'sonner';
import { Modal } from '../ui/Modal';
import { Input } from '../ui/Input';
import { Button } from '../ui/Button';

interface CreateProjectDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (project: {
    name: string;
    description: string;
    path: string;
    gitRemote: string;
  }) => Promise<void>;
}

export function CreateProjectDialog({
  isOpen,
  onClose,
  onSubmit,
}: CreateProjectDialogProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [path, setPath] = useState('');
  const [gitRemote, setGitRemote] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  // Validation errors
  const [nameError, setNameError] = useState<string | null>(null);
  const [pathError, setPathError] = useState<string | null>(null);

  const handleClose = () => {
    if (!isLoading) {
      setName('');
      setDescription('');
      setPath('');
      setGitRemote('');
      setNameError(null);
      setPathError(null);
      onClose();
    }
  };

  const validateName = (value: string): string | null => {
    if (!value.trim()) {
      return '项目名称不能为空';
    }
    if (value.length < 2) {
      return '项目名称至少需要 2 个字符';
    }
    if (value.length > 50) {
      return '项目名称不能超过 50 个字符';
    }
    return null;
  };

  const validatePath = (value: string): string | null => {
    if (!value.trim()) {
      return '项目路径不能为空';
    }
    // Simple path validation
    if (!value.startsWith('/') && !value.match(/^[A-Za-z]:\\/)) {
      return '请输入有效的绝对路径';
    }
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Validate
    const nameValidation = validateName(name);
    const pathValidation = validatePath(path);

    setNameError(nameValidation);
    setPathError(pathValidation);

    if (nameValidation || pathValidation) {
      toast.error('请修正表单错误后再提交');
      return;
    }

    setIsLoading(true);

    try {
      await onSubmit({
        name: name.trim(),
        description: description.trim(),
        path: path.trim(),
        gitRemote: gitRemote.trim(),
      });

      toast.success('项目创建成功！');
      handleClose();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : '创建项目失败';
      toast.error(message);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title="新建项目" size="md">
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Project Name */}
        <Input
          label="项目名称"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (nameError) setNameError(null);
          }}
          onBlur={() => setNameError(validateName(name))}
          error={nameError}
          placeholder="我的项目"
          disabled={isLoading}
          required
        />

        {/* Project Description */}
        <div>
          <label className="block text-sm font-medium text-white/80 mb-2">
            项目描述 <span className="text-white/40">(可选)</span>
          </label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full px-4 py-3 bg-white/[0.04] border border-white/[0.08] rounded-lg text-white placeholder:text-white/40 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
            placeholder="项目的简要描述..."
            rows={3}
            disabled={isLoading}
          />
        </div>

        {/* Project Path */}
        <div>
          <Input
            label="本地路径"
            value={path}
            onChange={(e) => {
              setPath(e.target.value);
              if (pathError) setPathError(null);
            }}
            onBlur={() => setPathError(validatePath(path))}
            error={pathError}
            placeholder="/path/to/project 或 C:\path\to\project"
            disabled={isLoading}
            required
          />
          <p className="mt-1.5 text-xs text-white/40">
            选择项目在本地文件系统的绝对路径
          </p>

          {/* Path Browse Button (Mock) */}
          <button
            type="button"
            onClick={() => {
              // Mock file browser
              const mockPath = '/Users/username/projects/my-project';
              setPath(mockPath);
              setPathError(null);
              toast.info('实际环境中将打开文件选择器');
            }}
            className="mt-2 flex items-center gap-2 text-sm text-blue-400 hover:text-blue-300 transition-colors"
            disabled={isLoading}
          >
            <FolderOpen className="w-4 h-4" />
            浏览文件夹
          </button>
        </div>

        {/* Git Remote URL */}
        <Input
          label={
            <>
              Git 仓库地址 <span className="text-white/40">(可选)</span>
            </>
          }
          value={gitRemote}
          onChange={(e) => setGitRemote(e.target.value)}
          placeholder="https://github.com/username/repo.git"
          disabled={isLoading}
        />

        {/* Actions */}
        <div className="flex items-center gap-3 pt-4">
          <Button
            type="button"
            variant="secondary"
            onClick={handleClose}
            disabled={isLoading}
            className="flex-1"
          >
            取消
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={isLoading}
            className="flex-1"
          >
            {isLoading ? '创建中...' : '创建项目'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
