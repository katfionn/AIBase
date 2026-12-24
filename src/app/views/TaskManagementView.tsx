import React, { useMemo, useState } from 'react';
import {
  Search,
  RotateCcw,
  Copy,
  RefreshCw,
  Eye,
  Clock,
  CheckCircle2,
  XCircle,
  X,
  ArrowUpRight,
  Database,
  Bell,
  ClipboardCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { usePlatform } from '../store/platformStore';
import { TASK_ERROR_CODES, type AppType, type DatasetSample, type TaskRecord, type TaskStatus } from '../types/platform';
import { DataTableFooter } from '../components/platform/DataTableFooter';
import { inferModalityFromModel } from '../utils/multimodalEvaluation';

const APP_TYPE_LABEL: Record<AppType, string> = {
  simple: '简单应用',
  workflow: '工作流应用',
  pipeline: '管道流应用',
  chat: '对话型应用',
};

export function TaskManagementView() {
  const {
    db,
    retryFailedTask,
    flowTaskToDataset,
    dispatchTaskAlert,
    refreshFromServer,
    launchEvaluationWithIntent,
  } = usePlatform();
  const [activeTab, setActiveTab] = useState<TaskStatus>('completed');
  const [refreshing, setRefreshing] = useState(false);

  // 6 维精确检索条件
  const [taskIdQuery, setTaskIdQuery] = useState('');
  const [dateQuery, setDateQuery] = useState('');
  const [bizQuery, setBizQuery] = useState('');
  const [errorCodeQuery, setErrorCodeQuery] = useState('');
  const [appNameQuery, setAppNameQuery] = useState('');
  const [appTypeQuery, setAppTypeQuery] = useState<'' | AppType>('');

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [detailTask, setDetailTask] = useState<TaskRecord | null>(null);
  const [detailTab, setDetailTab] = useState<'overview' | 'request' | 'response' | 'security'>('overview');
  const [flowTask, setFlowTask] = useState<TaskRecord | null>(null);
  const [flowDatasetId, setFlowDatasetId] = useState('');
  const [flowOutput, setFlowOutput] = useState('');
  const [flowRejected, setFlowRejected] = useState('');
  const [flowQuality, setFlowQuality] = useState<DatasetSample['quality']>('gold');

  const counts = useMemo(() => {
    let processing = 0;
    let completed = 0;
    let failed = 0;
    for (const t of db.tasks) {
      if (t.status === 'processing') processing += 1;
      else if (t.status === 'completed') completed += 1;
      else failed += 1;
    }
    return { processing, completed, failed };
  }, [db.tasks]);

  const bizLineOptions = useMemo(() => {
    const set = new Set<string>(['平台调试']);
    for (const b of db.businessLines) set.add(b.name);
    for (const t of db.tasks) set.add(t.businessLine);
    return Array.from(set);
  }, [db.businessLines, db.tasks]);

  const filteredTasks = useMemo(() => {
    const idQ = taskIdQuery.trim().toLowerCase();
    const dtQ = dateQuery.trim().toLowerCase();
    const bizQ = bizQuery.trim().toLowerCase();
    const appQ = appNameQuery.trim().toLowerCase();

    return db.tasks
      .filter((t) => t.status === activeTab)
      .filter((t) => (!idQ || t.id.toLowerCase().includes(idQ)))
      .filter((t) => (!dtQ || t.createTime.toLowerCase().startsWith(dtQ) || t.createTime.toLowerCase().includes(dtQ)))
      .filter((t) => (!bizQ || t.businessLine.toLowerCase().includes(bizQ)))
      .filter((t) => (activeTab !== 'failed' || !errorCodeQuery || t.errorCode === errorCodeQuery))
      .filter((t) => (!appQ || t.appName.toLowerCase().includes(appQ)))
      .filter((t) => (!appTypeQuery || t.appType === appTypeQuery))
      .sort((a, b) => b.createTime.localeCompare(a.createTime));
  }, [db.tasks, activeTab, taskIdQuery, dateQuery, bizQuery, errorCodeQuery, appNameQuery, appTypeQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredTasks.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedTasks = filteredTasks.slice((safePage - 1) * pageSize, safePage * pageSize);

  const handleResetFilters = () => {
    setTaskIdQuery('');
    setDateQuery('');
    setBizQuery('');
    setErrorCodeQuery('');
    setAppNameQuery('');
    setAppTypeQuery('');
    setPage(1);
  };

  const handleCopyError = async (task: TaskRecord) => {
    const text = `任务ID: ${task.id} | 报错代码: ${task.errorCode || 'UNKNOWN'}${task.errorMessage ? ` | 详情: ${task.errorMessage}` : ''}`;
    try {
      await navigator.clipboard.writeText(text);
      toast.success('已复制失败排查信息', { description: `${task.id} · ${task.errorCode || 'UNKNOWN'}` });
    } catch {
      toast.success('已生成失败排查摘要', { description: text });
    }
  };

  const handleRetryTask = (task: TaskRecord) => {
    const created = retryFailedTask(task.id);
    if (!created) {
      toast.error('未找到原任务记录');
      return;
    }
    toast.success(`已发起重试（新任务 ${created.id}）`);
    setActiveTab('processing');
    setErrorCodeQuery('');
    setPage(1);
  };

  const openFlowModal = (task: TaskRecord) => {
    if (db.datasets.length === 0) {
      toast.error('请先在「数据管理 - 数据集」中创建数据集');
      return;
    }
    setFlowTask(task);
    setFlowDatasetId(task.exportedDatasetId || db.datasets[0].id);
    setFlowOutput(task.outputSummary || '');
    setFlowRejected(task.errorMessage || '');
    setFlowQuality('gold');
  };

  const handleConfirmFlow = () => {
    if (!flowTask || !flowDatasetId) return;
    flowTaskToDataset(flowTask.id, flowDatasetId, {
      output: flowOutput.trim() || flowTask.outputSummary,
      rejectedOutput: flowRejected.trim() || undefined,
      quality: flowQuality,
    });
    const dsName = db.datasets.find((d) => d.id === flowDatasetId)?.name || flowDatasetId;
    toast.success(`已回流至数据集「${dsName}」`);
    setFlowTask(null);
  };

  const handleDispatchAlert = (task: TaskRecord) => {
    const logs = dispatchTaskAlert(task);
    if (logs.length === 0) {
      toast.error('未匹配到可用的通知渠道，请先在「系统设置 - 通知设置」中配置告警渠道');
      return;
    }
    toast.success(`已推送至 ${logs.length} 个通知渠道`, {
      description: logs.map((l) => l.channelName).join('、'),
    });
  };

  const tabs: { id: TaskStatus; label: string; count: number; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'processing', label: '进行中', count: counts.processing, icon: Clock },
    { id: 'completed', label: '已完成', count: counts.completed, icon: CheckCircle2 },
    { id: 'failed', label: '已失败', count: counts.failed, icon: XCircle },
  ];

  return (
    <div className="space-y-4">
      {/* 顶部标题与状态 Tab */}
      <div className="bg-white border border-[#E5E7EB] rounded-lg px-5 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
          <h1 className="text-base font-semibold text-[#111827]">任务管理</h1>
          <div className="flex items-center gap-4 text-xs tabular-nums">
            <span className="text-[#4B5563]">
              总任务 <strong className="text-[#111827] font-semibold">{db.tasks.length}</strong>
            </span>
            <span className="text-[#4B5563]">
              成功率{' '}
              <strong className="text-[#059669] font-semibold">
                {db.tasks.length > 0 ? Math.round((counts.completed / db.tasks.length) * 100) : 100}%
              </strong>
            </span>
            <button
              type="button"
              disabled={refreshing}
              onClick={async () => {
                setRefreshing(true);
                try {
                  await refreshFromServer();
                  toast.success('已同步最新调用任务记录');
                } finally {
                  setRefreshing(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-[#D1D5DB] rounded bg-white text-[#374151] hover:bg-[#F9FAFB] cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              刷新
            </button>
          </div>
        </div>

        <div className="flex items-center gap-6 border-t border-[#F3F4F6]">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  if (tab.id !== 'failed') setErrorCodeQuery('');
                  setPage(1);
                }}
                className={`relative flex items-center gap-2 py-3 text-sm font-medium transition-colors cursor-pointer ${
                  active ? 'text-[#2563EB]' : 'text-[#4B5563] hover:text-[#111827]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded text-xs tabular-nums ${
                    active
                      ? 'bg-[#EFF6FF] text-[#2563EB]'
                      : tab.id === 'failed' && tab.count > 0
                        ? 'bg-[#FEF2F2] text-[#DC2626]'
                        : 'bg-[#F3F4F6] text-[#6B7280]'
                  }`}
                >
                  {tab.count}
                </span>
                {active && <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#2563EB]" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* 多维精确过滤栏 */}
      <div className="bg-white border border-[#E5E7EB] rounded-lg p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div>
            <label className="block text-xs text-[#6B7280] mb-1">任务 ID</label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                value={taskIdQuery}
                onChange={(e) => {
                  setTaskIdQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="如 TSK-2026..."
                className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-[#D1D5DB] rounded focus:outline-none focus:border-[#2563EB]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-[#6B7280] mb-1">创建日期</label>
            <input
              type="date"
              value={dateQuery}
              onChange={(e) => {
                setDateQuery(e.target.value);
                setPage(1);
              }}
              className="w-full px-2.5 py-1.5 text-xs border border-[#D1D5DB] rounded bg-white focus:outline-none focus:border-[#2563EB]"
            />
          </div>

          <div>
            <label className="block text-xs text-[#6B7280] mb-1">业务线</label>
            <select
              value={bizQuery}
              onChange={(e) => {
                setBizQuery(e.target.value);
                setPage(1);
              }}
              className="w-full px-2.5 py-1.5 text-xs border border-[#D1D5DB] rounded bg-white focus:outline-none focus:border-[#2563EB]"
            >
              <option value="">全部业务线</option>
              {bizLineOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-[#6B7280] mb-1">应用名称</label>
            <input
              value={appNameQuery}
              onChange={(e) => {
                setAppNameQuery(e.target.value);
                setPage(1);
              }}
              placeholder="模糊搜索应用名"
              className="w-full px-2.5 py-1.5 text-xs border border-[#D1D5DB] rounded focus:outline-none focus:border-[#2563EB]"
            />
          </div>

          <div>
            <label className="block text-xs text-[#6B7280] mb-1">应用类型</label>
            <select
              value={appTypeQuery}
              onChange={(e) => {
                setAppTypeQuery(e.target.value as '' | AppType);
                setPage(1);
              }}
              className="w-full px-2.5 py-1.5 text-xs border border-[#D1D5DB] rounded bg-white focus:outline-none focus:border-[#2563EB]"
            >
              <option value="">全部类型</option>
              <option value="simple">简单应用</option>
              <option value="workflow">工作流应用</option>
              <option value="pipeline">管道流应用</option>
              <option value="chat">对话型应用</option>
            </select>
          </div>

          {activeTab === 'failed' ? (
            <div>
              <label className="block text-xs text-[#6B7280] mb-1">报错代码</label>
              <div className="flex items-center gap-2">
                <select
                  value={errorCodeQuery}
                  onChange={(e) => {
                    setErrorCodeQuery(e.target.value);
                    setPage(1);
                  }}
                  className="flex-1 min-w-0 px-2.5 py-1.5 text-xs border border-[#D1D5DB] rounded bg-white focus:outline-none focus:border-[#2563EB]"
                >
                  <option value="">全部报错码</option>
                  {TASK_ERROR_CODES.map((ec) => (
                    <option key={ec.code} value={ec.code}>
                      {ec.code}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleResetFilters}
                  title="重置筛选"
                  className="px-2.5 py-1.5 text-xs border border-[#D1D5DB] rounded text-[#4B5563] hover:bg-[#F9FAFB] flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  重置
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-end">
              <button
                type="button"
                onClick={handleResetFilters}
                title="重置筛选"
                className="px-3 py-1.5 text-xs border border-[#D1D5DB] rounded text-[#4B5563] hover:bg-[#F9FAFB] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                重置筛选
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 数据表格（严格按 PRD 字段顺序） */}
      <div className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F9FAFB] border-b border-[#E5E7EB] text-xs font-medium text-[#4B5563]">
                <th className="py-3 px-4">任务 ID</th>
                <th className="py-3 px-4">创建时间</th>
                <th className="py-3 px-4">应用类型</th>
                <th className="py-3 px-4">应用名称</th>
                <th className="py-3 px-4">业务线</th>
                {activeTab === 'failed' && <th className="py-3 px-4">报错代码</th>}
                <th className="py-3 px-4">耗时</th>
                <th className="py-3 px-4 text-left">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3F4F6] text-sm">
              {pagedTasks.length === 0 ? (
                <tr>
                  <td colSpan={activeTab === 'failed' ? 8 : 7} className="py-12 text-center text-xs text-[#6B7280]">
                    当前条件下暂无{activeTab === 'processing' ? '进行中' : activeTab === 'completed' ? '已完成' : '已失败'}任务
                  </td>
                </tr>
              ) : (
                pagedTasks.map((task) => (
                  <tr key={task.id} className="hover:bg-[#F9FAFB] transition-colors">
                    <td className="py-3 px-4 font-mono text-xs text-[#111827] whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span>{task.id}</span>
                        {task.retriedFromTaskId && (
                          <span className="px-1.5 py-0.5 text-[10px] rounded bg-[#EFF6FF] text-[#2563EB] font-sans">
                            重试
                          </span>
                        )}
                        {task.exportedDatasetId && (
                          <span className="px-1.5 py-0.5 text-[10px] rounded bg-[#ECFDF5] text-[#059669] font-sans">
                            已回流
                          </span>
                        )}
                        {task.alertSent && (
                          <span className="px-1.5 py-0.5 text-[10px] rounded bg-[#FEF2F2] text-[#DC2626] font-sans">
                            已告警
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#6B7280] tabular-nums whitespace-nowrap">{task.createTime}</td>
                    <td className="py-3 px-4 text-xs text-[#4B5563] whitespace-nowrap">
                      <span className="inline-block px-2 py-0.5 rounded bg-[#F3F4F6] text-[#374151]">
                        {APP_TYPE_LABEL[task.appType]}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs font-medium text-[#111827] whitespace-nowrap">{task.appName}</td>
                    <td className="py-3 px-4 text-xs text-[#374151] whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-xs ${
                          task.businessLine === '平台调试'
                            ? 'bg-[#F3F4F6] text-[#374151] font-medium'
                            : 'bg-[#EFF6FF] text-[#1D4ED8]'
                        }`}
                      >
                        {task.businessLine}
                      </span>
                    </td>
                    {activeTab === 'failed' && (
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="font-mono text-xs px-2 py-0.5 rounded bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA]">
                          {task.errorCode || 'ERR_UNKNOWN'}
                        </span>
                      </td>
                    )}
                    <td className="py-3 px-4 text-xs text-[#4B5563] tabular-nums whitespace-nowrap">
                      {task.status === 'processing' ? '执行中...' : task.durationMs ? `${task.durationMs} ms` : '—'}
                    </td>
                    <td className="py-3 px-4 text-left whitespace-nowrap">
                      <div className="flex items-center gap-3 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setDetailTask(task);
                            setDetailTab('overview');
                          }}
                          className="text-[#2563EB] hover:text-[#1D4ED8] font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          调用详情
                        </button>
                        {activeTab !== 'processing' && (
                          <button
                            type="button"
                            onClick={() => openFlowModal(task)}
                            className="text-[#4F46E5] hover:text-[#4338CA] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Database className="w-3.5 h-3.5" />
                            回流数据集
                          </button>
                        )}
                        {activeTab === 'failed' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleDispatchAlert(task)}
                              className="text-[#D97706] hover:text-[#B45309] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Bell className="w-3.5 h-3.5" />
                              推送告警
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyError(task)}
                              className="text-[#4B5563] hover:text-[#111827] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              复制错误
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRetryTask(task)}
                              className="text-[#059669] hover:text-[#047857] font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              重试
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <DataTableFooter
          total={filteredTasks.length}
          page={safePage}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      </div>

      {/* 全链路调用详情追踪抽屉 */}
      {detailTask && (
        <div className="fixed inset-0 z-50 bg-black/40 flex justify-end">
          <div className="bg-white border-l border-[#E5E7EB] w-full max-w-3xl h-full shadow-2xl flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E5E7EB]">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="text-sm font-semibold text-[#111827]">调用全链路追踪</span>
                <span className="font-mono text-xs text-[#6B7280]">{detailTask.id}</span>
                {detailTask.trace && (
                  <span
                    className={`px-2 py-0.5 rounded font-mono text-[11px] font-medium ${
                      detailTask.trace.httpStatus < 400
                        ? 'bg-[#ECFDF5] text-[#059669]'
                        : 'bg-[#FEF2F2] text-[#DC2626]'
                    }`}
                  >
                    HTTP {detailTask.trace.httpStatus}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {detailTask.trace && (
                  <button
                    type="button"
                    onClick={() => {
                      const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
                      const cmd = `curl -X ${detailTask.trace!.httpMethod} "${origin}${detailTask.trace!.endpoint}" \\\n  -H "Authorization: Bearer <API_TOKEN>" \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify(detailTask.trace!.requestPayload)}'`;
                      void navigator.clipboard.writeText(cmd);
                      toast.success('已复制复现 cURL 命令');
                    }}
                    className="px-2.5 py-1 text-xs border border-[#D1D5DB] rounded bg-white text-[#374151] hover:bg-[#F9FAFB] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" /> 复制 cURL
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDetailTask(null)}
                  className="p-1 text-[#6B7280] hover:text-[#111827] rounded cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* 四标签页切换 */}
            <div className="px-6 border-b border-[#E5E7EB] bg-[#F9FAFB] flex items-center gap-5 text-xs">
              {[
                { id: 'overview', label: '概览与链路耗时' },
                { id: 'request', label: '请求报文 JSON' },
                { id: 'response', label: '响应产物 JSON' },
                { id: 'security', label: '安全风控与检索追踪' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setDetailTab(t.id as any)}
                  className={`py-2.5 border-b-2 font-medium cursor-pointer transition-colors ${
                    detailTab === t.id
                      ? 'border-[#2563EB] text-[#2563EB]'
                      : 'border-transparent text-[#6B7280] hover:text-[#111827]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
              {detailTab === 'overview' && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-[#F9FAFB] border border-[#E5E7EB] rounded-lg p-4">
                    <div>
                      <div className="text-[#6B7280]">请求 ID</div>
                      <div className="text-[#111827] font-mono mt-0.5">{detailTask.trace?.requestId || '—'}</div>
                    </div>
                    <div>
                      <div className="text-[#6B7280]">调用端点</div>
                      <div className="text-[#111827] font-mono mt-0.5 break-all">
                        {detailTask.trace ? `${detailTask.trace.httpMethod} ${detailTask.trace.endpoint}` : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#6B7280]">调用来源 / IP</div>
                      <div className="text-[#111827] font-mono mt-0.5">
                        {detailTask.trace?.authSource === 'api_token'
                          ? '业务线 API'
                          : detailTask.trace?.authSource === 'deployment_test'
                          ? '部署实测'
                          : detailTask.trace?.authSource === 'business_portal'
                          ? '业务端门户'
                          : '控制台调试'}
                        {detailTask.trace?.clientIp ? ` · ${detailTask.trace.clientIp}` : ''}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#6B7280]">所属应用</div>
                      <div className="text-[#111827] font-medium mt-0.5">
                        {detailTask.appName} ({APP_TYPE_LABEL[detailTask.appType]})
                      </div>
                    </div>
                    <div>
                      <div className="text-[#6B7280]">归属业务线</div>
                      <div className="text-[#111827] font-medium mt-0.5">{detailTask.businessLine}</div>
                    </div>
                    <div>
                      <div className="text-[#6B7280]">创建时间</div>
                      <div className="text-[#111827] tabular-nums mt-0.5">{detailTask.createTime}</div>
                    </div>
                    <div>
                      <div className="text-[#6B7280]">调用模型</div>
                      <div className="text-[#111827] font-mono mt-0.5">{detailTask.modelId || '—'}</div>
                    </div>
                    <div>
                      <div className="text-[#6B7280]">路由渠道 / 节点</div>
                      <div className="text-[#111827] mt-0.5">
                        {detailTask.trace?.channelName || '默认路由'}
                        {detailTask.trace?.nodeHost ? ` (${detailTask.trace.nodeHost})` : ''}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#6B7280]">成本消耗</div>
                      <div className="text-[#111827] tabular-nums mt-0.5">{detailTask.estimatedCredits || 0} 积分</div>
                    </div>
                  </div>

                  {/* 耗时与 Token 拆解 */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="border border-[#E5E7EB] rounded-lg p-3">
                      <div className="text-[#6B7280]">总耗时</div>
                      <div className="text-base font-semibold text-[#111827] font-mono tabular-nums mt-1">
                        {detailTask.durationMs ? `${detailTask.durationMs}ms` : '处理中'}
                      </div>
                    </div>
                    <div className="border border-[#E5E7EB] rounded-lg p-3">
                      <div className="text-[#6B7280]">首字延迟 TTFT</div>
                      <div className="text-base font-semibold text-[#2563EB] font-mono tabular-nums mt-1">
                        {detailTask.trace?.ttftMs ? `${detailTask.trace.ttftMs}ms` : '—'}
                      </div>
                    </div>
                    <div className="border border-[#E5E7EB] rounded-lg p-3">
                      <div className="text-[#6B7280]">风控 / 检索耗时</div>
                      <div className="text-base font-semibold text-[#111827] font-mono tabular-nums mt-1">
                        {detailTask.trace?.guardrailMs ?? 0}ms / {detailTask.trace?.retrievalMs ?? 0}ms
                      </div>
                    </div>
                    <div className="border border-[#E5E7EB] rounded-lg p-3">
                      <div className="text-[#6B7280]">Prompt / Completion</div>
                      <div className="text-sm font-semibold text-[#111827] font-mono tabular-nums mt-1">
                        {detailTask.trace
                          ? `${detailTask.trace.promptTokens} / ${detailTask.trace.completionTokens}`
                          : `${detailTask.estimatedTokens || 0}`}
                      </div>
                    </div>
                  </div>

                  {detailTask.modelSnapshot && (
                    <div className="border border-[#E5E7EB] bg-[#F9FAFB] rounded-lg p-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="font-semibold text-[#111827]">
                          调用时刻模型快照 · <span className="font-mono">{detailTask.modelSnapshot.id}</span>
                        </span>
                        <span className="px-2 py-0.5 rounded bg-[#EFF6FF] text-[#1D4ED8] text-[10px] font-medium">
                          历史快照 · 不可变
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#4B5563]">
                        <span>别名：{detailTask.modelSnapshot.alias}</span>
                        <span>厂商：{detailTask.modelSnapshot.provider}</span>
                        <span>{detailTask.modelSnapshot.isOpenSource ? '开源模型' : '闭源模型'}</span>
                        <span className="font-mono">记录时间：{detailTask.modelSnapshot.capturedAt}</span>
                      </div>
                      {Object.keys(detailTask.modelSnapshot.activeHyperparams || {}).length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {Object.entries(detailTask.modelSnapshot.activeHyperparams || {}).map(([k, v]) => (
                            <span
                              key={k}
                              className="px-2 py-0.5 rounded bg-white border border-[#E5E7EB] font-mono text-[10px] text-[#374151]"
                            >
                              {k}={typeof v === 'object' ? JSON.stringify(v) : String(v)}
                            </span>
                          ))}
                        </div>
                      )}
                      {detailTask.trace?.enforcedLockedParams && detailTask.trace.enforcedLockedParams.length > 0 && (
                        <div className="text-[11px] text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded px-2.5 py-1.5">
                          运行时已强制生效的模型锁定参数：
                          <span className="font-mono ml-1">
                            {detailTask.trace.enforcedLockedParams.join(', ')}
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {detailTask.retriedFromTaskId && (
                    <div className="flex items-center gap-1.5 text-[#2563EB] bg-[#EFF6FF] border border-[#BFDBFE] rounded-md px-3 py-2">
                      <ArrowUpRight className="w-3.5 h-3.5" />
                      <span>来源重试原任务：{detailTask.retriedFromTaskId}</span>
                    </div>
                  )}

                  <div>
                    <div className="text-[#4B5563] font-medium mb-1">输入摘要</div>
                    <div className="bg-[#F9FAFB] border border-[#E5E7EB] rounded p-3 text-[#111827] whitespace-pre-wrap font-mono">
                      {detailTask.inputSummary || '（无输入摘要）'}
                    </div>
                  </div>

                  {detailTask.status === 'failed' ? (
                    <div>
                      <div className="text-[#B91C1C] font-medium mb-1">失败错误追踪</div>
                      <div className="bg-[#FEF2F2] border border-[#FECACA] rounded p-3 text-[#991B1B] space-y-1">
                        <div className="font-mono font-semibold">{detailTask.errorCode || 'ERR_UNKNOWN'}</div>
                        <div>{detailTask.errorMessage || '上游服务未返回详细堆栈信息'}</div>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div className="text-[#4B5563] font-medium mb-1">输出产物摘要</div>
                      <div className="bg-[#F9FAFB] border border-[#E5E7EB] rounded p-3 text-[#111827] whitespace-pre-wrap">
                        {detailTask.outputSummary || '任务仍在异步执行队列中...'}
                      </div>
                    </div>
                  )}
                </>
              )}

              {detailTab === 'request' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-[#374151]">完整请求报文 (Request Payload)</span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(
                          JSON.stringify(detailTask.trace?.requestPayload || { input: detailTask.inputSummary }, null, 2)
                        );
                        toast.success('已复制请求 JSON');
                      }}
                      className="text-[#2563EB] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" /> 复制 JSON
                    </button>
                  </div>
                  <pre className="bg-[#0F172A] text-slate-100 rounded-lg p-4 font-mono text-[11px] overflow-x-auto leading-relaxed">
                    {JSON.stringify(
                      detailTask.trace?.requestPayload || { app_id: detailTask.appId, input: detailTask.inputSummary },
                      null,
                      2
                    )}
                  </pre>
                </div>
              )}

              {detailTab === 'response' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-[#374151]">完整响应产物 (Response Payload)</span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(
                          JSON.stringify(detailTask.trace?.responsePayload || { output: detailTask.outputSummary }, null, 2)
                        );
                        toast.success('已复制响应 JSON');
                      }}
                      className="text-[#2563EB] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" /> 复制 JSON
                    </button>
                  </div>
                  <pre className="bg-[#0F172A] text-emerald-300 rounded-lg p-4 font-mono text-[11px] overflow-x-auto leading-relaxed">
                    {JSON.stringify(
                      detailTask.trace?.responsePayload || {
                        task_id: detailTask.id,
                        status: detailTask.status,
                        output: detailTask.outputSummary,
                        error_code: detailTask.errorCode,
                      },
                      null,
                      2
                    )}
                  </pre>
                </div>
              )}

              {detailTab === 'security' && (
                <div className="space-y-4">
                  <div className="border border-[#E5E7EB] rounded-lg p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#111827]">风控策略检查结论</span>
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                          detailTask.trace?.guardrailStatus === 'blocked'
                            ? 'bg-[#FEF2F2] text-[#DC2626]'
                            : detailTask.trace?.guardrailStatus === 'masked'
                            ? 'bg-[#FFFBEB] text-[#B45309]'
                            : 'bg-[#ECFDF5] text-[#059669]'
                        }`}
                      >
                        {detailTask.trace?.guardrailStatus === 'blocked'
                          ? '已阻断'
                          : detailTask.trace?.guardrailStatus === 'masked'
                          ? '已自动脱敏'
                          : detailTask.trace?.guardrailStatus === 'warned'
                          ? '记录告警'
                          : '安全放行'}
                      </span>
                    </div>
                    {detailTask.trace?.guardrailHits && detailTask.trace.guardrailHits.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {detailTask.trace.guardrailHits.map((h, i) => (
                          <span key={i} className="px-2 py-0.5 rounded bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C]">
                            {h}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[#6B7280]">本次调用未触发任何拦截或脱敏规则</div>
                    )}
                  </div>

                  <div className="border border-[#E5E7EB] rounded-lg p-4 space-y-2.5">
                    <div className="font-semibold text-[#111827]">知识库 RAG 检索命中片段</div>
                    {detailTask.trace?.ragHits && detailTask.trace.ragHits.length > 0 ? (
                      detailTask.trace.ragHits.map((hit, idx) => (
                        <div key={idx} className="bg-[#F9FAFB] border border-[#E5E7EB] rounded p-3 space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="font-medium text-[#111827]">{hit.docTitle}</span>
                            <span className="font-mono text-[#2563EB] tabular-nums">相关度 {hit.score}</span>
                          </div>
                          <div className="text-[#4B5563] leading-relaxed">{hit.snippet}</div>
                        </div>
                      ))
                    ) : (
                      <div className="text-[#6B7280]">本次调用未挂载知识库检索或无命中片段</div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="px-6 py-3.5 bg-[#F9FAFB] border-t border-[#E5E7EB] flex items-center justify-end gap-2">
              {detailTask.status !== 'processing' && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const target = detailTask;
                      const matchedModel = db.models.find((m) => m.id === target.modelId);
                      const modality = matchedModel ? inferModalityFromModel(matchedModel) : 'text';
                      setDetailTask(null);
                      launchEvaluationWithIntent({
                        modality,
                        targetModelIds: target.modelId ? [target.modelId] : undefined,
                        initialPrompt: target.inputSummary || undefined,
                        name: `任务 ${target.id} 回归评测`,
                        sourceModule: 'tasks',
                      });
                      toast.success('已携带任务输入跳转至模型评测');
                    }}
                    className="px-3 py-1.5 text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200 rounded hover:bg-blue-100 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" />
                    发起评测对比
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const target = detailTask;
                      setDetailTask(null);
                      openFlowModal(target);
                    }}
                    className="px-3 py-1.5 text-xs font-medium bg-indigo-50 text-indigo-700 border border-indigo-200 rounded hover:bg-indigo-100 cursor-pointer"
                  >
                    回流至数据集
                  </button>
                </>
              )}
              {detailTask.status === 'failed' && (
                <>
                  <button
                    type="button"
                    onClick={() => handleDispatchAlert(detailTask)}
                    className="px-3 py-1.5 text-xs font-medium bg-amber-50 text-amber-700 border border-amber-200 rounded hover:bg-amber-100 cursor-pointer"
                  >
                    推送告警
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const target = detailTask;
                      setDetailTask(null);
                      handleRetryTask(target);
                    }}
                    className="px-3 py-1.5 text-xs font-medium bg-[#059669] text-white rounded hover:bg-[#047857] cursor-pointer"
                  >
                    发起重试
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setDetailTask(null)}
                className="px-3.5 py-1.5 text-xs font-medium bg-white border border-[#D1D5DB] text-[#374151] rounded hover:bg-[#F3F4F6] cursor-pointer"
              >
                关闭
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 回流至数据集弹窗 */}
      {flowTask && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E5E7EB] rounded-lg w-full max-w-lg shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#E5E7EB]">
              <h3 className="text-sm font-semibold text-[#111827]">任务日志回流至数据集</h3>
              <button
                type="button"
                onClick={() => setFlowTask(null)}
                className="p-1 text-[#6B7280] hover:text-[#111827] rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#4B5563] font-medium mb-1">目标数据集</label>
                  <select
                    value={flowDatasetId}
                    onChange={(e) => setFlowDatasetId(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-[#D1D5DB] rounded bg-white"
                  >
                    {db.datasets.map((ds) => (
                      <option key={ds.id} value={ds.id}>
                        {ds.name} ({ds.type.toUpperCase()})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[#4B5563] font-medium mb-1">样本质量分级</label>
                  <select
                    value={flowQuality}
                    onChange={(e) => setFlowQuality(e.target.value as DatasetSample['quality'])}
                    className="w-full px-2.5 py-1.5 border border-[#D1D5DB] rounded bg-white"
                  >
                    <option value="gold">精选</option>
                    <option value="verified">已审核</option>
                    <option value="needs_review">待复核</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[#4B5563] font-medium mb-1">原始输入 (Input)</label>
                <div className="p-2.5 rounded bg-[#F9FAFB] border border-[#E5E7EB] text-[#374151] font-mono text-[11px] max-h-24 overflow-y-auto">
                  {flowTask.inputSummary || '（无）'}
                </div>
              </div>

              <div>
                <label className="block text-[#4B5563] font-medium mb-1">标准输出 (Output / Chosen)</label>
                <textarea
                  rows={3}
                  value={flowOutput}
                  onChange={(e) => setFlowOutput(e.target.value)}
                  placeholder="可人工修订为高质量标准回答"
                  className="w-full px-2.5 py-1.5 border border-[#D1D5DB] rounded focus:outline-none focus:border-[#2563EB]"
                />
              </div>

              {db.datasets.find((d) => d.id === flowDatasetId)?.type === 'dpo' && (
                <div>
                  <label className="block text-[#4B5563] font-medium mb-1">负样本输出 (Rejected)</label>
                  <textarea
                    rows={2}
                    value={flowRejected}
                    onChange={(e) => setFlowRejected(e.target.value)}
                    placeholder="填写对比的较差回复或失败输出"
                    className="w-full px-2.5 py-1.5 border border-[#D1D5DB] rounded focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
              )}
            </div>
            <div className="px-5 py-3 bg-[#F9FAFB] border-t border-[#E5E7EB] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFlowTask(null)}
                className="px-3.5 py-1.5 text-xs font-medium bg-white border border-[#D1D5DB] text-[#374151] rounded hover:bg-[#F3F4F6] cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleConfirmFlow}
                className="px-4 py-1.5 text-xs font-medium bg-[#2563EB] text-white rounded hover:bg-[#1D4ED8] cursor-pointer"
              >
                确认回流
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
