import { useState, useEffect, useRef, KeyboardEvent } from 'react';
import { FileText, Folder, Code, File as FileIcon } from 'lucide-react';

interface FileItem {
  path: string;
  type: 'file' | 'folder';
  extension?: string;
}

interface MentionAutocompleteProps {
  query: string;
  onSelect: (filePath: string) => void;
  onClose: () => void;
}

// Mock file tree data
const MOCK_FILES: FileItem[] = [
  { path: 'src/app/App.tsx', type: 'file', extension: 'tsx' },
  { path: 'src/app/components/Button.tsx', type: 'file', extension: 'tsx' },
  { path: 'src/app/components/Input.tsx', type: 'file', extension: 'tsx' },
  { path: 'src/app/pages/LoginPage.tsx', type: 'file', extension: 'tsx' },
  { path: 'src/app/pages/WorkspacePage.tsx', type: 'file', extension: 'tsx' },
  { path: 'src/styles/index.css', type: 'file', extension: 'css' },
  { path: 'src/utils/helpers.ts', type: 'file', extension: 'ts' },
  { path: 'package.json', type: 'file', extension: 'json' },
  { path: 'README.md', type: 'file', extension: 'md' },
  { path: 'tsconfig.json', type: 'file', extension: 'json' },
];

const getFileIcon = (extension?: string) => {
  if (!extension) return <FileIcon className="w-4 h-4" />;

  const iconMap: Record<string, JSX.Element> = {
    tsx: <Code className="w-4 h-4 text-blue-400" />,
    ts: <Code className="w-4 h-4 text-blue-400" />,
    jsx: <Code className="w-4 h-4 text-blue-400" />,
    js: <Code className="w-4 h-4 text-yellow-400" />,
    css: <FileText className="w-4 h-4 text-purple-400" />,
    json: <FileText className="w-4 h-4 text-green-400" />,
    md: <FileText className="w-4 h-4 text-white/60" />,
  };

  return iconMap[extension] || <FileIcon className="w-4 h-4 text-white/60" />;
};

const highlightMatch = (text: string, query: string) => {
  if (!query) return text;

  const index = text.toLowerCase().indexOf(query.toLowerCase());
  if (index === -1) return text;

  return (
    <>
      {text.slice(0, index)}
      <span className="bg-blue-500/30 text-blue-400">
        {text.slice(index, index + query.length)}
      </span>
      {text.slice(index + query.length)}
    </>
  );
};

export function MentionAutocomplete({
  query,
  onSelect,
  onClose,
}: MentionAutocompleteProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  // Filter files based on query
  const filteredFiles = MOCK_FILES.filter((file) =>
    file.path.toLowerCase().includes(query.toLowerCase())
  ).slice(0, 10); // Max 10 results

  // Reset selection when query changes
  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  // Handle keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: globalThis.KeyboardEvent) => {
      if (filteredFiles.length === 0) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) =>
          prev < filteredFiles.length - 1 ? prev + 1 : prev
        );
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev > 0 ? prev - 1 : prev));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (filteredFiles[selectedIndex]) {
          onSelect(filteredFiles[selectedIndex].path);
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [filteredFiles, selectedIndex, onSelect, onClose]);

  // Click outside to close
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        onClose();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [onClose]);

  if (filteredFiles.length === 0) {
    return (
      <div
        ref={containerRef}
        className="bg-[#1e1e1e] border border-white/[0.08] rounded-lg shadow-xl p-3"
      >
        <p className="text-sm text-white/40 text-center">没有找到匹配的文件</p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="bg-[#1e1e1e] border border-white/[0.08] rounded-lg shadow-xl py-1 max-h-[300px] overflow-y-auto"
    >
      {filteredFiles.map((file, index) => (
        <button
          key={file.path}
          onClick={() => onSelect(file.path)}
          className={`w-full px-3 py-2 text-left flex items-center gap-2 transition-colors ${
            index === selectedIndex
              ? 'bg-blue-500/20 text-white'
              : 'hover:bg-white/[0.04] text-white/80'
          }`}
        >
          {/* File Icon */}
          {getFileIcon(file.extension)}

          {/* File Path with Highlighted Match */}
          <span className="text-sm flex-1 truncate">
            {highlightMatch(file.path, query)}
          </span>

          {/* Extension Badge */}
          {file.extension && (
            <span className="text-xs text-white/40 uppercase">
              {file.extension}
            </span>
          )}
        </button>
      ))}

      {/* Navigation Hint */}
      <div className="px-3 py-2 border-t border-white/[0.08] mt-1">
        <p className="text-xs text-white/40 text-center">
          ↑↓ 选择 · Enter 确认 · Esc 关闭
        </p>
      </div>
    </div>
  );
}
