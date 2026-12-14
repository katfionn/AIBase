import { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import {
  Download,
  TrendingUp,
  CheckCircle2,
  Clock,
  Coins,
  Bell,
  Database,
  AlertTriangle,
} from 'lucide-react';
import { toast } from 'sonner';
import { usePlatform } from '../store/platformStore';
import type { AppType } from '../types/platform';

const PIE_COLORS = ['#2563EB', '#059669', '#D97706', '#7C3AED', '#DC2626', '#0891B2'];

const APP_TYPE_LABEL: Record<AppType, string> = {
  simple: '简单应用',
  workflow: '工作流',
  pipeline: '管道流',
  chat: '对话型',
};

export function AnalyticsReportView() {
  const { db } = usePlatform();
  const [bizFilter, setBizFilter] = useState<string>('');
  const [appTypeFilter, setAppTypeFilter] = useState<'' | AppType>('');

  const filteredTasks = useMemo(() => {
    return db.tasks.filter((t) => {
      if (bizFilter && t.businessLine !== bizFilter) return false;
      if (appTypeFilter && t.appType !== appTypeFilter) return false;
      return true;
    });
  }, [db.tasks, bizFilter, appTypeFilter]);

  const bizOptions = useMemo(() => {
    const s = new Set<string>();
    db.businessLines.forEach((b) => s.add(b.name));
    db.tasks.forEach((t) => s.add(t.businessLine));
    return Array.from(s);
  }, [db.businessLines, db.tasks]);

  // 核心指标统计
  const kpis = useMemo(() => {
    const total = filteredTasks.length;
    const completed = filteredTasks.filter((t) => t.status === 'completed').length;
    const failed = filteredTasks.filter((t) => t.status === 'failed').length;
    const durations = filteredTasks.map((t) => t.durationMs || 0).filter((d) => d > 0);
    const avgDuration = durations.length > 0 ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : 0;
    const totalCredits = filteredTasks.reduce((sum, t) => sum + (t.estimatedCredits || 0), 0);
    const totalTokens = filteredTasks.reduce((sum, t) => sum + (t.estimatedTokens || 0), 0);
    const exportedCount = filteredTasks.filter((t) => Boolean(t.exportedDatasetId)).length;
    const successRate = total > 0 ? Math.round((completed / total) * 1000) / 10 : 100;
    return {
      total,
      completed,
      failed,
      avgDuration,
      totalCredits: Math.round(totalCredits * 100) / 100,
      totalTokens,
      exportedCount,
      successRate,
    };
  }, [filteredTasks]);

  // 按业务线聚合调用量与成本
  const bizStats = useMemo(() => {
    const map = new Map<
      string,
      { name: string; calls: number; completed: number; failed: number; credits: number; tokens: number }
    >();
    for (const t of filteredTasks) {
      const cur = map.get(t.businessLine) || {
        name: t.businessLine,
        calls: 0,
        completed: 0,
        failed: 0,
        credits: 0,
        tokens: 0,
      };
      cur.calls += 1;
      if (t.status === 'completed') cur.completed += 1;
      if (t.status === 'failed') cur.failed += 1;
      cur.credits += t.estimatedCredits || 0;
      cur.tokens += t.estimatedTokens || 0;
      map.set(t.businessLine, cur);
    }
    return Array.from(map.values())
      .map((item) => ({
        ...item,
        credits: Math.round(item.credits * 100) / 100,
        successRate: item.calls > 0 ? Math.round((item.completed / item.calls) * 100) : 100,
      }))
      .sort((a, b) => b.calls - a.calls);
  }, [filteredTasks]);

  // 按模型聚合调用与成本
  const modelStats = useMemo(() => {
    const modelNameMap = new Map(db.models.map((m) => [m.id, m]));
    const map = new Map<
      string,
      { modelId: string; modelName: string; provider: string; calls: number; credits: number; tokens: number }
    >();
    for (const t of filteredTasks) {
      const mid = t.modelId || '未记录模型';
      const info = modelNameMap.get(mid);
      const cur = map.get(mid) || {
        modelId: mid,
        modelName: info?.alias || mid,
        provider: info?.provider || '—',
        calls: 0,
        credits: 0,
        tokens: 0,
      };
      cur.calls += 1;
      cur.credits += t.estimatedCredits || 0;
      cur.tokens += t.estimatedTokens || 0;
      map.set(mid, cur);
    }
    return Array.from(map.values())
      .map((m) => ({ ...m, credits: Math.round(m.credits * 100) / 100 }))
      .sort((a, b) => b.credits - a.credits);
  }, [filteredTasks, db.models]);

  // 按应用类型分布
  const appTypePieData = useMemo(() => {
    const counts: Record<AppType, number> = { simple: 0, workflow: 0, pipeline: 0, chat: 0 };
    for (const t of filteredTasks) counts[t.appType] += 1;
    return (Object.keys(counts) as AppType[])
      .filter((k) => counts[k] > 0)
      .map((k) => ({ name: APP_TYPE_LABEL[k], value: counts[k] }));
  }, [filteredTasks]);

  // 失败错误码分布
  const errorStats = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of filteredTasks) {
      if (t.status === 'failed') {
        const code = t.errorCode || 'ERR_UNKNOWN';
        map.set(code, (map.get(code) || 0) + 1);
      }
    }
    return Array.from(map.entries())
      .map(([code, count]) => ({ code, count }))
      .sort((a, b) => b.count - a.count);
  }, [filteredTasks]);

  const handleExportCsv = () => {
    const header = ['任务ID', '创建时间', '业务线', '应用名称', '应用类型', '状态', '耗时(ms)', '模型', 'Tokens', '估算积分', '报错码'];
    const rows = filteredTasks.map((t) => [
      t.id,
      t.createTime,
      t.businessLine,
      t.appName,
      APP_TYPE_LABEL[t.appType],
      t.status,
      String(t.durationMs || 0),
      t.modelId || '',
      String(t.estimatedTokens || 0),
      String(t.estimatedCredits || 0),
      t.errorCode || '',
    ]);
    const csv = [header, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aibase-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`已导出 ${filteredTasks.length} 条调用明细报表`);
  };

  return (
    <div className="h-full overflow-y-auto space-y-4">
      {/* 顶部栏 */}
      <div className="bg-white border border-slate-200 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-slate-900">数据报表</h2>
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={bizFilter}
            onChange={(e) => setBizFilter(e.target.value)}
            className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-blue-600"
          >
            <option value="">全部业务线</option>
            {bizOptions.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
          <select
            value={appTypeFilter}
            onChange={(e) => setAppTypeFilter(e.target.value as '' | AppType)}
            className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-blue-600"
          >
            <option value="">全部应用类型</option>
            <option value="simple">简单应用</option>
            <option value="workflow">工作流</option>
            <option value="pipeline">管道流</option>
            <option value="chat">对话型</option>
          </select>
          <button
            type="button"
            onClick={handleExportCsv}
            className="h-8 px-3.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-md inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download size={13} /> 导出 CSV
          </button>
        </div>
      </div>

      {/* 6 项核心指标卡片 */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>总调用量</span>
            <TrendingUp size={14} className="text-blue-600" />
          </div>
          <div className="text-xl font-semibold text-slate-900 mt-2 tabular-nums">{kpis.total}</div>
          <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
            成功 {kpis.completed} / 失败 {kpis.failed}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>调用成功率</span>
            <CheckCircle2 size={14} className="text-emerald-600" />
          </div>
          <div className="text-xl font-semibold text-emerald-700 mt-2 tabular-nums">{kpis.successRate}%</div>
          <div className="text-[11px] text-slate-400 mt-0.5">当前筛选范围</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>平均响应耗时</span>
            <Clock size={14} className="text-slate-500" />
          </div>
          <div className="text-xl font-semibold text-slate-900 mt-2 tabular-nums">{kpis.avgDuration} ms</div>
          <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
            Tokens: {kpis.totalTokens.toLocaleString()}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>估算总成本</span>
            <Coins size={14} className="text-amber-600" />
          </div>
          <div className="text-xl font-semibold text-slate-900 mt-2 tabular-nums">{kpis.totalCredits}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">平台积分（按模型单价）</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>已回流样本</span>
            <Database size={14} className="text-indigo-600" />
          </div>
          <div className="text-xl font-semibold text-slate-900 mt-2 tabular-nums">{kpis.exportedCount}</div>
          <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
            数据集 {db.datasets.length} 个
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>告警推送次数</span>
            <Bell size={14} className="text-red-500" />
          </div>
          <div className="text-xl font-semibold text-slate-900 mt-2 tabular-nums">{db.alertLogs.length}</div>
          <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
            启用规则 {db.alertRules.filter((r) => r.enabled).length} 条
          </div>
        </div>
      </div>

      {/* 图表区 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">业务线调用量与积分消耗</h3>
              <p className="text-xs text-slate-500 mt-0.5">按业务线统计成功调用、失败调用与估算积分</p>
            </div>
          </div>
          {bizStats.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-400">暂无统计数据</div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={bizStats} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      fontSize: 12,
                      borderRadius: 8,
                      borderColor: '#E2E8F0',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="completed" name="成功调用" fill="#2563EB" radius={[4, 4, 0, 0]} maxBarSize={36} />
                  <Bar dataKey="failed" name="失败调用" fill="#EF4444" radius={[4, 4, 0, 0]} maxBarSize={36} />
                  <Bar dataKey="credits" name="估算积分" fill="#F59E0B" radius={[4, 4, 0, 0]} maxBarSize={36} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900">应用类型调用占比</h3>
          <p className="text-xs text-slate-500 mt-0.5 mb-3">四类应用的实际调用分布</p>
          {appTypePieData.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-400">暂无调用记录</div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={appTypePieData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="46%"
                    innerRadius={48}
                    outerRadius={78}
                    paddingAngle={3}
                  >
                    {appTypePieData.map((_, idx) => (
                      <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: '#E2E8F0' }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* 明细表：模型成本明细 + 失败错误码统计 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">模型调用与成本明细</h3>
            <span className="text-xs text-slate-400 tabular-nums">{modelStats.length} 个模型</span>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-5 py-2.5 text-left font-medium text-slate-500">模型名称</th>
                  <th className="px-5 py-2.5 text-left font-medium text-slate-500">供应商</th>
                  <th className="px-5 py-2.5 text-left font-medium text-slate-500">调用次数</th>
                  <th className="px-5 py-2.5 text-left font-medium text-slate-500">Token 用量</th>
                  <th className="px-5 py-2.5 text-left font-medium text-slate-500">估算积分</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {modelStats.map((m) => (
                  <tr key={m.modelId} className="hover:bg-slate-50">
                    <td className="px-5 py-3 font-medium text-slate-900">
                      <div>{m.modelName}</div>
                      <div className="text-[11px] font-mono text-slate-400">{m.modelId}</div>
                    </td>
                    <td className="px-5 py-3 text-slate-600">{m.provider}</td>
                    <td className="px-5 py-3 font-mono tabular-nums text-slate-800">{m.calls}</td>
                    <td className="px-5 py-3 font-mono tabular-nums text-slate-600">
                      {m.tokens.toLocaleString()}
                    </td>
                    <td className="px-5 py-3 font-mono tabular-nums font-medium text-amber-700">{m.credits}</td>
                  </tr>
                ))}
                {modelStats.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-400">
                      暂无模型调用记录
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">异常错误码统计</h3>
            <AlertTriangle size={14} className="text-red-500" />
          </div>
          <div className="p-4 flex-1 space-y-2.5">
            {errorStats.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">当前筛选范围内无失败任务</div>
            ) : (
              errorStats.map((item) => {
                const ratio = kpis.failed > 0 ? Math.round((item.count / kpis.failed) * 100) : 0;
                return (
                  <div key={item.code} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-red-700 font-medium">{item.code}</span>
                      <span className="text-slate-500 tabular-nums">
                        {item.count} 次 ({ratio}%)
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                      <div className="h-full bg-red-500 rounded-full" style={{ width: `${ratio}%` }} />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
