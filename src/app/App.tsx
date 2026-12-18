import React, { useEffect, useMemo, useState } from 'react';
import { Toaster } from 'sonner';
import {
  Briefcase,
  LayoutGrid,
  Sparkles,
  Cpu,
  Settings,
  ChevronDown,
  ChevronRight,
  PanelLeftClose,
  PanelLeftOpen,
  X,
  LogOut,
  Server,
  FileText,
  Image as ImageIcon,
  Volume2,
  Video,
  Bookmark,
  ListChecks,
  Boxes,
  ShieldCheck,
  Database,
  BookOpen,
  Layers,
  BarChart3,
  HardDrive,
  Flame,
  Rocket,
  ClipboardCheck,
  FolderSync,
  ExternalLink,
} from 'lucide-react';
import { PlatformProvider, usePlatform } from './store/platformStore';
import { AuthGateModal } from './components/platform/AuthGateModal';
import { BusinessManagementView } from './views/BusinessManagementView';
import { AppManagementView } from './views/AppManagementView';
import { TaskManagementView } from './views/TaskManagementView';
import { AICapabilityCategoryView, PresetManagementView } from './views/AICapabilityCenterView';
import { GuardrailRulesView } from './views/GuardrailRulesView';
import { KnowledgeBaseView } from './views/KnowledgeBaseView';
import { DatasetManagementView } from './views/DatasetManagementView';
import { AnalyticsReportView } from './views/AnalyticsReportView';
import { ModelManagementView } from './views/ModelManagementView';
import { ComputeNodesPanel } from './components/models/ComputeNodesPanel';
import { ModelTrainingPanel } from './components/models/ModelTrainingPanel';
import { ModelDeploymentsPanel, type DeploymentPrefill } from './components/models/ModelDeploymentsPanel';
import { ModelEvaluationPanel } from './components/models/ModelEvaluationPanel';
import { SystemSettingsView } from './views/SystemSettingsView';

type RouteId =
  | 'business'
  | 'app-list'
  | 'task-list'
  | 'ai-text'
  | 'ai-img'
  | 'ai-audio'
  | 'ai-video'
  | 'ai-presets'
  | 'ai-rules'
  | 'data-kb'
  | 'data-ds'
  | 'model-registry'
  | 'model-nodes'
  | 'model-training'
  | 'model-deployments'
  | 'model-evaluations'
  | 'analytics';

interface WorkspaceTab {
  id: RouteId;
  title: string;
}

const ROUTE_META: Record<RouteId, { title: string; breadcrumb: string[] }> = {
  business: { title: '业务管理', breadcrumb: ['业务管理'] },
  'app-list': { title: '应用列表', breadcrumb: ['应用管理', '应用列表'] },
  'task-list': { title: '任务管理', breadcrumb: ['应用管理', '任务管理'] },
  'ai-text': { title: '文本管理', breadcrumb: ['AI 能力中心', '文本管理'] },
  'ai-img': { title: '生图管理', breadcrumb: ['AI 能力中心', '生图管理'] },
  'ai-audio': { title: '音频管理', breadcrumb: ['AI 能力中心', '音频管理'] },
  'ai-video': { title: '视频管理', breadcrumb: ['AI 能力中心', '视频管理'] },
  'ai-presets': { title: '预设管理', breadcrumb: ['AI 能力中心', '资产管理', '预设管理'] },
  'ai-rules': { title: '规则管理', breadcrumb: ['AI 能力中心', '规则管理'] },
  'data-kb': { title: '知识库', breadcrumb: ['数据管理', '知识库'] },
  'data-ds': { title: '数据集', breadcrumb: ['数据管理', '数据集'] },
  'model-registry': { title: '模型与渠道', breadcrumb: ['模型管理', '模型与渠道'] },
  'model-nodes': { title: '算力节点', breadcrumb: ['模型管理', '算力节点'] },
  'model-training': { title: '模型训练', breadcrumb: ['模型管理', '模型训练'] },
  'model-deployments': { title: '模型部署', breadcrumb: ['模型管理', '模型部署'] },
  'model-evaluations': { title: '模型评测', breadcrumb: ['模型管理', '模型评测'] },
  analytics: { title: '数据报表', breadcrumb: ['数据报表'] },
};

