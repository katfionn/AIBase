import React, { useMemo, useRef, useState } from 'react';
import {
  Bell,
  Users,
  Database,
  ArrowLeft,
  Plus,
  Search,
  RotateCcw,
  Eye,
  Edit2,
  Trash2,
  X,
  Copy,
  Download,
  Upload,
  RefreshCw,
  Shield,
  CheckCircle2,
  UserPlus,
  ExternalLink,
  FolderOpen,
  Send,
  Unlink,
  Settings2,
  Bookmark,
  ShieldAlert,
  Briefcase,
  Cpu,
  BookOpen,
} from 'lucide-react';
import { toast } from 'sonner';
import { usePlatform } from '../store/platformStore';
import { testNotificationChannel } from '../services/dataAdapter';
import {
  TASK_ERROR_CODES,
  type AlertRule,
  type NotificationChannel,
  type NotificationChannelType,
  type UserAccount,
} from '../types/platform';
import { DataTableFooter } from '../components/platform/DataTableFooter';
import { ConfirmModal } from '../components/platform/ConfirmModal';
import { StorageArchitecturePanel } from '../components/platform/StorageArchitecturePanel';
import { OgSettingsHubCard } from '../components/obsidian/OgSettingsHubCard';

type SettingsSection = 'hub' | 'notifications' | 'members' | 'storage';

const CHANNEL_TYPE_LABEL: Record<NotificationChannelType, string> = {
  feishu: '飞书 API',
  dingtalk: '钉钉 API',
  wecom: '企微机器人',
  webhook: 'Webhook 通知',
};

