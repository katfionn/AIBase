import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Toaster, toast } from 'sonner';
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
  Building2,
  Gauge,
  Palette,
  UserCircle2,
} from 'lucide-react';
import pkg from '../../package.json';
import { PlatformProvider, usePlatform } from './store/platformStore';
import { AuthGateModal } from './components/platform/AuthGateModal';
import { AIBaseLogo } from './components/platform/AIBaseLogo';
import { OgRaytraceBackdrop } from './components/obsidian/OgRaytraceBackdrop';
import { OgVersionBadge } from './components/obsidian/OgVersionBadge';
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
import { OrganizationView } from './views/OrganizationView';
import { InterfaceCustomizeView } from './views/InterfaceCustomizeView';
import { UserProfileView } from './views/UserProfileView';
import {
  applyUiPreferencesToDom,
  loadUiPreferences,
  savePerformanceMode,
  type PerformanceMode,
} from './utils/uiPreferences';

const APP_VERSION = pkg.version || '0.1.0';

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

type GlobalOverlayView = null | 'settings' | 'organization' | 'interface-customize' | 'user-profile';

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
  const [globalOverlay, setGlobalOverlay] = useState<GlobalOverlayView>(null);
  const [settingsInitialSection, setSettingsInitialSection] = useState<'hub' | 'storage'>('hub');
  const [deployPrefill, setDeployPrefill] = useState<DeploymentPrefill | null>(null);

  // Obsidian Glass 性能模式 & 头像悬浮菜单状态
  const [perfMode, setPerfMode] = useState<PerformanceMode>(() => loadUiPreferences().perfMode);
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false);
  const avatarCloseTimerRef = useRef<number | null>(null);
  const [hasImmersiveOverlay, setHasImmersiveOverlay] = useState(false);

  useEffect(() => {
    applyUiPreferencesToDom({ ...loadUiPreferences(), perfMode });
  }, [perfMode]);

  // 监测沉浸式页面/模态框/全屏画布（自动隐藏右下角 GitHub+版本号角标）
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const detectImmersive = () => {
      const hasModalOrCanvas = Boolean(
        document.querySelector(
          '.react-flow, [data-og-immersive="true"], .fixed.inset-0.z-50, .fixed.inset-0.z-\\[65\\], .fixed.inset-0.z-\\[70\\], .fixed.inset-0.z-\\[75\\], .fixed.inset-0.z-\\[80\\]'
        )
      );
      setHasImmersiveOverlay(hasModalOrCanvas);
    };
    detectImmersive();
    const observer = new MutationObserver(detectImmersive);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  const openAvatarMenu = () => {
    if (avatarCloseTimerRef.current) {
      window.clearTimeout(avatarCloseTimerRef.current);
      avatarCloseTimerRef.current = null;
    }
    setAvatarMenuOpen(true);
  };

  const scheduleCloseAvatarMenu = () => {
    if (avatarCloseTimerRef.current) {
      window.clearTimeout(avatarCloseTimerRef.current);
    }
    avatarCloseTimerRef.current = window.setTimeout(() => {
      setAvatarMenuOpen(false);
    }, 140);
  };

  const handleTogglePerfMode = (next: PerformanceMode) => {
    setPerfMode(next);
    savePerformanceMode(next);
    toast.success(next === 'high' ? '已切换为高性能模式（开启光影与磨砂玻璃）' : '已切换为低性能模式（关闭模糊与光追以提升流畅度）');
  };

  const openRoute = (route: RouteId) => {
    setGlobalOverlay(null);
    setActiveRoute(route);
    setTabs((prev) => {
      if (prev.some((t) => t.id === route)) return prev;
      return [...prev, { id: route, title: ROUTE_META[route].title }];
    });
  };

  useEffect(() => {
    if (!pendingEvalLaunch || !currentUser) return;
    setGlobalOverlay(null);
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

  const activeBreadcrumb = useMemo(() => {
    if (globalOverlay === 'settings') return ['系统设置'];
    if (globalOverlay === 'organization') return ['组织架构'];
    if (globalOverlay === 'interface-customize') return ['个人偏好', '界面自定义'];
    if (globalOverlay === 'user-profile') return ['个人偏好', '个人信息'];
    return ROUTE_META[activeRoute].breadcrumb;
  }, [globalOverlay, activeRoute]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#060913] flex items-center justify-center text-sm text-[#a6abba]">
        正在加载 AIbase 统筹平台数据...
      </div>
    );
  }

  if (!currentUser) {
    return <AuthGateModal onSuccess={() => setActiveRoute('app-list')} />;
  }

  const renderMainContent = () => {
    if (globalOverlay === 'settings') {
      return (
        <SystemSettingsView
          initialSection={settingsInitialSection}
          onClose={() => setGlobalOverlay(null)}
          onNavigateModule={(target) => {
            if (target === 'organization') {
              setGlobalOverlay('organization');
            } else {
              openRoute(target);
            }
          }}
        />
      );
    }
    if (globalOverlay === 'organization') {
      return <OrganizationView onClose={() => setGlobalOverlay(null)} />;
    }
    if (globalOverlay === 'interface-customize') {
      return <InterfaceCustomizeView onClose={() => setGlobalOverlay(null)} />;
    }
    if (globalOverlay === 'user-profile') {
      return <UserProfileView onClose={() => setGlobalOverlay(null)} />;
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
    const active = globalOverlay === null && activeRoute === id;
    const pad = indent === 0 ? 'pl-3' : indent === 1 ? 'pl-8' : 'pl-11';
    return `w-full flex items-center gap-2.5 ${pad} pr-3 py-2 rounded-lg text-[13px] transition-all cursor-pointer ${
      active
        ? 'bg-[#2563eb]/20 text-[#60a5fa] border border-[#60a5fa]/30 font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
        : 'text-[#a6abba] border border-transparent hover:bg-white/[0.05] hover:text-[#e6e9f2]'
    }`;
  };

  return (
    <div className="og-admin-root relative h-screen flex bg-[#060913] text-[#e6e9f2] overflow-hidden">
      <OgRaytraceBackdrop perfMode={perfMode} />

      {/* 左侧多级手风琴树状菜单（Obsidian Glass 侧栏，已移除左下角系统设置） */}
      <aside
        className={`relative z-10 ${
          sidebarOpen ? 'w-60' : 'w-0'
        } transition-all duration-200 og-sidebar flex flex-col shrink-0 overflow-hidden`}
      >
        <div className="h-14 px-4 border-b border-white/[0.08] flex items-center gap-2.5 shrink-0">
          <AIBaseLogo size={30} className="rounded-lg shadow-[0_4px_14px_rgba(56,189,248,0.25)]" />
          <div className="min-w-0">
            <div className="text-sm font-semibold text-[#e6e9f2] tracking-tight truncate">AIbase</div>
            <div className="text-[11px] text-[#767d8e] truncate">AI 能力统筹平台</div>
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
              className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] font-medium text-[#cbd5e1] hover:bg-white/[0.05] cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <LayoutGrid className="w-4 h-4 text-[#767d8e]" />
                <span>应用管理</span>
              </span>
              {expandedGroups.apps ? (
                <ChevronDown className="w-3.5 h-3.5 text-[#767d8e]" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[#767d8e]" />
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
              className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] font-medium text-[#cbd5e1] hover:bg-white/[0.05] cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <Sparkles className="w-4 h-4 text-[#767d8e]" />
                <span>AI 能力中心</span>
              </span>
              {expandedGroups.ai ? (
                <ChevronDown className="w-3.5 h-3.5 text-[#767d8e]" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[#767d8e]" />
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
                    className="w-full flex items-center justify-between pl-8 pr-3 py-1.5 rounded-lg text-[12px] text-[#a6abba] hover:bg-white/[0.05] cursor-pointer"
                  >
                    <span>资产管理</span>
                    {expandedGroups.assets ? (
                      <ChevronDown className="w-3 h-3 text-[#767d8e]" />
                    ) : (
                      <ChevronRight className="w-3 h-3 text-[#767d8e]" />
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
              className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] font-medium text-[#cbd5e1] hover:bg-white/[0.05] cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <Database className="w-4 h-4 text-[#767d8e]" />
                <span>数据管理</span>
              </span>
              {expandedGroups.data ? (
                <ChevronDown className="w-3.5 h-3.5 text-[#767d8e]" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[#767d8e]" />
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
              className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] font-medium text-[#cbd5e1] hover:bg-white/[0.05] cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <Cpu className="w-4 h-4 text-[#767d8e]" />
                <span>模型管理</span>
              </span>
              {expandedGroups.models ? (
                <ChevronDown className="w-3.5 h-3.5 text-[#767d8e]" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[#767d8e]" />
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
      </aside>

      {/* 右侧主框架 */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* 顶部全局状态栏 */}
        <header className="relative z-30 h-14 og-header px-4 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              className="p-1.5 text-[#a6abba] hover:text-[#e6e9f2] hover:bg-white/[0.06] rounded-lg cursor-pointer transition-colors"
              title={sidebarOpen ? '收起侧栏' : '展开侧栏'}
            >
              {sidebarOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
            </button>

            <div className="flex items-center gap-1.5 text-xs text-[#767d8e] truncate">
              {activeBreadcrumb.map((seg, i) => (
                <React.Fragment key={seg}>
                  {i > 0 && <span className="text-white/20">/</span>}
                  <span className={i === activeBreadcrumb.length - 1 ? 'text-[#e6e9f2] font-medium' : ''}>{seg}</span>
                </React.Fragment>
              ))}
            </div>
          </div>

          {/* 右上角区域（从右到左顺序：用户头像 → 设置 → 组织架构 → 扩展/模式按钮） */}
          <div className="flex items-center gap-2 shrink-0">
            {runtimeMode === 'demo' && (
              <button
                type="button"
                onClick={() => {
                  setSettingsInitialSection('storage');
                  setGlobalOverlay('settings');
                }}
                title="管理 Demo 本地数据目录与快照"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-amber-400/30 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 transition-colors cursor-pointer"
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
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-[#cbd5e1] hover:text-white border border-white/15 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] transition-colors"
              >
                <span>独立 Demo</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}

            {/* 组织架构按钮 */}
            <button
              type="button"
              onClick={() => setGlobalOverlay((prev) => (prev === 'organization' ? null : 'organization'))}
              title="组织架构"
              data-testid="header-org-btn"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                globalOverlay === 'organization'
                  ? 'bg-[#2563eb]/20 border-[#60a5fa]/40 text-[#60a5fa]'
                  : 'bg-white/[0.04] border-white/10 text-[#cbd5e1] hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">组织架构</span>
            </button>

            {/* 设置按钮 */}
            <button
              type="button"
              onClick={() => {
                setSettingsInitialSection('hub');
                setGlobalOverlay((prev) => (prev === 'settings' ? null : 'settings'));
              }}
              title="系统设置"
              data-testid="header-settings-btn"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                globalOverlay === 'settings'
                  ? 'bg-[#2563eb]/20 border-[#60a5fa]/40 text-[#60a5fa]'
                  : 'bg-white/[0.04] border-white/10 text-[#cbd5e1] hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">设置</span>
            </button>

            {/* 最右侧：用户头像（鼠标悬浮展开玻璃态下拉菜单） */}
            <div
              className="relative"
              onMouseEnter={openAvatarMenu}
              onMouseLeave={scheduleCloseAvatarMenu}
            >
              <button
                type="button"
                onClick={() => setAvatarMenuOpen((v) => !v)}
                aria-label="用户菜单"
                data-testid="header-user-avatar"
                className="relative w-9 h-9 rounded-full p-0.5 bg-gradient-to-br from-[#38bdf8]/60 to-[#6366f1]/70 hover:from-[#38bdf8] hover:to-[#6366f1] transition-all cursor-pointer flex items-center justify-center shadow-[0_0_16px_rgba(56,189,248,0.22)]"
              >
                {currentUser.avatarUrl ? (
                  <img
                    src={currentUser.avatarUrl}
                    alt={currentUser.name}
                    className="w-full h-full rounded-full object-cover bg-[#0b101e]"
                  />
                ) : (
                  <span className="w-full h-full rounded-full bg-[#0b101e] text-[#e6e9f2] text-xs font-semibold flex items-center justify-center">
                    {currentUser.name.slice(0, 1)}
                  </span>
                )}
              </button>

              {avatarMenuOpen && (
                <div className="absolute right-0 top-full pt-2 z-50 w-60">
                  <div
                    data-testid="avatar-hover-menu"
                    className="og-popover p-2 space-y-1 text-xs animate-in fade-in"
                  >
                    {/* 当前用户简卡 */}
                    <div className="px-2.5 py-2 border-b border-white/10 mb-1">
                      <div className="font-semibold text-[#e6e9f2] truncate">{currentUser.name}</div>
                      <div className="text-[11px] font-mono text-[#767d8e] truncate">{currentUser.email}</div>
                    </div>

                    {/* 1. 性能模式（高 / 低） */}
                    <div className="px-2.5 py-2 rounded-lg bg-white/[0.03] border border-white/[0.06] space-y-1.5">
                      <div className="flex items-center justify-between text-[#cbd5e1]">
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <Gauge className="w-3.5 h-3.5 text-[#38bdf8]" />
                          性能模式
                        </span>
                        <span className="text-[10px] font-mono text-[#767d8e]">
                          {perfMode === 'high' ? '光影玻璃' : '极速节能'}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-black/30 border border-white/10">
                        <button
                          type="button"
                          onClick={() => handleTogglePerfMode('high')}
                          className={`py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                            perfMode === 'high'
                              ? 'bg-[#2563eb] text-white shadow-sm'
                              : 'text-[#a6abba] hover:text-white'
                          }`}
                        >
                          高
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTogglePerfMode('low')}
                          className={`py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                            perfMode === 'low'
                              ? 'bg-[#2563eb] text-white shadow-sm'
                              : 'text-[#a6abba] hover:text-white'
                          }`}
                        >
                          低
                        </button>
                      </div>
                    </div>

                    {/* 2. 界面自定义 */}
                    <button
                      type="button"
                      onClick={() => {
                        setAvatarMenuOpen(false);
                        setGlobalOverlay('interface-customize');
                      }}
                      className="w-full px-2.5 py-2 rounded-lg text-left text-[#cbd5e1] hover:text-white hover:bg-white/[0.07] flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <Palette className="w-3.5 h-3.5 text-[#a5b4fc]" />
                      <span>界面自定义</span>
                    </button>

                    {/* 3. 个人信息 */}
                    <button
                      type="button"
                      onClick={() => {
                        setAvatarMenuOpen(false);
                        setGlobalOverlay('user-profile');
                      }}
                      className="w-full px-2.5 py-2 rounded-lg text-left text-[#cbd5e1] hover:text-white hover:bg-white/[0.07] flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <UserCircle2 className="w-3.5 h-3.5 text-[#38bdf8]" />
                      <span>个人信息</span>
                    </button>

                    <div className="my-1 border-t border-white/10" />

                    {/* 4. 退出登录 */}
                    <button
                      type="button"
                      onClick={() => {
                        setAvatarMenuOpen(false);
                        logout();
                      }}
                      className="w-full px-2.5 py-2 rounded-lg text-left text-red-400 hover:text-red-300 hover:bg-red-500/10 flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>退出登录</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* 多 Tab 工作区标签页栏 */}
        {globalOverlay === null && (
          <div className="bg-[#0b0f1b]/70 border-b border-white/[0.08] px-4 flex items-center gap-1 overflow-x-auto shrink-0">
            {tabs.map((tab) => {
              const active = activeRoute === tab.id;
              return (
                <div
                  key={tab.id}
                  onClick={() => setActiveRoute(tab.id)}
                  className={`group relative flex items-center gap-2 px-3.5 py-2 text-xs font-medium cursor-pointer border-x border-transparent transition-colors shrink-0 ${
                    active
                      ? 'bg-[#12192c] text-[#60a5fa] border-white/10 -mb-px'
                      : 'text-[#8892a8] hover:text-[#e6e9f2] hover:bg-white/[0.04]'
                  }`}
                >
                  {active && <span className="absolute top-0 left-0 right-0 h-0.5 bg-[#4d8eff]" />}
                  <span>{tab.title}</span>
                  {tabs.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => closeTab(e, tab.id)}
                      className="p-0.5 rounded text-[#767d8e] hover:text-[#e6e9f2] hover:bg-white/10 cursor-pointer"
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
        <main className={`flex-1 overflow-y-auto p-5 ${!hasImmersiveOverlay ? 'pb-12' : ''}`}>
          {renderMainContent()}
        </main>
      </div>

      {/* 右下角 GitHub + 版本号角标（非沉浸式页面展示，模态框/画布自动隐藏） */}
      <OgVersionBadge
        version={APP_VERSION}
        repoUrl="https://github.com/katfionn/AIBase"
        hidden={hasImmersiveOverlay}
      />
    </div>
  );
}

export default function App() {
  return (
    <PlatformProvider>
      <WorkspaceShell />
      <Toaster position="top-right" richColors theme="dark" />
    </PlatformProvider>
  );
}