function WorkspaceShell() {
  const { loading, runtimeMode, hasDemoBundle, localDirStatus, currentUser, logout, pendingEvalLaunch } = usePlatform();

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    apps: true,
    ai: true,
    assets: true,
    data: true,
    models: true,
  });

  const [tabs, setTabs] = useState<WorkspaceTab[]>([
    { id: 'app-list', title: ROUTE_META['app-list'].title },
  ]);
  const [activeRoute, setActiveRoute] = useState<RouteId>('app-list');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialSection, setSettingsInitialSection] = useState<'hub' | 'storage'>('hub');
  const [deployPrefill, setDeployPrefill] = useState<DeploymentPrefill | null>(null);

  const openRoute = (route: RouteId) => {
    setSettingsOpen(false);
    setActiveRoute(route);
    setTabs((prev) => {
      if (prev.some((t) => t.id === route)) return prev;
      return [...prev, { id: route, title: ROUTE_META[route].title }];
    });
  };

  useEffect(() => {
    if (!pendingEvalLaunch || !currentUser) return;
    setSettingsOpen(false);
    setExpandedGroups((prev) => ({ ...prev, models: true }));
    setActiveRoute('model-evaluations');
    setTabs((prev) => {
      if (prev.some((t) => t.id === 'model-evaluations')) return prev;
      return [...prev, { id: 'model-evaluations', title: ROUTE_META['model-evaluations'].title }];
    });
  }, [pendingEvalLaunch, currentUser]);

  const closeTab = (e: React.MouseEvent, route: RouteId) => {
    e.stopPropagation();
    setTabs((prev) => {
      if (prev.length <= 1) return prev;
      const idx = prev.findIndex((t) => t.id === route);
      const next = prev.filter((t) => t.id !== route);
      if (activeRoute === route) {
        const fallback = next[Math.max(0, idx - 1)] || next[0];
        setActiveRoute(fallback.id);
      }
      return next;
    });
  };

  const toggleGroup = (key: string) => {
    setExpandedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const activeBreadcrumb = useMemo(
    () => (settingsOpen ? ['系统设置'] : ROUTE_META[activeRoute].breadcrumb),
    [settingsOpen, activeRoute]
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] flex items-center justify-center text-sm text-[#4B5563]">
        正在加载 AIbase 统筹平台数据...
      </div>
    );
  }

  if (!currentUser) {
    return <AuthGateModal onSuccess={() => setActiveRoute('app-list')} />;
  }

  const renderMainContent = () => {
    if (settingsOpen) {
      return (
        <SystemSettingsView
          initialSection={settingsInitialSection}
          onClose={() => setSettingsOpen(false)}
        />
      );
    }
    switch (activeRoute) {
      case 'business':
        return <BusinessManagementView />;
      case 'app-list':
        return <AppManagementView />;
      case 'task-list':
        return <TaskManagementView />;
      case 'ai-text':
        return <AICapabilityCategoryView category="text" />;
      case 'ai-img':
        return <AICapabilityCategoryView category="img" />;
      case 'ai-audio':
        return <AICapabilityCategoryView category="audio" />;
      case 'ai-video':
        return <AICapabilityCategoryView category="video" />;
      case 'ai-presets':
        return <PresetManagementView />;
      case 'ai-rules':
        return <GuardrailRulesView />;
      case 'data-kb':
        return <KnowledgeBaseView />;
      case 'data-ds':
        return <DatasetManagementView />;
      case 'model-registry':
        return <ModelManagementView />;
      case 'model-nodes':
        return (
          <ComputeNodesPanel
            onQuickDeployFromNode={(payload) => {
              setDeployPrefill(payload);
              openRoute('model-deployments');
            }}
          />
        );
      case 'model-training':
        return (
          <ModelTrainingPanel
            onJumpToDeploy={(modelId, jobId) => {
              setDeployPrefill({ modelId, jobId });
              openRoute('model-deployments');
            }}
          />
        );
      case 'model-deployments':
        return (
          <ModelDeploymentsPanel
            prefill={deployPrefill}
            onConsumePrefill={() => setDeployPrefill(null)}
            onGoToNodes={() => openRoute('model-nodes')}
          />
        );
      case 'model-evaluations':
        return <ModelEvaluationPanel />;
      case 'analytics':
        return <AnalyticsReportView />;
      default:
        return <AppManagementView />;
    }
  };

  const navItemClass = (id: RouteId, indent = 0) => {
    const active = !settingsOpen && activeRoute === id;
    const pad = indent === 0 ? 'pl-3' : indent === 1 ? 'pl-8' : 'pl-11';
    return `w-full flex items-center gap-2.5 ${pad} pr-3 py-2 rounded-md text-[13px] transition-colors cursor-pointer ${
      active
        ? 'bg-[#EFF6FF] text-[#2563EB] font-medium'
        : 'text-[#374151] hover:bg-[#F3F4F6] hover:text-[#111827]'
    }`;
  };

  return (
    <div className="h-screen flex bg-[#F7F8FA] text-[#111827] overflow-hidden">
      {/* 左侧多级手风琴树状菜单（浅色专业表面） */}
      <aside
        className={`${
          sidebarOpen ? 'w-60' : 'w-0'
        } transition-all duration-200 bg-white border-r border-[#E5E7EB] flex flex-col shrink-0 overflow-hidden`}
      >
        <div className="h-14 px-4 border-b border-[#E5E7EB] flex items-center gap-2.5 shrink-0">
          <div className="w-7 h-7 rounded-md bg-[#2563EB] text-white font-bold text-sm flex items-center justify-center">
            A
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-[#111827] tracking-tight truncate">AIbase</div>
            <div className="text-[11px] text-[#6B7280] truncate">AI 能力统筹平台</div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1 select-none">
          {/* 一级：业务管理 */}
          <button type="button" onClick={() => openRoute('business')} className={navItemClass('business', 0)}>
            <Briefcase className="w-4 h-4 shrink-0" />
            <span>业务管理</span>
          </button>

          {/* 一级折叠组：应用管理 */}
          <div>
            <button
              type="button"
              onClick={() => toggleGroup('apps')}
              className="w-full flex items-center justify-between px-3 py-2 rounded-md text-[13px] font-medium text-[#374151] hover:bg-[#F3F4F6] cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <LayoutGrid className="w-4 h-4 text-[#6B7280]" />
                <span>应用管理</span>
              </span>
              {expandedGroups.apps ? (
                <ChevronDown className="w-3.5 h-3.5 text-[#9CA3AF]" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[#9CA3AF]" />
              )}
            </button>
            {expandedGroups.apps && (
              <div className="mt-0.5 space-y-0.5">
                <button type="button" onClick={() => openRoute('app-list')} className={navItemClass('app-list', 1)}>
                  <Boxes className="w-3.5 h-3.5 shrink-0" />
                  <span>应用列表</span>
                </button>
                <button type="button" onClick={() => openRoute('task-list')} className={navItemClass('task-list', 1)}>
                  <ListChecks className="w-3.5 h-3.5 shrink-0" />
                  <span>任务管理</span>
                </button>
              </div>
            )}
          </div>

          {/* 一级折叠组：AI能力中心 */}
          <div>
            <button
              type="button"
              onClick={() => toggleGroup('ai')}
              className="w-full flex items-center justify-between px-3 py-2 rounded-md text-[13px] font-medium text-[#374151] hover:bg-[#F3F4F6] cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <Sparkles className="w-4 h-4 text-[#6B7280]" />
                <span>AI 能力中心</span>
              </span>
              {expandedGroups.ai ? (
                <ChevronDown className="w-3.5 h-3.5 text-[#9CA3AF]" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[#9CA3AF]" />
              )}
            </button>
            {expandedGroups.ai && (
              <div className="mt-0.5 space-y-0.5">
                <button type="button" onClick={() => openRoute('ai-text')} className={navItemClass('ai-text', 1)}>
                  <FileText className="w-3.5 h-3.5 shrink-0" />
                  <span>文本管理</span>
                </button>
                <button type="button" onClick={() => openRoute('ai-img')} className={navItemClass('ai-img', 1)}>
                  <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                  <span>生图管理</span>
                </button>
                <button type="button" onClick={() => openRoute('ai-audio')} className={navItemClass('ai-audio', 1)}>
                  <Volume2 className="w-3.5 h-3.5 shrink-0" />
                  <span>音频管理</span>
                </button>
                <button type="button" onClick={() => openRoute('ai-video')} className={navItemClass('ai-video', 1)}>
                  <Video className="w-3.5 h-3.5 shrink-0" />
                  <span>视频管理</span>
                </button>

                {/* 二级折叠：资产管理 */}
                <div>
                  <button
                    type="button"
                    onClick={() => toggleGroup('assets')}
                    className="w-full flex items-center justify-between pl-8 pr-3 py-1.5 rounded-md text-[12px] text-[#4B5563] hover:bg-[#F3F4F6] cursor-pointer"
                  >
                    <span>资产管理</span>
                    {expandedGroups.assets ? (
                      <ChevronDown className="w-3 h-3 text-[#9CA3AF]" />
                    ) : (
                      <ChevronRight className="w-3 h-3 text-[#9CA3AF]" />
                    )}
                  </button>
                  {expandedGroups.assets && (
                    <div className="mt-0.5">
                      <button
                        type="button"
                        onClick={() => openRoute('ai-presets')}
                        className={navItemClass('ai-presets', 2)}
                      >
                        <Bookmark className="w-3.5 h-3.5 shrink-0" />
                        <span>预设管理</span>
                      </button>
                    </div>
                  )}
                </div>

                <button type="button" onClick={() => openRoute('ai-rules')} className={navItemClass('ai-rules', 1)}>
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>规则管理</span>
                </button>
              </div>
            )}
          </div>

          {/* 一级折叠组：数据管理 */}
          <div>
            <button
              type="button"
              onClick={() => toggleGroup('data')}
              className="w-full flex items-center justify-between px-3 py-2 rounded-md text-[13px] font-medium text-[#374151] hover:bg-[#F3F4F6] cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <Database className="w-4 h-4 text-[#6B7280]" />
                <span>数据管理</span>
              </span>
              {expandedGroups.data ? (
                <ChevronDown className="w-3.5 h-3.5 text-[#9CA3AF]" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[#9CA3AF]" />
              )}
            </button>
            {expandedGroups.data && (
              <div className="mt-0.5 space-y-0.5">
                <button type="button" onClick={() => openRoute('data-kb')} className={navItemClass('data-kb', 1)}>
                  <BookOpen className="w-3.5 h-3.5 shrink-0" />
                  <span>知识库</span>
                </button>
                <button type="button" onClick={() => openRoute('data-ds')} className={navItemClass('data-ds', 1)}>
                  <Layers className="w-3.5 h-3.5 shrink-0" />
                  <span>数据集</span>
                </button>
              </div>
            )}
          </div>

          {/* 一级折叠组：模型管理 */}
          <div>
            <button
              type="button"
              onClick={() => toggleGroup('models')}
              className="w-full flex items-center justify-between px-3 py-2 rounded-md text-[13px] font-medium text-[#374151] hover:bg-[#F3F4F6] cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <Cpu className="w-4 h-4 text-[#6B7280]" />
                <span>模型管理</span>
              </span>
              {expandedGroups.models ? (
                <ChevronDown className="w-3.5 h-3.5 text-[#9CA3AF]" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[#9CA3AF]" />
              )}
            </button>
            {expandedGroups.models && (
              <div className="mt-0.5 space-y-0.5">
                <button type="button" onClick={() => openRoute('model-registry')} className={navItemClass('model-registry', 1)}>
                  <Server className="w-3.5 h-3.5 shrink-0" />
                  <span>模型与渠道</span>
                </button>
                <button type="button" onClick={() => openRoute('model-nodes')} className={navItemClass('model-nodes', 1)}>
                  <HardDrive className="w-3.5 h-3.5 shrink-0" />
                  <span>算力节点</span>
                </button>
                <button type="button" onClick={() => openRoute('model-training')} className={navItemClass('model-training', 1)}>
                  <Flame className="w-3.5 h-3.5 shrink-0" />
                  <span>模型训练</span>
                </button>
                <button type="button" onClick={() => openRoute('model-deployments')} className={navItemClass('model-deployments', 1)}>
                  <Rocket className="w-3.5 h-3.5 shrink-0" />
                  <span>模型部署</span>
                </button>
                <button type="button" onClick={() => openRoute('model-evaluations')} className={navItemClass('model-evaluations', 1)}>
                  <ClipboardCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>模型评测</span>
                </button>
              </div>
            )}
          </div>

          {/* 一级：数据报表 */}
          <button type="button" onClick={() => openRoute('analytics')} className={navItemClass('analytics', 0)}>
            <BarChart3 className="w-4 h-4 shrink-0" />
            <span>数据报表</span>
          </button>
        </nav>

        {/* 侧栏底部快捷系统设置入口 */}
        <div className="p-2.5 border-t border-[#E5E7EB]">
          <button
            type="button"
            onClick={() => {
              setSettingsInitialSection('hub');
              setSettingsOpen(true);
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-[13px] cursor-pointer transition-colors ${
              settingsOpen
                ? 'bg-[#EFF6FF] text-[#2563EB] font-medium'
                : 'text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827]'
            }`}
          >
            <Settings className="w-4 h-4" />
            <span>系统设置</span>
          </button>
        </div>
      </aside>

      {/* 右侧主框架 */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* 顶部全局状态栏 */}
        <header className="h-14 bg-white border-b border-[#E5E7EB] px-4 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              className="p-1.5 text-[#4B5563] hover:bg-[#F3F4F6] rounded cursor-pointer"
              title={sidebarOpen ? '收起侧栏' : '展开侧栏'}
            >
              {sidebarOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
            </button>

            <div className="flex items-center gap-1.5 text-xs text-[#6B7280] truncate">
              {activeBreadcrumb.map((seg, i) => (
                <React.Fragment key={seg}>
                  {i > 0 && <span className="text-[#D1D5DB]">/</span>}
                  <span className={i === activeBreadcrumb.length - 1 ? 'text-[#111827] font-medium' : ''}>{seg}</span>
                </React.Fragment>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {runtimeMode === 'demo' && (
              <button
                type="button"
                onClick={() => {
                  setSettingsInitialSection('storage');
                  setSettingsOpen(true);
                }}
                title="管理 Demo 本地数据目录与快照"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100/70 transition-colors cursor-pointer"
              >
                <FolderSync className="w-3.5 h-3.5" />
                <span>
                  Demo · {localDirStatus.bound && localDirStatus.dirName ? localDirStatus.dirName : '本地数据'}
                </span>
              </button>
            )}

            {runtimeMode === 'production' && hasDemoBundle && (
              <a
                href="./demo/"
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-slate-600 hover:text-blue-600 border border-slate-200 rounded hover:bg-slate-50 transition-colors"
              >
                <span>独立 Demo</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}

            <button
              type="button"
              onClick={() => {
                setSettingsInitialSection('hub');
                setSettingsOpen(true);
              }}
              title="系统设置"
              className={`p-1.5 rounded transition-colors cursor-pointer ${
                settingsOpen
                  ? 'bg-[#EFF6FF] text-[#2563EB]'
                  : 'text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827]'
              }`}
            >
              <Settings className="w-4 h-4" />
            </button>

            <div className="h-4 w-px bg-[#E5E7EB]" />

            <div className="flex items-center gap-2 text-xs">
              <div className="w-7 h-7 rounded-full bg-[#EFF6FF] border border-[#BFDBFE] text-[#2563EB] font-semibold flex items-center justify-center">
                {currentUser.name.slice(0, 1)}
              </div>
              <div className="hidden md:block leading-tight">
                <div className="font-medium text-[#111827]">{currentUser.name}</div>
                <div className="text-[11px] text-[#6B7280]">{currentUser.email}</div>
              </div>
            </div>

            <button
              type="button"
              onClick={logout}
              title="切换账号"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-[#4B5563] hover:text-[#111827] border border-[#E5E7EB] rounded hover:bg-[#F9FAFB] cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">切换账号</span>
            </button>
          </div>
        </header>

        {/* 多 Tab 工作区标签页栏 */}
        {!settingsOpen && (
          <div className="bg-[#F9FAFB] border-b border-[#E5E7EB] px-4 flex items-center gap-1 overflow-x-auto shrink-0">
            {tabs.map((tab) => {
              const active = activeRoute === tab.id;
              return (
                <div
                  key={tab.id}
                  onClick={() => setActiveRoute(tab.id)}
                  className={`group relative flex items-center gap-2 px-3.5 py-2 text-xs font-medium cursor-pointer border-x border-transparent transition-colors shrink-0 ${
                    active
                      ? 'bg-white text-[#2563EB] border-[#E5E7EB] -mb-px'
                      : 'text-[#4B5563] hover:text-[#111827] hover:bg-[#F3F4F6]/70'
                  }`}
                >
                  {active && <span className="absolute top-0 left-0 right-0 h-0.5 bg-[#2563EB]" />}
                  <span>{tab.title}</span>
                  {tabs.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => closeTab(e, tab.id)}
                      className="p-0.5 rounded text-[#9CA3AF] hover:text-[#111827] hover:bg-[#E5E7EB]/60 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* 主内容视口 */}
        <main className="flex-1 overflow-y-auto p-5">{renderMainContent()}</main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <PlatformProvider>
      <WorkspaceShell />
      <Toaster position="top-right" richColors />
    </PlatformProvider>
  );
}