const CHANNEL_DOC_LINKS: Partial<Record<NotificationChannelType, { label: string; url: string }>> = {
  feishu: {
    label: '查看飞书开放平台应用接入指引',
    url: 'https://doc.fastgpt.cn/docs/use-cases/external-integration/feishu/',
  },
  dingtalk: {
    label: '查看钉钉开放平台应用接入指引',
    url: 'https://doc.fastgpt.cn/docs/use-cases/external-integration/dingtalk/',
  },
  wecom: {
    label: '查看企业微信机器人回调接入指引',
    url: 'https://doc.fastgpt.cn/docs/use-cases/external-integration/wecom',
  },
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function SystemSettingsView({
  onClose,
  initialSection = 'hub',
  onNavigateModule,
}: {
  onClose: () => void;
  initialSection?: SettingsSection;
  onNavigateModule?: (target: 'business' | 'model-registry' | 'ai-presets' | 'ai-rules' | 'data-kb' | 'organization') => void;
}) {
  const {
    db,
    runtimeMode,
    localDirStatus,
    bindLocalDir,
    reauthorizeLocalDir,
    unbindLocalDir,
    syncNowToLocalDir,
    currentUser,
    upsertNotification,
    deleteNotification,
    upsertAlertRule,
    toggleAlertRule,
    deleteAlertRule,
    inviteUser,
    toggleUserStatus,
    deleteUser,
    exportSnapshot,
    importSnapshot,
    resetAllData,
  } = usePlatform();

  const [section, setSection] = useState<SettingsSection>(initialSection);
  const [testingNotifId, setTestingNotifId] = useState<number | null>(null);
  const [dirBusy, setDirBusy] = useState(false);
  const [notifSubTab, setNotifSubTab] = useState<'channels' | 'rules' | 'logs'>('channels');
  const [alertModalOpen, setAlertModalOpen] = useState(false);
  const [alertForm, setAlertForm] = useState<{
    id?: string;
    name: string;
    errorCodes: string[];
    channelId: number;
    enabled: boolean;
  }>({
    name: '',
    errorCodes: [],
    channelId: db.notifications[0]?.id || 0,
    enabled: true,
  });

  // === 通知设置状态 ===
  const [notifQueryId, setNotifQueryId] = useState('');
  const [notifQueryName, setNotifQueryName] = useState('');
  const [notifQueryType, setNotifQueryType] = useState('');
  const [notifPage, setNotifPage] = useState(1);
  const [notifPageSize, setNotifPageSize] = useState(10);

  const [isNotifDrawerOpen, setIsNotifDrawerOpen] = useState(false);
  const [notifDrawerMode, setNotifDrawerMode] = useState<'create' | 'edit' | 'view'>('create');
  const [notifForm, setNotifForm] = useState<{
    id?: number;
    name: string;
    type: NotificationChannelType;
    limitPerMin: number;
    usedPerMin: number;
    config: NotificationChannel['config'];
  }>({
    name: '',
    type: 'feishu',
    limitPerMin: 50,
    usedPerMin: 0,
    config: {},
  });
  const [notifErrors, setNotifErrors] = useState<Record<string, string>>({});
  const [wecomJustSaved, setWecomJustSaved] = useState(false);
  const [deleteNotifId, setDeleteNotifId] = useState<number | null>(null);

  // === 成员邀请管理状态 ===
  const [memberSearch, setMemberSearch] = useState('');
  const [memberPage, setMemberPage] = useState(1);
  const [memberPageSize, setMemberPageSize] = useState(10);
  const [deleteUserId, setDeleteUserId] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteForm, setInviteForm] = useState({
    email: '',
    name: '',
    department: '',
    role: 'operator' as UserAccount['role'],
  });
  const [inviteError, setInviteError] = useState('');

  // === 存储快照管理 ===
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const filteredNotifications = useMemo(() => {
    return db.notifications.filter((n) => {
      if (notifQueryId.trim() && !String(n.id).includes(notifQueryId.trim())) return false;
      if (notifQueryName.trim() && !n.name.toLowerCase().includes(notifQueryName.trim().toLowerCase())) return false;
      if (notifQueryType && n.type !== notifQueryType) return false;
      return true;
    });
  }, [db.notifications, notifQueryId, notifQueryName, notifQueryType]);

  const pagedNotifications = useMemo(() => {
    const start = (notifPage - 1) * notifPageSize;
    return filteredNotifications.slice(start, start + notifPageSize);
  }, [filteredNotifications, notifPage, notifPageSize]);

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return db.users;
    return db.users.filter(
      (u) =>
        u.email.toLowerCase().includes(q) ||
        u.name.toLowerCase().includes(q) ||
        u.department.toLowerCase().includes(q)
    );
  }, [db.users, memberSearch]);

  const pagedMembers = useMemo(() => {
    const start = (memberPage - 1) * memberPageSize;
    return filteredMembers.slice(start, start + memberPageSize);
  }, [filteredMembers, memberPage, memberPageSize]);

  const openNotifDrawer = (mode: 'create' | 'edit' | 'view', record?: NotificationChannel) => {
    setNotifDrawerMode(mode);
    setNotifErrors({});
    setWecomJustSaved(false);
    if (record) {
      setNotifForm({
        id: record.id,
        name: record.name,
        type: record.type,
        limitPerMin: record.limitPerMin,
        usedPerMin: record.usedPerMin,
        config: { ...record.config },
      });
    } else {
      setNotifForm({
        name: '',
        type: 'feishu',
        limitPerMin: 50,
        usedPerMin: 0,
        config: {
          customBody: JSON.stringify(
            {
              event: '{{event_type}}',
              taskId: '{{task_id}}',
              businessLine: '{{business_line}}',
              errorCode: '{{error_code}}',
            },
            null,
            2
          ),
        },
      });
    }
    setIsNotifDrawerOpen(true);
  };

  const handleSaveNotif = () => {
    const errs: Record<string, string> = {};
    if (!notifForm.name.trim()) errs.name = '请输入通知配置名称';
    if (notifForm.type === 'feishu') {
      if (!notifForm.config.appId?.trim()) errs.appId = '请输入飞书 App ID';
      if (!notifForm.config.appSecret?.trim()) errs.appSecret = '请输入飞书 App Secret';
    } else if (notifForm.type === 'dingtalk') {
      if (!notifForm.config.clientId?.trim()) errs.clientId = '请输入钉钉 Client ID';
      if (!notifForm.config.clientSecret?.trim()) errs.clientSecret = '请输入钉钉 Client Secret';
    } else if (notifForm.type === 'wecom') {
      if (!notifForm.config.token?.trim()) errs.token = '请输入企微回调 Token';
      if (!notifForm.config.aesKey?.trim()) errs.aesKey = '请输入 EncodingAESKey';
    } else if (notifForm.type === 'webhook') {
      const url = notifForm.config.webhookUrl?.trim() || '';
      if (!/^https?:\/\/.+/.test(url)) errs.webhookUrl = '请输入合法的 http/https Webhook 地址';
      if (notifForm.config.customBody?.trim()) {
        try {
          JSON.parse(notifForm.config.customBody);
        } catch {
          errs.customBody = '自定义请求体必须是合法 JSON 格式';
        }
      }
    }

    if (Object.keys(errs).length > 0) {
      setNotifErrors(errs);
      return;
    }

    const saved = upsertNotification({
      id: notifForm.id,
      name: notifForm.name.trim(),
      type: notifForm.type,
      creator: currentUser?.name || '平台管理员',
      usedPerMin: notifForm.usedPerMin,
      limitPerMin: notifForm.limitPerMin || 50,
      config: notifForm.config,
    });
    if (saved.type === 'wecom' && saved.config.callbackUrl) {
      // PRD 闭环：保存企微机器人后不立即关闭抽屉，直接展示生成的回调地址供复制到企微后台
      setNotifForm({
        id: saved.id,
        name: saved.name,
        type: saved.type,
        limitPerMin: saved.limitPerMin,
        usedPerMin: saved.usedPerMin,
        config: { ...saved.config },
      });
      setNotifDrawerMode('view');
      setWecomJustSaved(true);
      toast.success(
        notifForm.id ? '企微通知配置已更新，可复制下方回调地址' : `已新增企微通知配置 #${saved.id}，已自动生成回调地址`
      );
      return;
    }
    toast.success(notifForm.id ? '通知配置已更新' : `已新增通知配置 #${saved.id}`);
    setIsNotifDrawerOpen(false);
  };

  const handleInviteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setInviteError('');
    const cleanEmail = inviteForm.email.replace(/\s+/g, '').toLowerCase();
    if (!EMAIL_RE.test(cleanEmail)) {
      setInviteError('请输入合法的企业邮箱地址');
      return;
    }
    if (!inviteForm.name.trim()) {
      setInviteError('请填写成员姓名');
      return;
    }
    if (db.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
      setInviteError('该邮箱已在平台成员列表中');
      return;
    }
    inviteUser(cleanEmail, inviteForm.name, inviteForm.department, inviteForm.role);
    toast.success(`已向 ${cleanEmail} 发放邀请，该成员首次登录时将引导设置初始密码`);
    setInviteForm({ email: '', name: '', department: '', role: 'operator' });
    setInviteOpen(false);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      await importSnapshot(text);
      toast.success('数据库快照已导入并生效');
    } catch (err: any) {
      toast.error(err?.message || '导入失败，请检查 JSON 文件格式');
    } finally {
      e.target.value = '';
    }
  };

  const copyText = (text: string, label: string) => {
    navigator.clipboard?.writeText(text);
    toast.success(`${label}已复制`);
  };

  // === 1. 全局设置枢纽页（分组卡片 + 图标磁贴） ===
  if (section === 'hub') {
    return (
      <div className="h-full overflow-y-auto p-2 sm:p-4">
        <div className="max-w-5xl mx-auto space-y-5">
          <div className="flex items-center justify-between pb-3 border-b border-white/10">
            <div>
              <h2 className="text-lg font-semibold text-[#e6e9f2]">系统设置</h2>
              <p className="text-xs text-[#a6abba] mt-0.5">
                按业务域集中管理系统通知、告警策略、存储快照及全局治理入口
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-[#cbd5e1] bg-white/[0.05] border border-white/15 rounded-lg hover:bg-white/[0.1] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <ArrowLeft size={14} /> 返回控制台
            </button>
          </div>

          <OgSettingsHubCard
            title="业务管理"
            accent="blue"
            items={[
              {
                id: 'notif-channels',
                label: '通知设置',
                description: `已配置 ${db.notifications.length} 个飞书/钉钉/企微/Webhook 通知渠道`,
                icon: <Bell className="w-6 h-6" />,
                tileTone: 'emerald',
                badge: db.notifications.length > 0 ? String(db.notifications.length) : undefined,
                onClick: () => {
                  setNotifSubTab('channels');
                  setSection('notifications');
                },
              },
              {
                id: 'alert-rules',
                label: '告警策略',
                description: `已配置 ${db.alertRules.length} 条任务失败自动推送规则`,
                icon: <ShieldAlert className="w-6 h-6" />,
                tileTone: 'blue',
                badge: db.alertRules.length > 0 ? String(db.alertRules.length) : undefined,
                onClick: () => {
                  setNotifSubTab('rules');
                  setSection('notifications');
                },
              },
              {
                id: 'biz-lines',
                label: '业务线授权',
                description: '管理业务线 API 密钥与接口调用开关',
                icon: <Briefcase className="w-6 h-6" />,
                tileTone: 'neutral',
                onClick: () => {
                  if (onNavigateModule) onNavigateModule('business');
                  else onClose();
                },
              },
            ]}
          />

          <OgSettingsHubCard
            title="应用管理"
            accent="purple"
            items={[
              {
                id: 'model-governance',
                label: '模型治理',
                description: '配置底层模型能力、调用超参数与渠道同步治理策略',
                icon: <Settings2 className="w-6 h-6" />,
                tileTone: 'neutral',
                onClick: () => {
                  if (onNavigateModule) onNavigateModule('model-registry');
                  else onClose();
                },
              },
              {
                id: 'storage-backup',
                label: '数据存储',
                description:
                  runtimeMode === 'production'
                    ? '生产服务端存储与全量快照备份'
                    : localDirStatus.bound && localDirStatus.dirName
                    ? `本地目录 (${localDirStatus.dirName})`
                    : '浏览器本地库与目录挂载',
                icon: <Database className="w-6 h-6" />,
                tileTone: 'neutral',
                onClick: () => setSection('storage'),
              },
              {
                id: 'guardrails',
                label: '安全护栏',
                description: '管理输入输出敏感词与合规过滤规则',
                icon: <Shield className="w-6 h-6" />,
                tileTone: 'purple',
                onClick: () => {
                  if (onNavigateModule) onNavigateModule('ai-rules');
                  else onClose();
                },
              },
            ]}
          />

          <OgSettingsHubCard
            title="AI能力中心"
            accent="orange"
            items={[
              {
                id: 'members-org',
                label: '成员权限',
                description: `组织共 ${db.users.length} 名成员`,
                icon: <Users className="w-6 h-6" />,
                tileTone: 'neutral',
                badge: String(db.users.length),
                onClick: () => {
                  if (onNavigateModule) onNavigateModule('organization');
                  else setSection('members');
                },
              },
              {
                id: 'prompt-presets',
                label: '预设管理',
                description: '统一维护跨模态提示词模板资产',
                icon: <Bookmark className="w-6 h-6" />,
                tileTone: 'orange',
                onClick: () => {
                  if (onNavigateModule) onNavigateModule('ai-presets');
                  else onClose();
                },
              },
              {
                id: 'kb-vectors',
                label: '知识库管理',
                description: '维护检索增强文档库与分段索引',
                icon: <BookOpen className="w-6 h-6" />,
                tileTone: 'cyan',
                onClick: () => {
                  if (onNavigateModule) onNavigateModule('data-kb');
                  else onClose();
                },
              },
              {
                id: 'model-channels',
                label: '模型渠道',
                description: '管理多厂商代理渠道与元数据同步',
                icon: <Cpu className="w-6 h-6" />,
                tileTone: 'neutral',
                onClick: () => {
                  if (onNavigateModule) onNavigateModule('model-registry');
                  else onClose();
                },
              },
            ]}
          />
        </div>
      </div>
    );
  }

  // === 2. 通知设置 ===
  if (section === 'notifications') {
    const isReadOnly = notifDrawerMode === 'view';
    return (
      <div className="h-full flex flex-col bg-[#F7F8FA] p-5 overflow-hidden">
        <div className="flex-1 flex flex-col bg-white rounded-xl border border-slate-200 overflow-hidden relative">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setSection('hub')}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                aria-label="返回设置枢纽"
              >
                <ArrowLeft size={15} />
              </button>
              <h2 className="text-base font-semibold text-slate-900">通知设置</h2>
            </div>
            {notifSubTab === 'channels' && (
              <button
                type="button"
                onClick={() => openNotifDrawer('create')}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Plus size={15} /> 新增通知渠道
              </button>
            )}
            {notifSubTab === 'rules' && (
              <button
                type="button"
                onClick={() => {
                  setAlertForm({
                    name: '',
                    errorCodes: [],
                    channelId: db.notifications[0]?.id || 0,
                    enabled: true,
                  });
                  setAlertModalOpen(true);
                }}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Plus size={15} /> 新增告警规则
              </button>
            )}
          </div>

          {/* 通知设置子标签 */}
          <div className="px-5 border-b border-slate-200 flex items-center gap-6 bg-white">
            {[
              { id: 'channels' as const, label: `通知渠道 (${db.notifications.length})` },
              { id: 'rules' as const, label: `告警规则 (${db.alertRules.length})` },
              { id: 'logs' as const, label: `推送记录 (${db.alertLogs.length})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setNotifSubTab(t.id)}
                className={`py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                  notifSubTab === t.id
                    ? 'text-blue-600 border-blue-600'
                    : 'text-slate-500 border-transparent hover:text-slate-800'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {notifSubTab === 'rules' && (
            <div className="flex-1 overflow-auto p-5">
              <table className="min-w-full divide-y divide-slate-200 text-xs border border-slate-200 rounded-lg overflow-hidden">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-4 py-3 text-left font-medium text-slate-500">规则名称</th>
                    <th className="px-4 py-3 text-left font-medium text-slate-500">触发错误码</th>
                    <th className="px-4 py-3 text-left font-medium text-slate-500">推送渠道</th>
                    <th className="px-4 py-3 text-left font-medium text-slate-500">状态</th>
                    <th className="px-4 py-3 text-left font-medium text-slate-500">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {db.alertRules.map((rule: AlertRule) => {
                    const channel = db.notifications.find((n) => n.id === rule.channelId);
                    return (
                      <tr key={rule.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-medium text-slate-900">{rule.name}</td>
                        <td className="px-4 py-3">
                          {rule.errorCodes.length === 0 ? (
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600">全部失败任务</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {rule.errorCodes.map((c: string) => (
                                <span key={c} className="px-1.5 py-0.5 rounded bg-red-50 text-red-700 font-mono text-[11px]">
                                  {c}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {channel ? `${channel.name} (${CHANNEL_TYPE_LABEL[channel.type]})` : `渠道 #${rule.channelId}`}
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => toggleAlertRule(rule.id)}
                            className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer ${
                              rule.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {rule.enabled ? '已启用' : '已停用'}
                          </button>
                        </td>
                        <td className="px-4 py-3 space-x-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setAlertForm({
                                id: rule.id,
                                name: rule.name,
                                errorCodes: [...rule.errorCodes],
                                channelId: rule.channelId,
                                enabled: rule.enabled,
                              });
                              setAlertModalOpen(true);
                            }}
                            className="text-slate-600 hover:text-blue-600 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit2 size={13} /> 编辑
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              deleteAlertRule(rule.id);
                              toast.success('告警规则已删除');
                            }}
                            className="text-slate-500 hover:text-red-600 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 size={13} /> 删除
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {db.alertRules.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-slate-400">
                        暂无告警规则，点击右上角新增
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {notifSubTab === 'logs' && (
            <div className="flex-1 overflow-auto p-5">
              <table className="min-w-full divide-y divide-slate-200 text-xs border border-slate-200 rounded-lg overflow-hidden">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-4 py-3 text-left font-medium text-slate-500">推送时间</th>
                    <th className="px-4 py-3 text-left font-medium text-slate-500">任务 ID</th>
                    <th className="px-4 py-3 text-left font-medium text-slate-500">业务线</th>
                    <th className="px-4 py-3 text-left font-medium text-slate-500">错误码</th>
                    <th className="px-4 py-3 text-left font-medium text-slate-500">通知渠道</th>
                    <th className="px-4 py-3 text-left font-medium text-slate-500">推送摘要</th>
                    <th className="px-4 py-3 text-left font-medium text-slate-500">状态</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {db.alertLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono text-slate-500 tabular-nums whitespace-nowrap">{log.sentAt}</td>
                      <td className="px-4 py-3 font-mono text-slate-800 whitespace-nowrap">{log.taskId}</td>
                      <td className="px-4 py-3 text-slate-700 whitespace-nowrap">{log.businessLine}</td>
                      <td className="px-4 py-3 font-mono text-red-700 whitespace-nowrap">{log.errorCode}</td>
                      <td className="px-4 py-3 text-slate-700 whitespace-nowrap">{log.channelName}</td>
                      <td className="px-4 py-3 text-slate-600 max-w-xs truncate" title={log.summary}>
                        {log.summary}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[11px]">已推送</span>
                      </td>
                    </tr>
                  ))}
                  {db.alertLogs.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-slate-400">
                        暂无告警推送记录，可在「任务管理」失败任务中触发推送
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* 检索栏 */}
          {notifSubTab === 'channels' && (
          <div className="px-5 py-3 border-b border-slate-100 bg-slate-50/60 flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={notifQueryId}
                onChange={(e) => {
                  setNotifQueryId(e.target.value);
                  setNotifPage(1);
                }}
                placeholder="通知 ID"
                className="h-8 pl-8 pr-3 w-36 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
              />
            </div>
            <input
              type="text"
              value={notifQueryName}
              onChange={(e) => {
                setNotifQueryName(e.target.value);
                setNotifPage(1);
              }}
              placeholder="通知名称模糊搜索"
              className="h-8 px-3 w-48 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
            />
            <select
              value={notifQueryType}
              onChange={(e) => {
                setNotifQueryType(e.target.value);
                setNotifPage(1);
              }}
              className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-blue-600"
            >
              <option value="">全部类型</option>
              <option value="feishu">飞书 API</option>
              <option value="dingtalk">钉钉 API</option>
              <option value="wecom">企微机器人</option>
              <option value="webhook">Webhook 通知</option>
            </select>
            <button
              type="button"
              onClick={() => {
                setNotifQueryId('');
                setNotifQueryName('');
                setNotifQueryType('');
                setNotifPage(1);
              }}
              className="h-8 px-3 text-xs text-slate-600 hover:text-slate-900 inline-flex items-center gap-1"
            >
              <RotateCcw size={13} /> 重置
            </button>
          </div>
          )}

          {notifSubTab === 'channels' && (
          <div className="flex-1 overflow-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 sticky top-0 z-10">
                <tr>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">ID</th>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">名称</th>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">类型</th>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">通知频率 (次/分钟)</th>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">创建人</th>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">创建时间</th>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {pagedNotifications.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-500 tabular-nums">#{row.id}</td>
                    <td className="px-5 py-3.5 font-medium text-slate-900">{row.name}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">{CHANNEL_TYPE_LABEL[row.type]}</td>
                    <td className="px-5 py-3.5 font-mono text-xs tabular-nums">
                      <span className="text-slate-900 font-medium">{row.usedPerMin}</span>
                      <span className="text-slate-400"> / {row.limitPerMin}</span>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">{row.creator}</td>
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-400 tabular-nums">{row.createdAt}</td>
                    <td className="px-5 py-3.5 text-xs space-x-3 whitespace-nowrap">
                      <button
                        type="button"
                        disabled={testingNotifId === row.id}
                        onClick={async () => {
                          setTestingNotifId(row.id);
                          try {
                            const res = await testNotificationChannel(runtimeMode, row.id);
                            if (res.ok) toast.success(res.message);
                            else toast.error(res.message);
                          } finally {
                            setTestingNotifId(null);
                          }
                        }}
                        className="text-blue-600 hover:underline inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                      >
                        <Send size={13} /> {testingNotifId === row.id ? '推送中...' : '测试'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openNotifDrawer('view', row)}
                        className="text-slate-600 hover:text-blue-600 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Eye size={14} /> 查看
                      </button>
                      <button
                        type="button"
                        onClick={() => openNotifDrawer('edit', row)}
                        className="text-slate-600 hover:text-blue-600 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit2 size={14} /> 编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteNotifId(row.id)}
                        className="text-slate-500 hover:text-red-600 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 size={14} /> 删除
                      </button>
                    </td>
                  </tr>
                ))}
                {pagedNotifications.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-14 text-center text-xs text-slate-400">
                      未找到符合条件的通知配置
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          )}

          {notifSubTab === 'channels' && (
          <DataTableFooter
            total={filteredNotifications.length}
            page={notifPage}
            pageSize={notifPageSize}
            onPageChange={setNotifPage}
            onPageSizeChange={setNotifPageSize}
          />
          )}

          {/* 告警规则新增/编辑弹窗 */}
          {alertModalOpen && (
            <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
              <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md shadow-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900">
                    {alertForm.id ? '编辑告警规则' : '新增告警规则'}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setAlertModalOpen(false)}
                    className="p-1 text-slate-400 hover:text-slate-600"
                  >
                    <X size={16} />
                  </button>
                </div>
                <div className="p-5 space-y-4 text-xs">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">规则名称</label>
                    <input
                      value={alertForm.name}
                      onChange={(e) => setAlertForm({ ...alertForm, name: e.target.value })}
                      placeholder="例如：模型限流与超时告警"
                      className="w-full h-9 px-3 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">绑定通知渠道</label>
                    <select
                      value={alertForm.channelId}
                      onChange={(e) => setAlertForm({ ...alertForm, channelId: Number(e.target.value) })}
                      className="w-full h-9 px-3 border border-slate-200 rounded-lg bg-white"
                    >
                      {db.notifications.map((n) => (
                        <option key={n.id} value={n.id}>
                          #{n.id} · {n.name} ({CHANNEL_TYPE_LABEL[n.type]})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1.5">
                      匹配错误码（不勾选表示匹配全部失败任务）
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {TASK_ERROR_CODES.map((ec) => {
                        const checked = alertForm.errorCodes.includes(ec.code);
                        return (
                          <label
                            key={ec.code}
                            className="flex items-center gap-1.5 px-2 py-1.5 rounded border border-slate-200 cursor-pointer hover:bg-slate-50"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setAlertForm({
                                  ...alertForm,
                                  errorCodes: e.target.checked
                                    ? [...alertForm.errorCodes, ec.code]
                                    : alertForm.errorCodes.filter((c) => c !== ec.code),
                                })
                              }
                            />
                            <span className="font-mono text-[11px] text-slate-700 truncate">{ec.code}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </div>
                <div className="px-5 py-3 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setAlertModalOpen(false)}
                    className="px-4 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!alertForm.name.trim()) {
                        toast.error('请填写告警规则名称');
                        return;
                      }
                      if (!alertForm.channelId) {
                        toast.error('请先选择通知渠道');
                        return;
                      }
                      upsertAlertRule({
                        id: alertForm.id,
                        name: alertForm.name.trim(),
                        errorCodes: alertForm.errorCodes,
                        channelId: alertForm.channelId,
                        enabled: alertForm.enabled,
                      });
                      toast.success(alertForm.id ? '告警规则已更新' : '已新增告警规则');
                      setAlertModalOpen(false);
                    }}
                    className="px-4 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                  >
                    保存规则
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 新增 / 编辑 / 查看 侧滑抽屉 */}
          {isNotifDrawerOpen && (
            <div className="fixed inset-0 z-50 flex justify-end">
              <div className="absolute inset-0 bg-slate-900/35" onClick={() => setIsNotifDrawerOpen(false)} />
              <div className="relative w-full max-w-[540px] bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
                  <h3 className="text-sm font-semibold text-slate-900">
                    {notifDrawerMode === 'create'
                      ? '新增通知渠道'
                      : notifDrawerMode === 'edit'
                      ? `编辑通知渠道 #${notifForm.id}`
                      : `查看通知渠道 #${notifForm.id}`}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setIsNotifDrawerOpen(false)}
                    className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100"
                  >
                    <X size={16} />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-6 space-y-5">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      <span className="text-red-500 mr-1">*</span>配置名称
                    </label>
                    <input
                      type="text"
                      disabled={isReadOnly}
                      value={notifForm.name}
                      onChange={(e) => {
                        setNotifForm({ ...notifForm, name: e.target.value });
                        setNotifErrors({ ...notifErrors, name: '' });
                      }}
                      placeholder="例如：核心业务线告警群"
                      className="w-full h-9 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 disabled:bg-slate-50"
                    />
                    {notifErrors.name && <p className="text-xs text-red-600 mt-1">{notifErrors.name}</p>}
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">通知类型</label>
                      <select
                        disabled={isReadOnly || notifDrawerMode === 'edit'}
                        value={notifForm.type}
                        onChange={(e) =>
                          setNotifForm({
                            ...notifForm,
                            type: e.target.value as NotificationChannelType,
                            config:
                              e.target.value === 'webhook'
                                ? {
                                    customBody: JSON.stringify(
                                      { event: '{{event_type}}', taskId: '{{task_id}}', errorCode: '{{error_code}}' },
                                      null,
                                      2
                                    ),
                                  }
                                : {},
                          })
                        }
                        className="w-full h-9 px-3 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-blue-600 disabled:bg-slate-50"
                      >
                        <option value="feishu">飞书 API</option>
                        <option value="dingtalk">钉钉 API</option>
                        <option value="wecom">企微机器人</option>
                        <option value="webhook">Webhook 通知</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">限流阈值 (次/分钟)</label>
                      <input
                        type="number"
                        min={1}
                        max={1000}
                        disabled={isReadOnly}
                        value={notifForm.limitPerMin}
                        onChange={(e) => setNotifForm({ ...notifForm, limitPerMin: Number(e.target.value) || 50 })}
                        className="w-full h-9 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 disabled:bg-slate-50"
                      />
                    </div>
                  </div>

                  <hr className="border-slate-100" />

                  {/* 飞书 API */}
                  {notifForm.type === 'feishu' && (
                    <div className="space-y-4">
                      {CHANNEL_DOC_LINKS.feishu && (
                        <div className="flex items-center justify-between px-3.5 py-2.5 rounded-lg bg-blue-50/70 border border-blue-200/80 text-xs">
                          <span className="text-slate-700">需在飞书开放平台创建企业自建应用并开通消息推送权限</span>
                          <a
                            href={CHANNEL_DOC_LINKS.feishu.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-blue-600 hover:underline font-medium inline-flex items-center gap-1 shrink-0 ml-2"
                          >
                            官方指引 <ExternalLink size={12} />
                          </a>
                        </div>
                      )}
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1.5">
                          <span className="text-red-500 mr-1">*</span>App ID
                        </label>
                        <input
                          disabled={isReadOnly}
                          value={notifForm.config.appId || ''}
                          onChange={(e) =>
                            setNotifForm({ ...notifForm, config: { ...notifForm.config, appId: e.target.value } })
                          }
                          placeholder="cli_xxxxxxxx"
                          className="w-full h-9 px-3 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 disabled:bg-slate-50"
                        />
                        {notifErrors.appId && <p className="text-xs text-red-600 mt-1">{notifErrors.appId}</p>}
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1.5">
                          <span className="text-red-500 mr-1">*</span>App Secret
                        </label>
                        <input
                          type={isReadOnly ? 'text' : 'password'}
                          disabled={isReadOnly}
                          value={notifForm.config.appSecret || ''}
                          onChange={(e) =>
                            setNotifForm({ ...notifForm, config: { ...notifForm.config, appSecret: e.target.value } })
                          }
                          placeholder="输入飞书应用密钥"
                          className="w-full h-9 px-3 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 disabled:bg-slate-50"
                        />
                        {notifErrors.appSecret && <p className="text-xs text-red-600 mt-1">{notifErrors.appSecret}</p>}
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1.5">Encrypt Key（可选）</label>
                        <input
                          disabled={isReadOnly}
                          value={notifForm.config.encryptKey || ''}
                          onChange={(e) =>
                            setNotifForm({ ...notifForm, config: { ...notifForm.config, encryptKey: e.target.value } })
                          }
                          placeholder="事件加密密钥"
                          className="w-full h-9 px-3 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 disabled:bg-slate-50"
                        />
                      </div>
                    </div>
                  )}

                  {/* 钉钉 API */}
                  {notifForm.type === 'dingtalk' && (
                    <div className="space-y-4">
                      {CHANNEL_DOC_LINKS.dingtalk && (
                        <div className="flex items-center justify-between px-3.5 py-2.5 rounded-lg bg-blue-50/70 border border-blue-200/80 text-xs">
                          <span className="text-slate-700">需在钉钉开发者后台获取应用凭证与机器人发送权限</span>
                          <a
                            href={CHANNEL_DOC_LINKS.dingtalk.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-blue-600 hover:underline font-medium inline-flex items-center gap-1 shrink-0 ml-2"
                          >
                            官方指引 <ExternalLink size={12} />
                          </a>
                        </div>
                      )}
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1.5">
                          <span className="text-red-500 mr-1">*</span>Client ID (AppKey)
                        </label>
                        <input
                          disabled={isReadOnly}
                          value={notifForm.config.clientId || ''}
                          onChange={(e) =>
                            setNotifForm({ ...notifForm, config: { ...notifForm.config, clientId: e.target.value } })
                          }
                          placeholder="dingxxxxxxxx"
                          className="w-full h-9 px-3 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 disabled:bg-slate-50"
                        />
                        {notifErrors.clientId && <p className="text-xs text-red-600 mt-1">{notifErrors.clientId}</p>}
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1.5">
                          <span className="text-red-500 mr-1">*</span>Client Secret (AppSecret)
                        </label>
                        <input
                          type={isReadOnly ? 'text' : 'password'}
                          disabled={isReadOnly}
                          value={notifForm.config.clientSecret || ''}
                          onChange={(e) =>
                            setNotifForm({
                              ...notifForm,
                              config: { ...notifForm.config, clientSecret: e.target.value },
                            })
                          }
                          placeholder="输入钉钉应用密钥"
                          className="w-full h-9 px-3 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 disabled:bg-slate-50"
                        />
                        {notifErrors.clientSecret && (
                          <p className="text-xs text-red-600 mt-1">{notifErrors.clientSecret}</p>
                        )}
                      </div>
                    </div>
                  )}

                  {/* 企微机器人 */}
                  {notifForm.type === 'wecom' && (
                    <div className="space-y-4">
                      {CHANNEL_DOC_LINKS.wecom && (
                        <div className="flex items-center justify-between px-3.5 py-2.5 rounded-lg bg-blue-50/70 border border-blue-200/80 text-xs">
                          <span className="text-slate-700">保存后自动生成回调地址，填入企业微信后台即可完成验签</span>
                          <a
                            href={CHANNEL_DOC_LINKS.wecom.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-blue-600 hover:underline font-medium inline-flex items-center gap-1 shrink-0 ml-2"
                          >
                            官方指引 <ExternalLink size={12} />
                          </a>
                        </div>
                      )}

                      {wecomJustSaved && notifForm.config.callbackUrl && (
                        <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2">
                          <CheckCircle2 size={15} className="text-emerald-600 shrink-0 mt-0.5" />
                          <div>
                            <div className="font-semibold">配置已保存，请复制下方回调地址完成企微后台绑定</div>
                            <div className="text-[11px] text-emerald-700 mt-0.5">
                              将 URL、Token 与 EncodingAESKey 填入企微自建应用「接收消息服务器配置」后点击保存即可验签生效。
                            </div>
                          </div>
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1.5">
                          <span className="text-red-500 mr-1">*</span>回调校验 Token
                        </label>
                        <input
                          disabled={isReadOnly}
                          value={notifForm.config.token || ''}
                          onChange={(e) =>
                            setNotifForm({ ...notifForm, config: { ...notifForm.config, token: e.target.value } })
                          }
                          placeholder="在企业微信管理后台随机生成"
                          className="w-full h-9 px-3 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 disabled:bg-slate-50"
                        />
                        {notifErrors.token && <p className="text-xs text-red-600 mt-1">{notifErrors.token}</p>}
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1.5">
                          <span className="text-red-500 mr-1">*</span>EncodingAESKey
                        </label>
                        <input
                          disabled={isReadOnly}
                          value={notifForm.config.aesKey || ''}
                          onChange={(e) =>
                            setNotifForm({ ...notifForm, config: { ...notifForm.config, aesKey: e.target.value } })
                          }
                          placeholder="43 位安全加密密钥"
                          className="w-full h-9 px-3 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 disabled:bg-slate-50"
                        />
                        {notifErrors.aesKey && <p className="text-xs text-red-600 mt-1">{notifErrors.aesKey}</p>}
                      </div>

                      {notifForm.config.callbackUrl ? (
                        <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-slate-700">企微接收消息回调地址</span>
                            <button
                              type="button"
                              onClick={() => copyText(notifForm.config.callbackUrl!, '回调地址')}
                              className="text-xs text-blue-600 hover:underline inline-flex items-center gap-1"
                            >
                              <Copy size={12} /> 复制地址
                            </button>
                          </div>
                          <p className="font-mono text-xs text-slate-700 break-all bg-white px-2.5 py-2 rounded border border-slate-200">
                            {notifForm.config.callbackUrl}
                          </p>
                        </div>
                      ) : (
                        <div className="p-3 rounded-lg bg-slate-50 border border-dashed border-slate-300 text-xs text-slate-500">
                          点击底部「保存配置」后，系统将自动生成专属企微回调地址并展示在此处。
                        </div>
                      )}

                      {/* 内置 SVG 企微回调配置指引图 */}
                      <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/70 space-y-2">
                        <p className="text-xs font-medium text-slate-700">企业微信回调配置流程示意图</p>
                        <svg viewBox="0 0 460 96" className="w-full h-auto" role="img" aria-label="企微回调配置流程">
                          <defs>
                            <marker
                              id="wecom-arrow"
                              viewBox="0 0 10 10"
                              refX="8"
                              refY="5"
                              markerWidth="6"
                              markerHeight="6"
                              orient="auto-start-reverse"
                            >
                              <path d="M 0 1 L 10 5 L 0 9 z" fill="#2563eb" />
                            </marker>
                          </defs>
                          <rect x="4" y="16" width="130" height="64" rx="8" fill="#ffffff" stroke="#cbd5e1" />
                          <text x="69" y="42" textAnchor="middle" fill="#0f172a" fontSize="11" fontWeight="600">1. 保存此配置</text>
                          <text x="69" y="60" textAnchor="middle" fill="#64748b" fontSize="10">自动生成回调 URL</text>
                          <path d="M138 48 L161 48" stroke="#2563eb" strokeWidth="1.5" markerEnd="url(#wecom-arrow)" />
                          <rect x="165" y="16" width="130" height="64" rx="8" fill="#ffffff" stroke="#cbd5e1" />
                          <text x="230" y="42" textAnchor="middle" fill="#0f172a" fontSize="11" fontWeight="600">2. 填入企微后台</text>
                          <text x="230" y="60" textAnchor="middle" fill="#64748b" fontSize="10">粘贴 URL / Token / AES</text>
                          <path d="M299 48 L322 48" stroke="#2563eb" strokeWidth="1.5" markerEnd="url(#wecom-arrow)" />
                          <rect x="326" y="16" width="130" height="64" rx="8" fill="#eff6ff" stroke="#93c5fd" />
                          <text x="391" y="42" textAnchor="middle" fill="#1d4ed8" fontSize="11" fontWeight="600">3. 验签即生效</text>
                          <text x="391" y="60" textAnchor="middle" fill="#3b82f6" fontSize="10">实时推送任务告警</text>
                        </svg>
                      </div>
                    </div>
                  )}

                  {/* Webhook 通知 */}
                  {notifForm.type === 'webhook' && (
                    <div className="space-y-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1.5">
                          <span className="text-red-500 mr-1">*</span>Webhook 接收地址
                        </label>
                        <input
                          disabled={isReadOnly}
                          value={notifForm.config.webhookUrl || ''}
                          onChange={(e) =>
                            setNotifForm({
                              ...notifForm,
                              config: { ...notifForm.config, webhookUrl: e.target.value },
                            })
                          }
                          placeholder="https://hooks.company.example/aibase"
                          className="w-full h-9 px-3 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 disabled:bg-slate-50"
                        />
                        {notifErrors.webhookUrl && (
                          <p className="text-xs text-red-600 mt-1">{notifErrors.webhookUrl}</p>
                        )}
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1.5">
                          自定义请求体模板 (JSON)
                        </label>
                        <textarea
                          rows={7}
                          disabled={isReadOnly}
                          value={notifForm.config.customBody || ''}
                          onChange={(e) =>
                            setNotifForm({
                              ...notifForm,
                              config: { ...notifForm.config, customBody: e.target.value },
                            })
                          }
                          className="w-full p-3 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 disabled:bg-slate-50 leading-relaxed"
                        />
                        {notifErrors.customBody && (
                          <p className="text-xs text-red-600 mt-1">{notifErrors.customBody}</p>
                        )}
                        <p className="text-[11px] text-slate-400 mt-1">
                          支持变量：<code className="text-slate-600">{'{{event_type}}'}</code> ·{' '}
                          <code className="text-slate-600">{'{{task_id}}'}</code> ·{' '}
                          <code className="text-slate-600">{'{{business_line}}'}</code> ·{' '}
                          <code className="text-slate-600">{'{{error_code}}'}</code> ·{' '}
                          <code className="text-slate-600">{'{{timestamp}}'}</code>
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsNotifDrawerOpen(false)}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                  >
                    {isReadOnly ? '关闭' : '取消'}
                  </button>
                  {!isReadOnly && (
                    <button
                      type="button"
                      onClick={handleSaveNotif}
                      className="px-5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                    >
                      保存配置
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          <ConfirmModal
            open={deleteNotifId !== null}
            title="删除通知配置"
            description="删除后，依赖该通道的任务异常与渠道告警将不再推送，此操作不可恢复。"
            onCancel={() => setDeleteNotifId(null)}
            onConfirm={() => {
              if (deleteNotifId !== null) {
                deleteNotification(deleteNotifId);
                toast.success('通知配置已删除');
              }
              setDeleteNotifId(null);
            }}
          />
        </div>
      </div>
    );
  }

  // === 3. 成员管理（受邀制注册） ===
  if (section === 'members') {
    return (
      <div className="h-full flex flex-col bg-[#F7F8FA] p-5 overflow-hidden">
        <div className="flex-1 flex flex-col bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setSection('hub')}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
              >
                <ArrowLeft size={15} />
              </button>
              <h2 className="text-base font-semibold text-slate-900">成员管理</h2>
            </div>
            <button
              type="button"
              onClick={() => {
                setInviteError('');
                setInviteOpen(true);
              }}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <UserPlus size={14} /> 邀请新成员
            </button>
          </div>

          <div className="px-5 py-3 border-b border-slate-100 bg-slate-50/60 flex items-center gap-3">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={memberSearch}
                onChange={(e) => {
                  setMemberSearch(e.target.value);
                  setMemberPage(1);
                }}
                placeholder="搜索姓名、邮箱或部门"
                className="h-8 pl-8 pr-3 w-64 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          <div className="flex-1 overflow-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 sticky top-0 z-10">
                <tr>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">成员姓名</th>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">企业邮箱</th>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">部门</th>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">角色</th>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">状态</th>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">最近登录</th>
                  <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {pagedMembers.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5 font-medium text-slate-900">{u.name}</td>
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-600">{u.email}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">{u.department}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">
                      {u.role === 'admin' ? '超级管理员' : u.role === 'operator' ? '平台运维/配置员' : '只读观察者'}
                    </td>
                    <td className="px-5 py-3.5 text-xs">
                      <span
                        className={
                          u.status === 'active'
                            ? 'text-emerald-700 font-medium'
                            : u.status === 'invited'
                            ? 'text-amber-700 font-medium'
                            : 'text-slate-400'
                        }
                      >
                        {u.status === 'active' ? '已激活' : u.status === 'invited' ? '待首次设密' : '已停用'}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-400 tabular-nums">
                      {u.lastLoginAt || '尚未登录'}
                    </td>
                    <td className="px-5 py-3.5 text-xs space-x-3 whitespace-nowrap">
                      {u.role !== 'admin' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              toggleUserStatus(u.id);
                              toast.success(u.status === 'disabled' ? '已重新启用该账号' : '已停用该账号');
                            }}
                            className="text-blue-600 hover:underline"
                          >
                            {u.status === 'disabled' ? '启用' : '停用'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteUserId(u.id)}
                            className="text-slate-500 hover:text-red-600 inline-flex items-center gap-0.5"
                          >
                            <Trash2 size={13} /> 删除
                          </button>
                        </>
                      ) : (
                        <span className="text-slate-400 inline-flex items-center gap-1">
                          <Shield size={12} /> 默认管理员
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
                {pagedMembers.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-xs text-slate-400">
                      未找到匹配的成员账号
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <DataTableFooter
            total={filteredMembers.length}
            page={memberPage}
            pageSize={memberPageSize}
            onPageChange={setMemberPage}
            onPageSizeChange={setMemberPageSize}
          />
        </div>

        <ConfirmModal
          open={deleteUserId !== null}
          title="删除成员账号"
          description="删除后该成员将无法再登录 AIbase 控制台，若需重新访问需由管理员重新发送邀请。"
          onCancel={() => setDeleteUserId(null)}
          onConfirm={() => {
            if (deleteUserId) {
              deleteUser(deleteUserId);
              toast.success('成员账号已移除');
            }
            setDeleteUserId(null);
          }}
        />

        {/* 邀请弹窗 */}
        {inviteOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-slate-900/40" onClick={() => setInviteOpen(false)} />
            <form
              onSubmit={handleInviteSubmit}
              className="relative bg-white w-full max-w-[440px] rounded-xl border border-slate-200 shadow-xl overflow-hidden"
            >
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">邀请新成员加入 AIbase</h3>
                <button
                  type="button"
                  onClick={() => setInviteOpen(false)}
                  className="p-1 text-slate-400 hover:text-slate-600"
                >
                  <X size={16} />
                </button>
              </div>
              <div className="p-5 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    <span className="text-red-500 mr-1">*</span>企业邮箱
                  </label>
                  <input
                    type="email"
                    value={inviteForm.email}
                    onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })}
                    placeholder="member@company.example"
                    className="w-full h-9 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      <span className="text-red-500 mr-1">*</span>姓名
                    </label>
                    <input
                      type="text"
                      value={inviteForm.name}
                      onChange={(e) => setInviteForm({ ...inviteForm, name: e.target.value })}
                      placeholder="成员姓名"
                      className="w-full h-9 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">所属部门</label>
                    <input
                      type="text"
                      value={inviteForm.department}
                      onChange={(e) => setInviteForm({ ...inviteForm, department: e.target.value })}
                      placeholder="如：增长运营部"
                      className="w-full h-9 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">角色权限</label>
                  <select
                    value={inviteForm.role}
                    onChange={(e) => setInviteForm({ ...inviteForm, role: e.target.value as UserAccount['role'] })}
                    className="w-full h-9 px-3 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-blue-600"
                  >
                    <option value="operator">平台运维</option>
                    <option value="viewer">只读成员</option>
                    <option value="admin">超级管理员</option>
                  </select>
                </div>
                {inviteError && (
                  <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                    {inviteError}
                  </p>
                )}
              </div>
              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setInviteOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                >
                  发送邀请
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // === 4. 数据持久化与快照管理 ===
  return (
    <div className="h-full overflow-y-auto bg-[#F7F8FA] p-6">
      <div className="max-w-4xl mx-auto space-y-5">
        <div className="flex items-center gap-3 pb-4 border-b border-slate-200">
          <button
            type="button"
            onClick={() => setSection('hub')}
            className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
          >
            <ArrowLeft size={15} />
          </button>
          <h2 className="text-base font-semibold text-slate-900">数据备份与恢复</h2>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-100">
            <div>
              <div className="text-xs text-slate-500">当前存储模式</div>
              <div className="text-sm font-semibold text-slate-900 mt-1 flex items-center gap-2">
                <CheckCircle2 size={15} className="text-emerald-600" />
                {runtimeMode === 'production'
                  ? '生产服务端持久化存储（敏感密钥已启用 AES-256-GCM 静态加密）'
                  : localDirStatus.bound && localDirStatus.dirName
                  ? `Demo 本地目录持久化（${localDirStatus.dirName}/aibase-demo-db.json）`
                  : 'Demo 浏览器本地数据库（IndexedDB）'}
              </div>
              <p className="text-xs text-slate-400 mt-1 font-mono tabular-nums">
                最近同步时间：{db.updatedAt} · Schema v{db.version}
              </p>
            </div>
          </div>

          {runtimeMode === 'demo' && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                    <FolderOpen size={14} className="text-blue-600" />
                    本地数据目录绑定（Demo 独立持久化）
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {localDirStatus.bound
                      ? `已绑定目录「${localDirStatus.dirName}」，每次变更将自动写入 aibase-demo-db.json${
                          localDirStatus.lastSyncedAt ? `（上次同步 ${localDirStatus.lastSyncedAt}）` : ''
                        }`
                      : '可选择一个本机文件夹保存全部 Demo 数据；未绑定时默认安全保存在浏览器 IndexedDB 中。'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={dirBusy}
                    onClick={async () => {
                      setDirBusy(true);
                      try {
                        const res = await bindLocalDir();
                        if (res.ok) {
                          toast.success(
                            res.loadedFromDir
                              ? `已绑定目录「${res.dirName}」并恢复该目录中的历史数据`
                              : `已绑定目录「${res.dirName}」，当前数据已写入 aibase-demo-db.json`
                          );
                        } else if (res.error) {
                          toast.error(res.error);
                        }
                      } finally {
                        setDirBusy(false);
                      }
                    }}
                    className="px-3.5 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                  >
                    <FolderOpen size={13} />
                    {localDirStatus.bound ? '更换本地目录' : '选择本地数据目录'}
                  </button>

                  {localDirStatus.bound && localDirStatus.permission !== 'granted' && (
                    <button
                      type="button"
                      disabled={dirBusy}
                      onClick={async () => {
                        setDirBusy(true);
                        try {
                          const res = await reauthorizeLocalDir();
                          if (res.ok) toast.success('目录读写授权已恢复并同步');
                          else toast.error(res.error || '重新授权失败');
                        } finally {
                          setDirBusy(false);
                        }
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 cursor-pointer"
                    >
                      重新授权
                    </button>
                  )}

                  {localDirStatus.bound && localDirStatus.permission === 'granted' && (
                    <button
                      type="button"
                      disabled={dirBusy}
                      onClick={async () => {
                        setDirBusy(true);
                        try {
                          const res = await syncNowToLocalDir();
                          if (res.ok) toast.success('已立即同步最新快照到本地目录');
                          else toast.error(res.error || '目录同步失败');
                        } finally {
                          setDirBusy(false);
                        }
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                    >
                      立即同步
                    </button>
                  )}

                  {localDirStatus.bound && (
                    <button
                      type="button"
                      disabled={dirBusy}
                      onClick={async () => {
                        await unbindLocalDir();
                        toast.success('已解除本地目录绑定，已切回浏览器 IndexedDB 存储');
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-lg hover:text-red-600 hover:border-red-200 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Unlink size={12} /> 解绑
                    </button>
                  )}
                </div>
              </div>
              {!localDirStatus.supported && (
                <div className="text-[11px] text-amber-700 bg-amber-50/80 border border-amber-200/80 rounded-lg px-3 py-2">
                  当前浏览器或受限内嵌容器未开放本地文件夹选择接口（showDirectoryPicker），请独立标签页在 Chrome / Edge 中打开即可绑定本地目录，或使用下方 JSON 导出/导入。
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
            {[
              { label: '业务线', count: db.businessLines.length },
              { label: 'AI 能力', count: db.capabilities.length },
              {
                label: '全部应用',
                count: db.simpleApps.length + db.workflowApps.length + db.pipelineApps.length + db.chatApps.length,
              },
              { label: '任务记录', count: db.tasks.length },
            ].map((item) => (
              <div key={item.label} className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/70">
                <div className="text-xl font-bold text-slate-900 font-mono tabular-nums">{item.count}</div>
                <div className="text-xs text-slate-500 mt-0.5">{item.label}</div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => {
                exportSnapshot();
                toast.success('已导出当前整库 JSON 快照');
              }}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5"
            >
              <Download size={14} /> 导出整库快照 (JSON)
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5"
            >
              <Upload size={14} /> 导入恢复快照
            </button>
            <input ref={fileInputRef} type="file" accept="application/json" className="hidden" onChange={handleImportFile} />
            <button
              type="button"
              onClick={() => setResetConfirmOpen(true)}
              className="ml-auto px-4 py-2 text-xs font-medium text-red-600 bg-white border border-red-200 rounded-lg hover:bg-red-50 inline-flex items-center gap-1.5"
            >
              <RefreshCw size={14} /> 恢复默认配置
            </button>
          </div>
        </div>

        <StorageArchitecturePanel runtimeMode={runtimeMode} />
      </div>

      <ConfirmModal
        open={resetConfirmOpen}
        title="恢复默认配置"
        description="确定将当前数据恢复为初始默认配置吗？所有新增的应用、业务线、模型配置和任务记录都将被重置。"
        confirmLabel="确认恢复"
        onCancel={() => setResetConfirmOpen(false)}
        onConfirm={async () => {
          await resetAllData();
          setResetConfirmOpen(false);
          toast.success('已恢复默认配置');
        }}
      />
    </div>
  );
}
