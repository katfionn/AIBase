import { FolderOpen, MoreVertical, Edit2, Trash2, Circle } from 'lucide-react';
import { useState } from 'react';

interface Project {
  id: string;
  name: string;
  path: string;
  agentCount: number;
  runningAgentCount: number;
  lastAccessed: string;
  gitRemote?: string;
}

interface ProjectCardProps {
  project: Project;
  onClick: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

export function ProjectCard({ project, onClick, onEdit, onDelete }: ProjectCardProps) {
  const [showMenu, setShowMenu] = useState(false);

  return (
    <div
      className="p-6 bg-white/[0.04] border border-white/[0.08] rounded-xl hover:bg-white/[0.06] hover:border-white/[0.12] transition-all cursor-pointer group relative"
      onClick={onClick}
    >
      <div className="flex items-start gap-4">
        {/* Icon */}
        <div className="w-12 h-12 rounded-lg bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center flex-shrink-0">
          <FolderOpen className="w-6 h-6 text-white" />
        </div>

        {/* Info */}
        <div className="flex-1 min-w-0">
          <h3 className="text-lg font-medium text-white mb-1 truncate">
            {project.name}
          </h3>
          <p className="text-sm text-white/60 mb-2 truncate" title={project.path}>
            {project.path}
          </p>
          <div className="flex items-center gap-3 text-xs text-white/60">
            <span>{project.agentCount} 个 Agent</span>
            {project.runningAgentCount > 0 && (
              <>
                <span>·</span>
                <div className="flex items-center gap-1">
                  <Circle className="w-2 h-2 fill-green-500 text-green-500" />
                  <span className="text-green-400">{project.runningAgentCount} 运行中</span>
                </div>
              </>
            )}
            <span>·</span>
            <span>{project.lastAccessed}</span>
          </div>
        </div>

        {/* Actions */}
        <div className="relative">
          <button
            onClick={(e) => {
              e.stopPropagation();
              setShowMenu(!showMenu);
            }}
            className="p-2 rounded-lg text-white/60 hover:text-white hover:bg-white/[0.08] opacity-0 group-hover:opacity-100 transition-all"
          >
            <MoreVertical className="w-5 h-5" />
          </button>

          {/* Dropdown Menu */}
          {showMenu && (
            <>
              {/* Backdrop */}
              <div
                className="fixed inset-0 z-10"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowMenu(false);
                }}
              />

              {/* Menu */}
              <div className="absolute right-0 top-full mt-1 w-40 bg-[#1e1e1e] border border-white/[0.08] rounded-lg shadow-xl z-20 py-1">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowMenu(false);
                    onEdit();
                  }}
                  className="w-full px-4 py-2 text-left text-sm text-white hover:bg-white/[0.08] transition-colors flex items-center gap-2"
                >
                  <Edit2 className="w-4 h-4" />
                  编辑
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
  );
}
