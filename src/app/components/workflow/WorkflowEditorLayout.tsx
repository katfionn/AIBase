import { useState } from 'react';
import { ChevronLeft, ChevronRight, Play, Save, Download, Upload, Undo, Redo, Settings as SettingsIcon } from 'lucide-react';
import { Button } from '../ui/Button';

interface WorkflowEditorLayoutProps {
  workflowName?: string;
  onWorkflowNameChange?: (name: string) => void;
  nodePanel: React.ReactNode;
  canvas: React.ReactNode;
  configPanel: React.ReactNode;
  historyContent?: React.ReactNode;
  onSave?: () => void;
  onRun?: () => void;
  onExport?: () => void;
  onImport?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onOpenSettings?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
}

export function WorkflowEditorLayout({
  workflowName = '未命名工作流',
  onWorkflowNameChange,
  nodePanel,
  canvas,
  configPanel,
  historyContent,
  onSave,
  onRun,
  onExport,
  onImport,
  onUndo,
  onRedo,
  onOpenSettings,
  canUndo = false,
  canRedo = false,
}: WorkflowEditorLayoutProps) {
  const [isLeftPanelOpen, setIsLeftPanelOpen] = useState(true);
  const [isRightPanelOpen, setIsRightPanelOpen] = useState(true);
  const [isHistoryDrawerOpen, setIsHistoryDrawerOpen] = useState(false);
  const [isEditingName, setIsEditingName] = useState(false);
  const [localName, setLocalName] = useState(workflowName);

  const handleNameSubmit = () => {
    setIsEditingName(false);
    if (localName.trim() && localName !== workflowName) {
      onWorkflowNameChange?.(localName.trim());
    } else {
      setLocalName(workflowName);
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#0a0a0a]">
      {/* Top Toolbar */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.08] bg-[#0a0a0a]">
        <div className="flex items-center gap-2">
          {/* Left Panel Toggle */}
          <button
            onClick={() => setIsLeftPanelOpen(!isLeftPanelOpen)}
            className="p-2 rounded-lg hover:bg-white/[0.04] text-white/60 hover:text-white transition-colors"
            aria-label={isLeftPanelOpen ? '收起节点面板' : '展开节点面板'}
          >
            {isLeftPanelOpen ? (
              <ChevronLeft className="w-4 h-4" />
            ) : (
              <ChevronRight className="w-4 h-4" />
            )}
          </button>

          {/* Undo/Redo */}
          <div className="flex items-center gap-1 ml-2">
            <button
              onClick={onUndo}
              disabled={!canUndo}
              className="p-2 rounded-lg hover:bg-white/[0.04] text-white/60 hover:text-white transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
              aria-label="撤销"
            >
              <Undo className="w-4 h-4" />
            </button>
            <button
              onClick={onRedo}
              disabled={!canRedo}
              className="p-2 rounded-lg hover:bg-white/[0.04] text-white/60 hover:text-white transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
              aria-label="重做"
            >
              <Redo className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Center: Workflow Name + Actions */}
        <div className="flex items-center gap-3">
          {/* Workflow Name */}
          {isEditingName ? (
            <input
              type="text"
              value={localName}
              onChange={(e) => setLocalName(e.target.value)}
              onBlur={handleNameSubmit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleNameSubmit();
                if (e.key === 'Escape') {
                  setLocalName(workflowName);
                  setIsEditingName(false);
                }
              }}
              autoFocus
              className="px-3 py-1.5 bg-white/[0.04] border border-blue-500 rounded-lg text-sm text-white outline-none min-w-[200px]"
            />
          ) : (
            <button
              onClick={() => setIsEditingName(true)}
              className="px-3 py-1.5 hover:bg-white/[0.04] rounded-lg text-sm text-white transition-colors"
            >
              {workflowName}
            </button>
          )}

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              onClick={onSave}
              className="flex items-center gap-2"
            >
              <Save className="w-4 h-4" />
              保存
            </Button>
            <Button
              variant="primary"
              onClick={onRun}
              className="flex items-center gap-2"
            >
              <Play className="w-4 h-4" />
              运行工作流
            </Button>
          </div>
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-2">
          <button
            onClick={onImport}
            className="p-2 rounded-lg hover:bg-white/[0.04] text-white/60 hover:text-white transition-colors"
            aria-label="导入"
          >
            <Upload className="w-4 h-4" />
          </button>
          <button
            onClick={onExport}
            className="p-2 rounded-lg hover:bg-white/[0.04] text-white/60 hover:text-white transition-colors"
            aria-label="导出"
          >
            <Download className="w-4 h-4" />
          </button>
          <button
            onClick={onOpenSettings}
            className="p-2 rounded-lg hover:bg-white/[0.04] text-white/60 hover:text-white transition-colors"
            aria-label="工作流设置"
          >
            <SettingsIcon className="w-4 h-4" />
          </button>

          {/* Right Panel Toggle */}
          <button
            onClick={() => setIsRightPanelOpen(!isRightPanelOpen)}
            className="p-2 rounded-lg hover:bg-white/[0.04] text-white/60 hover:text-white transition-colors ml-2"
            aria-label={isRightPanelOpen ? '收起配置面板' : '展开配置面板'}
          >
            {isRightPanelOpen ? (
              <ChevronRight className="w-4 h-4" />
            ) : (
              <ChevronLeft className="w-4 h-4" />
            )}
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left Panel - Node Panel */}
        <div
          className={`transition-all duration-300 ease-in-out ${
            isLeftPanelOpen ? 'w-80' : 'w-0'
          } flex-shrink-0 overflow-hidden border-r border-white/[0.08]`}
        >
          {nodePanel}
        </div>

        {/* Center - Canvas */}
        <div className="flex-1 min-w-0 relative">
          {canvas}
        </div>

        {/* Right Panel - Config Panel */}
        <div
          className={`transition-all duration-300 ease-in-out ${
            isRightPanelOpen ? 'w-80' : 'w-0'
          } flex-shrink-0 overflow-hidden border-l border-white/[0.08]`}
        >
          {configPanel}
        </div>
      </div>

      {/* Bottom Drawer - Execution History */}
      <div
        className={`transition-all duration-300 ease-in-out border-t border-white/[0.08] bg-[#0a0a0a] ${
          isHistoryDrawerOpen ? 'h-64' : 'h-10'
        }`}
      >
        <button
          onClick={() => setIsHistoryDrawerOpen(!isHistoryDrawerOpen)}
          className="w-full px-4 py-2 flex items-center justify-between hover:bg-white/[0.04] transition-colors"
        >
          <span className="text-sm text-white/60">执行历史</span>
          <ChevronRight
            className={`w-4 h-4 text-white/40 transition-transform ${
              isHistoryDrawerOpen ? 'rotate-90' : '-rotate-90'
            }`}
          />
        </button>
        {isHistoryDrawerOpen && (
          <div className="overflow-y-auto" style={{ height: 'calc(100% - 40px)' }}>
            {historyContent}
          </div>
        )}
      </div>
    </div>
  );
}
