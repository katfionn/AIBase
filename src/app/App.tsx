import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Toaster, toast } from 'sonner';
import {
  Briefcase,
  LayoutGrid,
  Sparkles,
  Cpu,
  Settings,
  ChevronDown,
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
  const avatarHoverOpenedAtRef = useRef<number>(0);
  const [hasImmersiveOverlay, setHasImmersiveOverlay] = useState(false);

  useEffect(() => {
    applyUiPreferencesToDom({ ...loadUiPreferences(), perfMode });
  }, [perfMode]);

  useEffect(() => {
    if (!avatarMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAvatarMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [avatarMenuOpen]);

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
    if (!avatarMenuOpen) {
      avatarHoverOpenedAtRef.current = Date.now();
    }
    setAvatarMenuOpen(true);
  };

  const handleAvatarButtonClick = () => {
    // 若鼠标刚悬浮触发打开（< 350ms，含同帧同步触发），点击应保持打开而非立刻反向关闭
    if (Date.now() - avatarHoverOpenedAtRef.current < 350) {
      setAvatarMenuOpen(true);
      return;
    }
    setAvatarMenuOpen((v) => !v);
  };

  const scheduleCloseAvatarMenu = () => {
    if (avatarCloseTimerRef.current) {
      window.clearTimeout(avatarCloseTimerRef.current);
    }
    avatarCloseTimerRef.current = window.setTimeout(() => {
      setAvatarMenuOpen(false);
    }, 180);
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
    return `w-full flex items-center gap-2.5 ${pad} pr-3 py-2 rounded-[10px] text-[13px] transition-all duration-150 cursor-pointer ${
      active
        ? 'bg-[#4d8eff]/18 text-[#93c5fd] border border-[#4d8eff]/35 font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_4px_14px_rgba(77,142,255,0.14)]'
        : 'text-[#a6abba] border border-transparent hover:bg-white/[0.06] hover:text-[#e6e9f2]'
    }`;
  };

  const viewKey = globalOverlay ? `overlay-${globalOverlay}` : `route-${activeRoute}`;

  return (
    <div className="og-admin-root relative h-screen flex bg-[#060913] text-[#e6e9f2] overflow-hidden">
      <OgRaytraceBackdrop perfMode={perfMode} />

      {/* 左侧多级手风琴树状菜单（Obsidian Glass 侧栏，平滑过渡） */}
      <aside
        className={`relative z-10 ${
          sidebarOpen ? 'w-60 opacity-100' : 'w-0 opacity-0'
        } transition-[width,opacity] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] og-sidebar flex flex-col shrink-0 overflow-hidden`}
      >
        <div className="h-14 px-4 border-b border-white/[0.08] flex items-center gap-2.5 shrink-0">
          <AIBaseLogo size={30} className="rounded-[9px] shadow-[0_4px_16px_rgba(77,142,255,0.28)]" />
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
              aria-expanded={expandedGroups.apps}
              className="w-full flex items-center justify-between px-3 py-2 rounded-[10px] text-[13px] font-medium text-[#cbd5e1] hover:bg-white/[0.05] hover:text-white transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <LayoutGrid className="w-4 h-4 text-[#767d8e]" />
                <span>应用管理</span>
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[#767d8e] transition-transform duration-200 ${
                  expandedGroups.apps ? 'rotate-0' : '-rotate-90'
                }`}
              />
            </button>
            <div className="og-accordion" data-open={expandedGroups.apps ? 'true' : 'false'}>
              <div className="pt-0.5 space-y-0.5">
                <button type="button" onClick={() => openRoute('app-list')} className={navItemClass('app-list', 1)}>
                  <Boxes className="w-3.5 h-3.5 shrink-0" />
                  <span>应用列表</span>
                </button>
                <button type="button" onClick={() => openRoute('task-list')} className={navItemClass('task-list', 1)}>
                  <ListChecks className="w-3.5 h-3.5 shrink-0" />
                  <span>任务管理</span>
                </button>
              </div>
            </div>
          </div>

          {/* 一级折叠组：AI能力中心 */}
          <div>
            <button
              type="button"
              onClick={() => toggleGroup('ai')}
              aria-expanded={expandedGroups.ai}
              className="w-full flex items-center justify-between px-3 py-2 rounded-[10px] text-[13px] font-medium text-[#cbd5e1] hover:bg-white/[0.05] hover:text-white transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <Sparkles className="w-4 h-4 text-[#767d8e]" />
                <span>AI 能力中心</span>
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[#767d8e] transition-transform duration-200 ${
                  expandedGroups.ai ? 'rotate-0' : '-rotate-90'
                }`}
              />
            </button>
            <div className="og-accordion" data-open={expandedGroups.ai ? 'true' : 'false'}>
              <div className="pt-0.5 space-y-0.5">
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
                    aria-expanded={expandedGroups.assets}
                    className="w-full flex items-center justify-between pl-8 pr-3 py-1.5 rounded-[9px] text-[12px] text-[#a6abba] hover:bg-white/[0.05] hover:text-white transition-colors cursor-pointer"
                  >
                    <span>资产管理</span>
                    <ChevronDown
                      className={`w-3 h-3 text-[#767d8e] transition-transform duration-200 ${
                        expandedGroups.assets ? 'rotate-0' : '-rotate-90'
                      }`}
                    />
                  </button>
                  <div className="og-accordion" data-open={expandedGroups.assets ? 'true' : 'false'}>
                    <div className="pt-0.5">
                      <button
                        type="button"
                        onClick={() => openRoute('ai-presets')}
                        className={navItemClass('ai-presets', 2)}
                      >
                        <Bookmark className="w-3.5 h-3.5 shrink-0" />
                        <span>预设管理</span>
                      </button>
                    </div>
                  </div>
                </div>

                <button type="button" onClick={() => openRoute('ai-rules')} className={navItemClass('ai-rules', 1)}>
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>规则管理</span>
                </button>
              </div>
            </div>
          </div>

          {/* 一级折叠组：数据管理 */}
          <div>
            <button
              type="button"
              onClick={() => toggleGroup('data')}
              aria-expanded={expandedGroups.data}
              className="w-full flex items-center justify-between px-3 py-2 rounded-[10px] text-[13px] font-medium text-[#cbd5e1] hover:bg-white/[0.05] hover:text-white transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <Database className="w-4 h-4 text-[#767d8e]" />
                <span>数据管理</span>
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[#767d8e] transition-transform duration-200 ${
                  expandedGroups.data ? 'rotate-0' : '-rotate-90'
                }`}
              />
            </button>
            <div className="og-accordion" data-open={expandedGroups.data ? 'true' : 'false'}>
              <div className="pt-0.5 space-y-0.5">
                <button type="button" onClick={() => openRoute('data-kb')} className={navItemClass('data-kb', 1)}>
                  <BookOpen className="w-3.5 h-3.5 shrink-0" />
                  <span>知识库</span>
                </button>
                <button type="button" onClick={() => openRoute('data-ds')} className={navItemClass('data-ds', 1)}>
                  <Layers className="w-3.5 h-3.5 shrink-0" />
                  <span>数据集</span>
                </button>
              </div>
            </div>
          </div>

          {/* 一级折叠组：模型管理 */}
          <div>
            <button
              type="button"
              onClick={() => toggleGroup('models')}
              aria-expanded={expandedGroups.models}
              className="w-full flex items-center justify-between px-3 py-2 rounded-[10px] text-[13px] font-medium text-[#cbd5e1] hover:bg-white/[0.05] hover:text-white transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <Cpu className="w-4 h-4 text-[#767d8e]" />
                <span>模型管理</span>
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[#767d8e] transition-transform duration-200 ${
                  expandedGroups.models ? 'rotate-0' : '-rotate-90'
                }`}
              />
            </button>
            <div className="og-accordion" data-open={expandedGroups.models ? 'true' : 'false'}>
              <div className="pt-0.5 space-y-0.5">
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
            </div>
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
              className="og-btn-ghost w-8 h-8 p-0 rounded-[10px] text-[#a6abba] hover:text-[#e6e9f2]"
              title={sidebarOpen ? '收起侧栏' : '展开侧栏'}
              aria-label={sidebarOpen ? '收起侧栏' : '展开侧栏'}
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
                className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-[10px] border border-amber-400/30 bg-amber-500/14 text-amber-300 hover:bg-amber-500/22 hover:border-amber-400/50 transition-all duration-150 cursor-pointer"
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
                className="og-btn-ghost h-8 px-3 text-xs font-medium rounded-[10px]"
              >
                <span>独立 Demo</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}

            {/* 组织架构按钮（仅图标 + 悬浮玻璃提示） */}
            <div className="og-tooltip-wrap">
              <button
                type="button"
                onClick={() => setGlobalOverlay((prev) => (prev === 'organization' ? null : 'organization'))}
                aria-label="组织架构"
                data-testid="header-org-btn"
                className={`inline-flex items-center justify-center w-8 h-8 p-0 rounded-[10px] border transition-all duration-150 cursor-pointer ${
                  globalOverlay === 'organization'
                    ? 'bg-[#4d8eff]/20 border-[#4d8eff]/45 text-[#93c5fd] shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]'
                    : 'og-btn-ghost text-[#a6abba] hover:text-[#e6e9f2]'
                }`}
              >
                <Building2 className="w-4 h-4" />
              </button>
              <span className="og-tooltip-bubble" role="tooltip">组织架构</span>
            </div>

            {/* 设置按钮（仅图标 + 悬浮玻璃提示） */}
            <div className="og-tooltip-wrap">
              <button
                type="button"
                onClick={() => {
                  setSettingsInitialSection('hub');
                  setGlobalOverlay((prev) => (prev === 'settings' ? null : 'settings'));
                }}
                aria-label="系统设置"
                data-testid="header-settings-btn"
                className={`inline-flex items-center justify-center w-8 h-8 p-0 rounded-[10px] border transition-all duration-150 cursor-pointer ${
                  globalOverlay === 'settings'
                    ? 'bg-[#4d8eff]/20 border-[#4d8eff]/45 text-[#93c5fd] shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]'
                    : 'og-btn-ghost text-[#a6abba] hover:text-[#e6e9f2]'
                }`}
              >
                <Settings className="w-4 h-4" />
              </button>
              <span className="og-tooltip-bubble" role="tooltip">系统设置</span>
            </div>

            {/* 最右侧：用户头像（鼠标悬浮展开玻璃态下拉菜单） */}
            <div
              className="relative"
              onMouseEnter={openAvatarMenu}
              onMouseLeave={scheduleCloseAvatarMenu}
            >
              <button
                type="button"
                onClick={handleAvatarButtonClick}
                aria-label="用户菜单"
                aria-expanded={avatarMenuOpen}
                data-testid="header-user-avatar"
                className="relative w-9 h-9 rounded-full p-0.5 bg-gradient-to-br from-[#4d8eff]/75 to-[#6366f1]/80 hover:from-[#649dff] hover:to-[#818cf8] hover:scale-105 active:scale-95 transition-all duration-200 cursor-pointer flex items-center justify-center shadow-[0_0_18px_rgba(77,142,255,0.28)]"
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
                <div className="absolute right-0 top-full pt-2.5 z-50 w-[252px]">
                  <div
                    data-testid="avatar-hover-menu"
                    className="og-popover-menu og-popover-enter p-2.5 space-y-1 text-xs"
                  >
                    {/* 当前用户简卡 */}
                    <div className="px-3 py-2.5 border-b border-white/[0.08] mb-1.5">
                      <div className="text-[13px] font-semibold text-[#e6e9f2] truncate">{currentUser.name}</div>
                      <div className="text-[11px] font-mono text-[#767d8e] truncate mt-0.5">{currentUser.email}</div>
                    </div>

                    {/* 1. 性能模式（高 / 低） */}
                    <div className="px-3 py-2.5 rounded-[12px] bg-white/[0.035] border border-white/[0.07] space-y-2 mb-1">
                      <div className="flex items-center justify-between text-[#cbd5e1]">
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <Gauge className="w-3.5 h-3.5 text-[#4d8eff]" />
                          性能模式
                        </span>
                        <span className="text-[10px] font-mono text-[#8892a8]">
                          {perfMode === 'high' ? '光影玻璃' : '极速节能'}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1 p-1 rounded-[10px] bg-black/35 border border-white/[0.08]">
                        <button
                          type="button"
                          onClick={() => handleTogglePerfMode('high')}
                          className={`py-1.5 rounded-[7px] text-[11px] font-semibold transition-all duration-150 cursor-pointer ${
                            perfMode === 'high'
                              ? 'bg-[#4d8eff] text-[#001c46] shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_4px_12px_rgba(77,142,255,0.35)]'
                              : 'text-[#a6abba] hover:text-white'
                          }`}
                        >
                          高
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTogglePerfMode('low')}
                          className={`py-1.5 rounded-[7px] text-[11px] font-semibold transition-all duration-150 cursor-pointer ${
                            perfMode === 'low'
                              ? 'bg-[#4d8eff] text-[#001c46] shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_4px_12px_rgba(77,142,255,0.35)]'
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
                      className="og-menu-item"
                    >
                      <Palette className="w-4 h-4 text-[#a5b4fc]" />
                      <span>界面自定义</span>
                    </button>

                    {/* 3. 个人信息 */}
                    <button
                      type="button"
                      onClick={() => {
                        setAvatarMenuOpen(false);
                        setGlobalOverlay('user-profile');
                      }}
                      className="og-menu-item"
                    >
                      <UserCircle2 className="w-4 h-4 text-[#38bdf8]" />
                      <span>个人信息</span>
                    </button>

                    <div className="my-1 border-t border-white/[0.08]" />

                    {/* 4. 退出登录 */}
                    <button
                      type="button"
                      onClick={() => {
                        setAvatarMenuOpen(false);
                        logout();
                      }}
                      className="og-menu-item og-menu-item-danger"
                    >
                      <LogOut className="w-4 h-4" />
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
          <div className="bg-[#090d18]/65 backdrop-blur-md border-b border-white/[0.08] px-4 py-1.5 flex items-center gap-1.5 overflow-x-auto shrink-0">
            {tabs.map((tab) => {
              const active = activeRoute === tab.id;
              return (
                <div
                  key={tab.id}
                  onClick={() => setActiveRoute(tab.id)}
                  className={`group relative flex items-center gap-2 px-3 py-1.5 rounded-[9px] text-xs font-medium cursor-pointer border transition-all duration-150 shrink-0 ${
                    active
                      ? 'bg-[#4d8eff]/16 text-[#93c5fd] border-[#4d8eff]/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]'
                      : 'text-[#8892a8] border-transparent hover:text-[#e6e9f2] hover:bg-white/[0.05]'
                  }`}
                >
                  <span>{tab.title}</span>
                  {tabs.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => closeTab(e, tab.id)}
                      aria-label={`关闭 ${tab.title}`}
                      className="p-0.5 rounded-full text-[#767d8e] hover:text-[#e6e9f2] hover:bg-white/12 transition-colors cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* 主内容视口（切换页面具备平滑 Obsidian Spring 入场过渡） */}
        <main className={`flex-1 overflow-y-auto p-5 ${!hasImmersiveOverlay ? 'pb-12' : ''}`}>
          <div key={viewKey} className="h-full og-view-enter">
            {renderMainContent()}
          </div>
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
      <Toaster position="top-right" theme="dark" />
    </PlatformProvider>
  );
}
