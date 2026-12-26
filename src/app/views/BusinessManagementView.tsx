import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  RotateCcw,
  Plus,
  Eye,
  Edit2,
  Trash2,
  X,
  Code,
  BookOpen,
  Key,
  Copy,
  Layers,
  Info,
  Check,
  RefreshCw,
  AppWindow,
  Terminal,
} from 'lucide-react';
import { toast } from 'sonner';
import { usePlatform } from '../store/platformStore';
import { getAppEndpoints } from '../types/platform';
import type { AppType, BusinessLine } from '../types/platform';
import { DataTableFooter } from '../components/platform/DataTableFooter';
import { ConfirmModal } from '../components/platform/ConfirmModal';
import { ApiPlaygroundModal } from '../components/platform/ApiPlaygroundModal';
import { formatDateTime } from '../utils/formatDate';
import { BusinessPortalView } from './BusinessPortalView';
import { GlassSelect } from '../components/obsidian/GlassSelect';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[0-9]{6,15}$/;

const AREA_CODES = ['+86', '+852', '+886', '+1', '+44', '+65', '+81'];

const APP_TYPE_LABEL: Record<AppType, string> = {
  simple: '简单应用',
  workflow: '工作流',
  pipeline: '管道流',
  chat: '对话型',
};

export function BusinessManagementView() {
  const { db, upsertBusinessLine, deleteBusinessLine } = usePlatform();

  // 实时汇聚所有真实存在的应用（形成与“应用管理”模块的强闭环）
  const catalogApps = useMemo(() => {
    return [
      ...db.simpleApps.map((a) => ({
        id: a.id,
        name: a.name,
        type: 'simple' as AppType,
        status: a.status,
        ready: a.capability !== '尚未配置' && Boolean(a.config?.capabilityId),
      })),
      ...db.workflowApps.map((a) => ({
        id: a.id,
        name: a.name,
        type: 'workflow' as AppType,
        status: a.status,
        ready: true,
      })),
      ...db.pipelineApps.map((a) => ({
        id: a.id,
        name: a.name,
        type: 'pipeline' as AppType,
        status: a.status,
        ready: a.stages.length > 0,
      })),
      ...db.chatApps.map((a) => ({
        id: a.id,
        name: a.name,
        type: 'chat' as AppType,
        status: a.status,
        ready: Boolean(a.capabilityId),
      })),
    ];
  }, [db.simpleApps, db.workflowApps, db.pipelineApps, db.chatApps]);

  const appNameMap = useMemo(() => new Map(catalogApps.map((a) => [a.id, a])), [catalogApps]);

  // 查询条件
  const [queryName, setQueryName] = useState('');
  const [queryManager, setQueryManager] = useState('');
  const [queryContact, setQueryContact] = useState('');
  const [queryApp, setQueryApp] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // 弹窗与抽屉状态
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [viewRecord, setViewRecord] = useState<BusinessLine | null>(null);
  const [apiDocRecord, setApiDocRecord] = useState<BusinessLine | null>(null);
  const [apiDocLang, setApiDocLang] = useState<'curl' | 'python'>('curl');
  const [apiBaseUrl, setApiBaseUrl] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.origin : 'https://api.aibase.example'
  );
  const [rotateTokenBiz, setRotateTokenBiz] = useState<BusinessLine | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [portalBiz, setPortalBiz] = useState<BusinessLine | null>(null);
  const [playgroundBiz, setPlaygroundBiz] = useState<BusinessLine | null>(null);

  const [appSearch, setAppSearch] = useState('');
  const [showAppDropdown, setShowAppDropdown] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const createEmptyForm = (): BusinessLine => ({
    id: '',
    name: '',
    manager: '',
    contactType: 'email',
    contactArea: '+86',
    contactValue: '',
    appIds: [],
    createTime: '',
    enableApi: false,
    apiConfigs: {},
    apiToken: `aib_live_${Math.random().toString(36).slice(2, 14)}`,
    enableFields: false,
    businessFields: [{ id: `bf_${Date.now()}`, field: '', meaning: '', mapping: '' }],
  });

  const [formData, setFormData] = useState<BusinessLine>(createEmptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setShowAppDropdown(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  // 按创建时间倒序 + 4 维实时模糊过滤
  const filteredRows = useMemo(() => {
    return [...db.businessLines]
      .sort((a, b) => b.createTime.localeCompare(a.createTime))
      .filter((row) => {
        if (queryName.trim() && !row.name.toLowerCase().includes(queryName.trim().toLowerCase())) return false;
        if (queryManager.trim() && !row.manager.toLowerCase().includes(queryManager.trim().toLowerCase())) return false;
        const fullContact = row.contactType === 'phone' ? `${row.contactArea} ${row.contactValue}` : row.contactValue;
        if (queryContact.trim() && !fullContact.toLowerCase().includes(queryContact.trim().toLowerCase())) return false;
        if (queryApp.trim()) {
          const q = queryApp.trim().toLowerCase();
          const hasMatchedApp = row.appIds.some((id) => {
            const info = appNameMap.get(id);
            return (info?.name || id).toLowerCase().includes(q);
          });
          if (!hasMatchedApp) return false;
        }
        return true;
      });
  }, [db.businessLines, queryName, queryManager, queryContact, queryApp, appNameMap]);

  const pagedRows = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, page, pageSize]);

  const openCreate = () => {
    setFormData(createEmptyForm());
    setErrors({});
    setIsEditing(false);
    setIsDrawerOpen(true);
  };

  const openEdit = (row: BusinessLine) => {
    setFormData({
      ...row,
      businessFields:
        row.businessFields.length > 0
          ? row.businessFields.map((f) => ({ ...f }))
          : [{ id: `bf_${Date.now()}`, field: '', meaning: '', mapping: '' }],
      apiConfigs: Object.fromEntries(Object.entries(row.apiConfigs).map(([k, v]) => [k, [...v]])),
    });
    setErrors({});
    setIsEditing(true);
    setIsDrawerOpen(true);
  };

  const handleSelectApp = (appId: string) => {
    if (formData.appIds.includes(appId)) return;
    const app = appNameMap.get(appId);
    const nextAppIds = [...formData.appIds, appId];
    const nextApiConfigs = { ...formData.apiConfigs };
    if (formData.enableApi && app) {
      nextApiConfigs[appId] = getAppEndpoints(app).map((ep) => `${ep.method} ${ep.path}`);
    }
    setFormData({ ...formData, appIds: nextAppIds, apiConfigs: nextApiConfigs });
    setErrors({ ...errors, appIds: '' });
    setAppSearch('');
  };

  const handleRemoveApp = (appId: string) => {
    const nextConfigs = { ...formData.apiConfigs };
    delete nextConfigs[appId];
    setFormData({
      ...formData,
      appIds: formData.appIds.filter((id) => id !== appId),
      apiConfigs: nextConfigs,
    });
  };

  const handleToggleApiSwitch = () => {
    const nextEnable = !formData.enableApi;
    const nextConfigs = { ...formData.apiConfigs };
    if (nextEnable) {
      // PRD 规则：打开 API 调用开关时，自动读取已选应用接口并默认全选
      for (const appId of formData.appIds) {
        const app = appNameMap.get(appId);
        if (app && (!nextConfigs[appId] || nextConfigs[appId].length === 0)) {
          nextConfigs[appId] = getAppEndpoints(app).map((ep) => `${ep.method} ${ep.path}`);
        }
      }
    }
    setFormData({ ...formData, enableApi: nextEnable, apiConfigs: nextConfigs });
  };

  const handleToggleEndpoint = (appId: string, endpointKey: string) => {
    const current = formData.apiConfigs[appId] || [];
    const next = current.includes(endpointKey)
      ? current.filter((x) => x !== endpointKey)
      : [...current, endpointKey];
    setFormData({
      ...formData,
      apiConfigs: { ...formData.apiConfigs, [appId]: next },
    });
  };

  const handleSubmit = () => {
    const errs: Record<string, string> = {};
    const trimmedName = formData.name.trim();
    const trimmedManager = formData.manager.trim();
    const trimmedContact = formData.contactValue.replace(/\s+/g, '');

    if (!trimmedName) errs.name = '请输入业务线名称';
    else if (trimmedName.length > 50) errs.name = '业务线名称不可超过 50 字';

    if (!trimmedManager) errs.manager = '请输入负责人姓名';
    else if (trimmedManager.length > 20) errs.manager = '负责人姓名不可超过 20 字';

    if (!trimmedContact) {
      errs.contactValue = '请输入联系方式';
    } else if (formData.contactType === 'email' && !EMAIL_RE.test(trimmedContact)) {
      errs.contactValue = '邮箱格式不正确，请输入有效邮箱';
    } else if (formData.contactType === 'phone' && !PHONE_RE.test(trimmedContact)) {
      errs.contactValue = '手机号格式不正确（6~15 位数字）';
    }

    if (formData.appIds.length === 0) {
      errs.appIds = '请至少为该业务线开通一个 AI 应用';
    }

    if (formData.enableFields) {
      const invalidField = formData.businessFields.some((f) => !f.field.trim() || !f.meaning.trim());
      if (invalidField) {
        errs.businessFields = '开启业务字段时，每行的「业务字段」与「含义」均为必填项';
      }
    }

    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }

    const record: BusinessLine = {
      ...formData,
      id: isEditing ? formData.id : `b_${Date.now().toString().slice(-6)}`,
      name: trimmedName,
      manager: trimmedManager,
      contactValue: trimmedContact,
      createTime: isEditing ? formData.createTime : formatDateTime(),
      businessFields: formData.enableFields
        ? formData.businessFields.map((f) => ({
            ...f,
            field: f.field.trim(),
            meaning: f.meaning.trim(),
            mapping: f.mapping.trim(),
          }))
        : [],
    };

    upsertBusinessLine(record);
    toast.success(isEditing ? '业务线配置已更新' : '已成功创建业务线');
    setIsDrawerOpen(false);
  };

  const handleConfirmRotateToken = () => {
    if (!rotateTokenBiz) return;
    const nextToken = `aib_live_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
    const updated: BusinessLine = { ...rotateTokenBiz, apiToken: nextToken };
    upsertBusinessLine(updated);
    if (apiDocRecord?.id === updated.id) setApiDocRecord(updated);
    if (viewRecord?.id === updated.id) setViewRecord(updated);
    if (isDrawerOpen && formData.id === updated.id) {
      setFormData((prev) => ({ ...prev, apiToken: nextToken }));
    }
    setRotateTokenBiz(null);
    toast.success('业务线 Bearer Token 已重置，旧密钥立即失效');
  };

  const copyCode = (text: string, label: string) => {
    navigator.clipboard?.writeText(text);
    toast.success(`${label}已复制`);
  };

  const buildExampleSnippet = (
    biz: BusinessLine,
    appType: AppType | undefined,
    method: string,
    apiPath: string,
    lang: 'curl' | 'python'
  ) => {
    const cleanBase = (apiBaseUrl.trim() || 'https://api.aibase.example').replace(/\/+$/, '');
    const fullUrl = `${cleanBase}${apiPath}`;
    const bizFieldsObj = biz.enableFields
      ? Object.fromEntries(
          biz.businessFields.filter((f) => f.field).map((f) => [f.mapping || f.field, `<${f.meaning}>`])
        )
      : {};
    const hasBizFields = Object.keys(bizFieldsObj).length > 0;

    let bodyObj: Record<string, any>;
    if (appType === 'workflow') {
      bodyObj = {
        inputs: {
          user_input: '请输入触发工作流的业务输入',
          ...(hasBizFields ? bizFieldsObj : {}),
        },
        async: true,
      };
    } else if (appType === 'pipeline') {
      bodyObj = {
        input: '请输入管道流首阶段输入内容',
        ...(hasBizFields ? { business_fields: bizFieldsObj } : {}),
      };
    } else if (appType === 'chat') {
      bodyObj = {
        messages: [{ role: 'user', content: '你好，请协助分析本季度投放转化数据' }],
        stream: true,
        ...(hasBizFields ? { business_fields: bizFieldsObj } : {}),
      };
    } else {
      bodyObj = {
        user_input: '请输入业务待处理内容',
        ...(hasBizFields ? { business_fields: bizFieldsObj } : {}),
      };
    }

    if (lang === 'python') {
      if (method === 'GET') {
        return `import requests\n\nresp = requests.get(\n    "${fullUrl}",\n    headers={"Authorization": "Bearer ${biz.apiToken}"}\n)\nprint(resp.json())`;
      }
      return `import requests\n\nresp = requests.post(\n    "${fullUrl}",\n    headers={\n        "Authorization": "Bearer ${biz.apiToken}",\n        "Content-Type": "application/json"\n    },\n    json=${JSON.stringify(bodyObj, null, 4)}\n)\nprint(resp.json())`;
    }

    if (method === 'GET') {
      return `curl -X GET "${fullUrl}" \\\n  -H "Authorization: Bearer ${biz.apiToken}"`;
    }
    return `curl -X POST "${fullUrl}" \\\n  -H "Authorization: Bearer ${biz.apiToken}" \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify(bodyObj, null, 2)}'`;
  };

  if (portalBiz) {
    return <BusinessPortalView biz={portalBiz} onClose={() => setPortalBiz(null)} />;
  }

  return (
    <div className="h-full flex flex-col bg-white rounded-xl border border-slate-200 overflow-hidden">
      {/* 头部标题与操作 */}
      <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <h2 className="text-base font-semibold text-slate-900">业务管理</h2>
        <button
          type="button"
          onClick={openCreate}
          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
        >
          <Plus size={15} /> 添加业务线
        </button>
      </div>

      {/* 四维模糊查询栏 */}
      <div className="px-5 py-3 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center gap-2.5 shrink-0">
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={queryName}
            onChange={(e) => {
              setQueryName(e.target.value);
              setPage(1);
            }}
            placeholder="业务线名称"
            className="h-8 pl-8 pr-3 w-44 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
          />
        </div>
        <input
          type="text"
          value={queryManager}
          onChange={(e) => {
            setQueryManager(e.target.value);
            setPage(1);
          }}
          placeholder="负责人姓名"
          className="h-8 px-3 w-36 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
        />
        <input
          type="text"
          value={queryContact}
          onChange={(e) => {
            setQueryContact(e.target.value);
            setPage(1);
          }}
          placeholder="邮箱或手机号"
          className="h-8 px-3 w-44 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
        />
        <input
          type="text"
          value={queryApp}
          onChange={(e) => {
            setQueryApp(e.target.value);
            setPage(1);
          }}
          placeholder="已开通应用名称"
          className="h-8 px-3 w-44 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
        />
        <button
          type="button"
          onClick={() => {
            setQueryName('');
            setQueryManager('');
            setQueryContact('');
            setQueryApp('');
            setPage(1);
          }}
          className="h-8 px-3 text-xs text-slate-600 hover:text-slate-900 inline-flex items-center gap-1"
        >
          <RotateCcw size={13} /> 重置
        </button>
      </div>

      {/* 数据表格 */}
      <div className="flex-1 overflow-auto">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 sticky top-0 z-10">
            <tr>
              <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">业务线名称</th>
              <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">负责人</th>
              <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">联系方式</th>
              <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">已开通应用</th>
              <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">能力授权</th>
              <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">创建时间</th>
              <th className="px-5 py-3 text-left text-xs font-medium text-slate-500">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {pagedRows.map((row) => (
              <tr key={row.id} className="hover:bg-slate-50/80 transition-colors">
                <td className="px-5 py-3.5 font-medium text-slate-900 whitespace-nowrap">{row.name}</td>
                <td className="px-5 py-3.5 text-xs text-slate-700 whitespace-nowrap">{row.manager}</td>
                <td className="px-5 py-3.5 font-mono text-xs text-slate-500 whitespace-nowrap tabular-nums">
                  {row.contactType === 'phone' ? `${row.contactArea} ` : ''}
                  {row.contactValue}
                </td>
                <td className="px-5 py-3.5 max-w-[320px]">
                  <div className="flex flex-wrap gap-1.5">
                    {row.appIds.map((aid) => {
                      const info = appNameMap.get(aid);
                      return (
                        <span
                          key={aid}
                          className="inline-flex items-center px-2 py-0.5 rounded bg-slate-50 border border-slate-200 text-xs text-slate-700"
                        >
                          {info ? info.name : aid}
                        </span>
                      );
                    })}
                  </div>
                </td>
                <td className="px-5 py-3.5 text-xs whitespace-nowrap">
                  <span className={row.enableApi ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                    {row.enableApi ? 'API 已开' : 'API 未开'}
                  </span>
                  <span className="text-slate-300 mx-1.5">/</span>
                  <span className={row.enableFields ? 'text-blue-700 font-medium' : 'text-slate-400'}>
                    {row.enableFields ? `${row.businessFields.length} 映射字段` : '无特殊字段'}
                  </span>
                </td>
                <td className="px-5 py-3.5 font-mono text-xs text-slate-400 whitespace-nowrap tabular-nums">
                  {row.createTime}
                </td>
                <td className="px-5 py-3.5 text-xs text-left space-x-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => setPortalBiz(row)}
                    className="text-blue-600 hover:text-blue-700 font-medium inline-flex items-center gap-1 cursor-pointer"
                  >
                    <AppWindow size={14} /> 业务端
                  </button>
                  {row.enableApi && (
                    <button
                      type="button"
                      onClick={() => setPlaygroundBiz(row)}
                      className="text-emerald-700 hover:text-emerald-800 font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Terminal size={14} /> API 实测
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setViewRecord(row)}
                    className="text-slate-600 hover:text-blue-600 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Eye size={14} /> 查看
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(row)}
                    className="text-slate-600 hover:text-blue-600 inline-flex items-center gap-1"
                  >
                    <Edit2 size={14} /> 编辑
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteId(row.id)}
                    className="text-slate-500 hover:text-red-600 inline-flex items-center gap-1"
                  >
                    <Trash2 size={14} /> 删除
                  </button>
                </td>
              </tr>
            ))}
            {pagedRows.length === 0 && (
              <tr>
                <td colSpan={7} className="py-16 text-center text-xs text-slate-400">
                  未找到匹配的业务线记录
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <DataTableFooter
        total={filteredRows.length}
        page={page}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
      />

      {/* 一级弹窗：只读详情 */}
      {viewRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setViewRecord(null)} />
          <div className="relative bg-white w-full max-w-[600px] max-h-[85vh] rounded-xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden animate-in zoom-in-95">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">业务线详情</h3>
                <p className="text-xs font-mono text-slate-400 mt-0.5">{viewRecord.id}</p>
              </div>
              <button
                type="button"
                onClick={() => setViewRecord(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-6 text-sm">
              <div className="grid grid-cols-2 gap-4 bg-slate-50 p-4 rounded-lg border border-slate-200/70">
                <div>
                  <div className="text-xs text-slate-500">业务线名称</div>
                  <div className="font-medium text-slate-900 mt-0.5">{viewRecord.name}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">创建时间</div>
                  <div className="font-mono text-xs text-slate-700 mt-1 tabular-nums">{viewRecord.createTime}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">负责人</div>
                  <div className="text-slate-800 mt-0.5">{viewRecord.manager}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">联系方式</div>
                  <div className="font-mono text-xs text-slate-700 mt-1">
                    {viewRecord.contactType === 'phone' ? `${viewRecord.contactArea} ` : ''}
                    {viewRecord.contactValue}
                  </div>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-semibold text-slate-700 mb-2.5">已开通 AI 应用 ({viewRecord.appIds.length})</h4>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                  {viewRecord.appIds.map((aid) => {
                    const info = appNameMap.get(aid);
                    const endpoints = viewRecord.apiConfigs[aid] || [];
                    return (
                      <div key={aid} className="px-3.5 py-2.5 flex items-center justify-between text-xs bg-white">
                        <div>
                          <span className="font-medium text-slate-900">{info ? info.name : aid}</span>
                          <span className="text-slate-400 font-mono ml-2">{aid}</span>
                        </div>
                        <span className="text-slate-500">
                          {info ? APP_TYPE_LABEL[info.type] : '应用'}
                          {viewRecord.enableApi && ` · 开放 ${endpoints.length} 个接口`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {viewRecord.enableFields && viewRecord.businessFields.length > 0 && (
                <div>
                  <h4 className="text-xs font-semibold text-slate-700 mb-2.5">业务字段映射表</h4>
                  <table className="min-w-full text-xs border border-slate-200 rounded-lg overflow-hidden">
                    <thead className="bg-slate-50">
                      <tr>
                        <th className="px-3 py-2 text-left text-slate-500 font-medium">业务字段</th>
                        <th className="px-3 py-2 text-left text-slate-500 font-medium">含义</th>
                        <th className="px-3 py-2 text-left text-slate-500 font-medium">映射字段</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {viewRecord.businessFields.map((f) => (
                        <tr key={f.id}>
                          <td className="px-3 py-2 font-mono text-slate-800">{f.field}</td>
                          <td className="px-3 py-2 text-slate-600">{f.meaning}</td>
                          <td className="px-3 py-2 font-mono text-slate-500">{f.mapping || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-between">
              <span className="text-xs text-slate-500">
                API 授权状态：{viewRecord.enableApi ? '已开启' : '未开启'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setViewRecord(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg"
                >
                  关闭
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = viewRecord;
                    setViewRecord(null);
                    setPortalBiz(target);
                  }}
                  className="px-3.5 py-2 text-xs font-medium text-blue-600 bg-blue-50 hover:bg-blue-100 rounded-lg inline-flex items-center gap-1.5"
                >
                  <AppWindow size={14} /> 打开业务端
                </button>
                {viewRecord.enableApi && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const target = viewRecord;
                        setViewRecord(null);
                        setPlaygroundBiz(target);
                      }}
                      className="px-3.5 py-2 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Terminal size={14} /> 在线实测
                    </button>
                    <button
                      type="button"
                      onClick={() => setApiDocRecord(viewRecord)}
                      className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <BookOpen size={14} /> API 文档
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {playgroundBiz && (
        <ApiPlaygroundModal biz={playgroundBiz} onClose={() => setPlaygroundBiz(null)} />
      )}

      {/* 二级弹窗：极客暗黑风 API 对接文档 */}
      {apiDocRecord && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-950/75 backdrop-blur-[2px]" onClick={() => setApiDocRecord(null)} />
          <div className="relative bg-[#0D1117] text-slate-200 w-full max-w-[820px] max-h-[86vh] rounded-xl border border-slate-800 shadow-2xl flex flex-col overflow-hidden">
            <div className="px-6 py-4 bg-[#161B22] border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Code size={16} className="text-blue-400" />
                <h3 className="text-sm font-semibold font-mono text-white">AIbase API Integration Reference</h3>
                <span className="text-xs text-slate-400">· {apiDocRecord.name}</span>
              </div>
              <div className="flex items-center gap-3">
                <div className="flex items-center bg-[#0D1117] border border-slate-800 rounded-md p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setApiDocLang('curl')}
                    className={`px-2.5 py-1 rounded ${
                      apiDocLang === 'curl' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    cURL
                  </button>
                  <button
                    type="button"
                    onClick={() => setApiDocLang('python')}
                    className={`px-2.5 py-1 rounded ${
                      apiDocLang === 'python' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Python
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setApiDocRecord(null)}
                  className="text-slate-400 hover:text-white p-1"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-7">
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold text-slate-300 flex items-center gap-2">
                    <Key size={14} className="text-blue-400" /> 1. 网关地址与 Bearer Token 鉴权头
                  </h4>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setRotateTokenBiz(apiDocRecord)}
                      className="text-xs text-amber-400 hover:text-amber-300 inline-flex items-center gap-1"
                    >
                      <RefreshCw size={12} /> 重置 Token
                    </button>
                    <button
                      type="button"
                      onClick={() => copyCode(apiDocRecord.apiToken, '业务线 Token')}
                      className="text-xs text-blue-400 hover:text-blue-300 inline-flex items-center gap-1"
                    >
                      <Copy size={12} /> 复制 Token
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-2 bg-[#161B22] border border-slate-800 rounded-lg px-3 py-2 text-xs">
                  <span className="text-slate-400 shrink-0 font-mono">Base URL</span>
                  <input
                    type="text"
                    value={apiBaseUrl}
                    onChange={(e) => setApiBaseUrl(e.target.value)}
                    className="flex-1 bg-transparent font-mono text-slate-200 focus:outline-none"
                    placeholder="https://api.aibase.example"
                  />
                </div>
                <div className="bg-[#161B22] border border-slate-800 rounded-lg px-4 py-3 font-mono text-xs">
                  <span className="text-sky-400">Authorization</span>: Bearer{' '}
                  <span className="text-emerald-400">{apiDocRecord.apiToken}</span>
                </div>
              </section>

              <section className="space-y-4">
                <h4 className="text-xs font-semibold text-slate-300 flex items-center gap-2">
                  <Layers size={14} className="text-blue-400" /> 2. 已授权应用接口清单与请求示例
                </h4>

                {apiDocRecord.appIds.map((aid) => {
                  const info = appNameMap.get(aid);
                  const apis = apiDocRecord.apiConfigs[aid] || [];
                  if (apis.length === 0) return null;
                  return (
                    <div key={aid} className="space-y-3">
                      <div className="text-xs font-medium text-blue-300 border-b border-slate-800 pb-1.5">
                        {info ? info.name : aid}{' '}
                        <span className="text-slate-500 font-mono ml-1">
                          ({aid} · {info ? APP_TYPE_LABEL[info.type] : '应用'})
                        </span>
                      </div>
                      {apis.map((apiStr) => {
                        const [method, apiPath] = apiStr.split(' ');
                        const snippet = buildExampleSnippet(apiDocRecord, info?.type, method, apiPath, apiDocLang);
                        return (
                          <div key={apiStr} className="bg-[#161B22] border border-slate-800 rounded-lg overflow-hidden">
                            <div className="px-4 py-2.5 bg-[#1C2128] border-b border-slate-800 flex items-center justify-between font-mono text-xs">
                              <div className="flex items-center gap-2.5">
                                <span
                                  className={`font-bold ${method === 'POST' ? 'text-emerald-400' : 'text-sky-400'}`}
                                >
                                  {method}
                                </span>
                                <span className="text-slate-200">{apiPath}</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => copyCode(snippet, `${method} 请求示例`)}
                                className="text-slate-400 hover:text-white inline-flex items-center gap-1"
                              >
                                <Copy size={12} /> 复制代码
                              </button>
                            </div>
                            <pre className="p-4 text-xs font-mono text-slate-300 overflow-x-auto leading-relaxed">
                              {snippet}
                            </pre>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </section>
            </div>
          </div>
        </div>
      )}

      {/* 新增 / 编辑业务线 侧滑抽屉 */}
      {isDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-slate-900/35" onClick={() => setIsDrawerOpen(false)} />
          <div className="relative w-full max-w-[600px] bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <h3 className="text-sm font-semibold text-slate-900">{isEditing ? '编辑业务线' : '添加业务线'}</h3>
              <button
                type="button"
                onClick={() => setIsDrawerOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {/* 基础信息 */}
              <div className="space-y-4">
                <h4 className="text-xs font-semibold text-slate-900">基础信息</h4>

                <div>
                  <div className="flex justify-between mb-1">
                    <label className="text-xs font-medium text-slate-700">
                      <span className="text-red-500 mr-1">*</span>业务线名称
                    </label>
                    <span className="text-[11px] text-slate-400 tabular-nums">{formData.name.length}/50</span>
                  </div>
                  <input
                    type="text"
                    maxLength={50}
                    value={formData.name}
                    onChange={(e) => {
                      setFormData({ ...formData, name: e.target.value });
                      setErrors({ ...errors, name: '' });
                    }}
                    placeholder="如：海外社媒增长_A组"
                    className={`w-full h-9 px-3 text-sm border rounded-lg focus:outline-none focus:border-blue-600 ${
                      errors.name ? 'border-red-400' : 'border-slate-200'
                    }`}
                  />
                  {errors.name && <p className="text-xs text-red-600 mt-1">{errors.name}</p>}
                </div>

                <div>
                  <div className="flex justify-between mb-1">
                    <label className="text-xs font-medium text-slate-700">
                      <span className="text-red-500 mr-1">*</span>负责人
                    </label>
                    <span className="text-[11px] text-slate-400 tabular-nums">{formData.manager.length}/20</span>
                  </div>
                  <input
                    type="text"
                    maxLength={20}
                    value={formData.manager}
                    onChange={(e) => {
                      setFormData({ ...formData, manager: e.target.value });
                      setErrors({ ...errors, manager: '' });
                    }}
                    placeholder="业务线负责人姓名"
                    className={`w-full h-9 px-3 text-sm border rounded-lg focus:outline-none focus:border-blue-600 ${
                      errors.manager ? 'border-red-400' : 'border-slate-200'
                    }`}
                  />
                  {errors.manager && <p className="text-xs text-red-600 mt-1">{errors.manager}</p>}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    <span className="text-red-500 mr-1">*</span>联系方式
                  </label>
                  <div className="flex">
                    <GlassSelect
                      value={formData.contactType}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          contactType: e.target.value as 'email' | 'phone',
                          contactValue: '',
                        })
                      }
                      className="h-9 px-2.5 text-xs border border-r-0 border-slate-200 rounded-l-lg bg-slate-50 text-slate-700 focus:outline-none"
                    >
                      <option value="email">企业邮箱</option>
                      <option value="phone">手机号</option>
                    </GlassSelect>
                    {formData.contactType === 'phone' && (
                      <GlassSelect
                        value={formData.contactArea}
                        onChange={(e) => setFormData({ ...formData, contactArea: e.target.value })}
                        className="h-9 px-2 text-xs font-mono border border-r-0 border-slate-200 bg-white text-slate-700 focus:outline-none"
                      >
                        {AREA_CODES.map((code) => (
                          <option key={code} value={code}>
                            {code}
                          </option>
                        ))}
                      </GlassSelect>
                    )}
                    <input
                      type="text"
                      value={formData.contactValue}
                      onChange={(e) => {
                        setFormData({ ...formData, contactValue: e.target.value });
                        setErrors({ ...errors, contactValue: '' });
                      }}
                      placeholder={formData.contactType === 'email' ? 'name@company.example' : '输入手机号码'}
                      className={`flex-1 h-9 px-3 text-sm font-mono border rounded-r-lg focus:outline-none focus:border-blue-600 ${
                        errors.contactValue ? 'border-red-400' : 'border-slate-200'
                      }`}
                    />
                  </div>
                  {errors.contactValue && <p className="text-xs text-red-600 mt-1">{errors.contactValue}</p>}
                </div>
              </div>

              <hr className="border-slate-100" />

              {/* 开通应用（实时关联应用管理） */}
              <div className="space-y-3">
                <label className="block text-xs font-semibold text-slate-900">
                  <span className="text-red-500 mr-1">*</span>开通 AI 应用
                </label>

                <div className="relative" ref={dropdownRef}>
                  <div
                    className="flex items-center h-9 px-3 border border-slate-200 rounded-lg bg-white cursor-text"
                    onClick={() => setShowAppDropdown(true)}
                  >
                    <Search size={14} className="text-slate-400 mr-2 shrink-0" />
                    <input
                      type="text"
                      value={appSearch}
                      onChange={(e) => {
                        setAppSearch(e.target.value);
                        setShowAppDropdown(true);
                      }}
                      placeholder="搜索并勾选要授权给该业务线的应用..."
                      className="w-full text-xs focus:outline-none"
                    />
                  </div>

                  {showAppDropdown && (
                    <div className="absolute z-20 w-full mt-1 bg-white border border-slate-200 rounded-lg shadow-lg max-h-56 overflow-y-auto py-1">
                      {(() => {
                        const candidates = catalogApps.filter(
                          (a) =>
                            !formData.appIds.includes(a.id) &&
                            (a.name.toLowerCase().includes(appSearch.trim().toLowerCase()) ||
                              a.id.toLowerCase().includes(appSearch.trim().toLowerCase()))
                        );
                        if (candidates.length === 0) {
                          return (
                            <div className="px-3.5 py-4 text-center text-xs text-slate-400">
                              暂无可添加的应用
                            </div>
                          );
                        }
                        return candidates.map((a) => (
                          <button
                            type="button"
                            key={a.id}
                            disabled={!a.ready}
                            onClick={() => handleSelectApp(a.id)}
                            className={`w-full px-3.5 py-2 text-left text-xs flex items-center justify-between ${
                              a.ready ? 'hover:bg-slate-50 cursor-pointer' : 'opacity-55 cursor-not-allowed bg-slate-50/50'
                            }`}
                          >
                            <div>
                              <span className="font-medium text-slate-800">{a.name}</span>
                              <span className="text-slate-400 font-mono ml-2">{a.id}</span>
                            </div>
                            <span className={a.ready ? 'text-slate-500' : 'text-amber-700'}>
                              {APP_TYPE_LABEL[a.type]} ·{' '}
                              {!a.ready ? '待配置 AI 能力' : a.status === 'published' ? '已上架' : '未上架'}
                            </span>
                          </button>
                        ));
                      })()}
                    </div>
                  )}
                </div>
                {errors.appIds && <p className="text-xs text-red-600">{errors.appIds}</p>}

                {formData.appIds.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {formData.appIds.map((aid) => {
                      const info = appNameMap.get(aid);
                      return (
                        <div
                          key={aid}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-700"
                        >
                          <span>{info ? info.name : aid}</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveApp(aid)}
                            className="text-slate-400 hover:text-red-600"
                            aria-label={`移除 ${info?.name || aid}`}
                          >
                            <X size={12} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <hr className="border-slate-100" />

              {/* API 调用细粒度开关 */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-semibold text-slate-900">API 调用授权</div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      开启后默认全选已开通应用的接口能力，可按 POST / GET 细粒度勾选
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={formData.enableApi}
                    onClick={handleToggleApiSwitch}
                    className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                      formData.enableApi ? 'bg-blue-600' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                        formData.enableApi ? 'translate-x-[18px]' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {formData.enableApi && isEditing && (
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="text-[11px] text-slate-500">当前调用密钥 (Bearer Token)</div>
                      <div className="font-mono text-slate-800 truncate mt-0.5">{formData.apiToken}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setRotateTokenBiz(formData)}
                      className="px-2.5 py-1.5 text-xs text-amber-700 bg-white border border-amber-200 rounded-md hover:bg-amber-50 inline-flex items-center gap-1 shrink-0"
                    >
                      <RefreshCw size={12} /> 重置 Token
                    </button>
                  </div>
                )}

                {formData.enableApi && (
                  <div className="space-y-3 pt-1">
                    {formData.appIds.length === 0 ? (
                      <p className="text-xs text-slate-400">请先在上方勾选至少一个 AI 应用</p>
                    ) : (
                      formData.appIds.map((aid) => {
                        const info = appNameMap.get(aid);
                        if (!info) return null;
                        const endpoints = getAppEndpoints(info);
                        const selected = formData.apiConfigs[aid] || [];
                        return (
                          <div key={aid} className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/50 space-y-2">
                            <div className="text-xs font-semibold text-slate-800">
                              {info.name} <span className="font-mono font-normal text-slate-400">({aid})</span>
                            </div>
                            <div className="space-y-1.5">
                              {endpoints.map((ep) => {
                                const epKey = `${ep.method} ${ep.path}`;
                                const checked = selected.includes(epKey);
                                return (
                                  <label key={epKey} className="flex items-center gap-2.5 text-xs cursor-pointer">
                                    <button
                                      type="button"
                                      onClick={() => handleToggleEndpoint(aid, epKey)}
                                      className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                                        checked ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-300'
                                      }`}
                                    >
                                      {checked && <Check size={11} />}
                                    </button>
                                    <span
                                      className={`font-mono font-semibold w-10 ${
                                        ep.method === 'POST' ? 'text-emerald-700' : 'text-blue-700'
                                      }`}
                                    >
                                      {ep.method}
                                    </span>
                                    <span className="font-mono text-slate-700 truncate">{ep.path}</span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              <hr className="border-slate-100" />

              {/* 业务字段映射 */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-slate-900">业务字段映射</span>
                    <span title="当前业务所需的特殊字段，开启后可在应用提示词模板中作为业务变量直接引用">
                      <Info size={13} className="text-slate-400 cursor-help" />
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={formData.enableFields}
                    onClick={() => {
                      const next = !formData.enableFields;
                      setFormData({
                        ...formData,
                        enableFields: next,
                        businessFields:
                          next && formData.businessFields.length === 0
                            ? [{ id: `bf_${Date.now()}`, field: '', meaning: '', mapping: '' }]
                            : formData.businessFields,
                      });
                    }}
                    className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                      formData.enableFields ? 'bg-blue-600' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                        formData.enableFields ? 'translate-x-[18px]' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {formData.enableFields && (
                  <div className="space-y-2.5 pt-1">
                    <div className="grid grid-cols-12 gap-2 text-[11px] font-medium text-slate-500 px-1">
                      <div className="col-span-4">
                        <span className="text-red-500">*</span> 业务字段
                      </div>
                      <div className="col-span-4">
                        <span className="text-red-500">*</span> 含义
                      </div>
                      <div className="col-span-3">映射字段</div>
                      <div className="col-span-1" />
                    </div>
                    {formData.businessFields.map((bf) => (
                      <div key={bf.id} className="grid grid-cols-12 gap-2 items-center">
                        <input
                          type="text"
                          value={bf.field}
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              businessFields: formData.businessFields.map((x) =>
                                x.id === bf.id ? { ...x, field: e.target.value } : x
                              ),
                            })
                          }
                          placeholder="如: channel"
                          className="col-span-4 h-8 px-2.5 text-xs font-mono border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                        />
                        <input
                          type="text"
                          value={bf.meaning}
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              businessFields: formData.businessFields.map((x) =>
                                x.id === bf.id ? { ...x, meaning: e.target.value } : x
                              ),
                            })
                          }
                          placeholder="如: 投放渠道"
                          className="col-span-4 h-8 px-2.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                        />
                        <input
                          type="text"
                          value={bf.mapping}
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              businessFields: formData.businessFields.map((x) =>
                                x.id === bf.id ? { ...x, mapping: e.target.value } : x
                              ),
                            })
                          }
                          placeholder="如: utm_src"
                          className="col-span-3 h-8 px-2.5 text-xs font-mono border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                        />
                        <button
                          type="button"
                          disabled={formData.businessFields.length <= 1}
                          onClick={() =>
                            setFormData({
                              ...formData,
                              businessFields: formData.businessFields.filter((x) => x.id !== bf.id),
                            })
                          }
                          className="col-span-1 h-8 inline-flex items-center justify-center text-slate-400 hover:text-red-600 disabled:opacity-30"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                    {errors.businessFields && <p className="text-xs text-red-600">{errors.businessFields}</p>}
                    <button
                      type="button"
                      onClick={() =>
                        setFormData({
                          ...formData,
                          businessFields: [
                            ...formData.businessFields,
                            { id: `bf_${Date.now()}`, field: '', meaning: '', mapping: '' },
                          ],
                        })
                      }
                      className="text-xs text-blue-600 hover:underline inline-flex items-center gap-1"
                    >
                      <Plus size={13} /> 添加字段行
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsDrawerOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                className="px-5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
              >
                {isEditing ? '保存修改' : '确认创建'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={rotateTokenBiz !== null}
        title="重置业务线 API Token"
        description={`确定要重新生成「${rotateTokenBiz?.name || ''}」的 Bearer Token 吗？重置后旧 Token 将立即失效，外部调用方需同步更新鉴权头。`}
        confirmLabel="确认重置"
        onCancel={() => setRotateTokenBiz(null)}
        onConfirm={handleConfirmRotateToken}
      />

      <ConfirmModal
        open={deleteId !== null}
        title="删除业务线"
        description="确定要删除该业务线吗？删除后，该业务线的 API Token 和访问权限将立即失效。"
        onCancel={() => setDeleteId(null)}
        onConfirm={() => {
          if (deleteId) {
            deleteBusinessLine(deleteId);
            toast.success('业务线已删除');
          }
          setDeleteId(null);
        }}
      />
    </div>
  );
}
