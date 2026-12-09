import { useState } from 'react';
import { ChevronRight, ChevronDown, File, Folder, FolderOpen } from 'lucide-react';

interface FileNode {
  name: string;
  type: 'file' | 'directory';
  children?: FileNode[];
  size?: string;
}

interface FileTreeViewerProps {
  projectPath: string;
}

// Mock file tree data
const mockFileTree: FileNode[] = [
  {
    name: 'src',
    type: 'directory',
    children: [
      {
        name: 'components',
        type: 'directory',
        children: [
          { name: 'App.tsx', type: 'file', size: '2.4 KB' },
          { name: 'Header.tsx', type: 'file', size: '1.2 KB' },
        ],
      },
      {
        name: 'utils',
        type: 'directory',
        children: [
          { name: 'helpers.ts', type: 'file', size: '856 B' },
        ],
      },
      { name: 'index.tsx', type: 'file', size: '512 B' },
    ],
  },
  {
    name: 'public',
    type: 'directory',
    children: [
      { name: 'index.html', type: 'file', size: '1.5 KB' },
      { name: 'favicon.ico', type: 'file', size: '4.2 KB' },
    ],
  },
  { name: 'package.json', type: 'file', size: '1.8 KB' },
  { name: 'tsconfig.json', type: 'file', size: '658 B' },
  { name: 'README.md', type: 'file', size: '2.1 KB' },
];

function TreeNode({ node, depth = 0 }: { node: FileNode; depth?: number }) {
  const [isExpanded, setIsExpanded] = useState(depth < 2);

  const hasChildren = node.type === 'directory' && node.children && node.children.length > 0;

  return (
    <div>
      <div
        className={`flex items-center gap-2 py-1.5 px-2 rounded hover:bg-white/[0.04] cursor-pointer group ${
          depth > 0 ? 'ml-' + (depth * 4) : ''
        }`}
        style={{ paddingLeft: `${depth * 16 + 8}px` }}
        onClick={() => hasChildren && setIsExpanded(!isExpanded)}
      >
        {/* Expand/Collapse Icon */}
        {hasChildren && (
          <div className="w-4 h-4 flex items-center justify-center text-white/60">
            {isExpanded ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronRight className="w-4 h-4" />
            )}
          </div>
        )}
        {!hasChildren && <div className="w-4" />}

        {/* File/Folder Icon */}
        {node.type === 'directory' ? (
          isExpanded ? (
            <FolderOpen className="w-4 h-4 text-blue-400 flex-shrink-0" />
          ) : (
            <Folder className="w-4 h-4 text-blue-400 flex-shrink-0" />
          )
        ) : (
          <File className="w-4 h-4 text-white/40 flex-shrink-0" />
        )}

        {/* Name */}
        <span className="text-sm text-white/80 group-hover:text-white flex-1 truncate">
          {node.name}
        </span>

        {/* Size (for files) */}
        {node.type === 'file' && node.size && (
          <span className="text-xs text-white/40">{node.size}</span>
        )}
      </div>

      {/* Children */}
      {hasChildren && isExpanded && (
        <div>
          {node.children!.map((child, index) => (
            <TreeNode key={`${child.name}-${index}`} node={child} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

export function FileTreeViewer({ projectPath }: FileTreeViewerProps) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-medium text-white/80">项目文件</h3>
        <span className="text-xs text-white/40">{projectPath}</span>
      </div>

      <div className="bg-white/[0.02] border border-white/[0.08] rounded-lg p-2 max-h-96 overflow-y-auto">
        {mockFileTree.map((node, index) => (
          <TreeNode key={`${node.name}-${index}`} node={node} />
        ))}
      </div>
    </div>
  );
}
