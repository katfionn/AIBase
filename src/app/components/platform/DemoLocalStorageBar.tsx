import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  FolderOpen,
  HardDrive,
  RefreshCw,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react';
import { usePlatform } from '../../store/platformStore';
import { exportBrowserVectorsSnapshot } from '../../services/demoVectorStore';
import { BUILTIN_BENCHMARKS } from '../../utils/evaluationEngine';

interface DemoLocalStorageBarProps {
  module: 'knowledge_base' | 'dataset' | 'evaluation';
}

export function DemoLocalStorageBar({ module }: DemoLocalStorageBarProps) {
  const {
    db,
    runtimeMode,
    localDirStatus,
    browserVectorStats,
    bindLocalDir,
    reauthorizeLocalDir,
    unbindLocalDir,
    syncNowToLocalDir,
    syncBrowserVectorsNow,
    exportSnapshot,
    importSnapshot,
  } = usePlatform();

  const [modalOpen, setModalOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'warn'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (runtimeMode !== 'demo') return null;

  const totalSamples = db.datasets.reduce((acc, d) => acc + d.samples.length, 0);
  const totalDocs = db.knowledgeBases.reduce((acc, k) => acc + k.docs.length, 0);

  const moduleSummary =
    module === 'knowledge_base'
      ? `本地向量引擎：${browserVectorStats.totalVectors} 条 ${browserVectorStats.dimension} 维向量 · ${totalDocs} 篇文档 · 约 ${browserVectorStats.storageKbApprox} KB`
      : module === 'dataset'
        ? `本地数据资产：${db.datasets.length} 个数据集 · ${totalSamples} 条标注样本 · 支持目录 JSONL 自动同步`
        : `本地评测引擎：${(db.evaluations || []).length} 份评测报告 · 内置 ${BUILTIN_BENCHMARKS.length} 套全模态行业基准集 · 支持浏览器离线执行与目录落盘`;

  const handleBindDirectory = async () => {
    setBusy(true);
    setNotice(null);
    const res = await bindLocalDir();
    setBusy(false);
    if (res.ok) {
      setNotice({
        type: 'ok',
        text: res.loadedFromDir
          ? `已绑定目录「${res.dirName}」并恢复本地工作区数据与向量索引`
          : `已绑定本地目录「${res.dirName}」，全量数据、向量与 JSONL 已同步落盘`,
      });
    } else {
      setNotice({ type: 'warn', text: res.error || '未能绑定本地目录' });
      setModalOpen(true);
    }
  };

  const handleSyncNow = async () => {
    setBusy(true);
    setNotice(null);
    await syncBrowserVectorsNow();
    const res = await syncNowToLocalDir();
    setBusy(false);
    if (res.ok) {
      setNotice({ type: 'ok', text: `已将全量业务数据、向量索引、数据集 JSONL 同步至目录「${localDirStatus.dirName}」` });
    } else {
      setNotice({ type: 'warn', text: res.error || '目录写入失败' });
    }
  };

  const handleExportVectors = async () => {
    const entries = await exportBrowserVectorsSnapshot();
    const blob = new Blob(
      [
        JSON.stringify(
          {
            schemaVersion: '1.0',
            dimension: browserVectorStats.dimension,
            exportedAt: new Date().toISOString(),
            count: entries.length,
            entries,
          },
          null,
          2
        ),
      ],
      { type: 'application/json' }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aibase-vectors-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice({ type: 'ok', text: `已导出 ${entries.length} 条本地向量索引文件（aibase-vectors.json）` });
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      await importSnapshot(text);
      await syncBrowserVectorsNow();
      setNotice({ type: 'ok', text: `已从「${file.name}」恢复工作区数据并重建本地向量索引` });
    } catch (err) {
      setNotice({ type: 'warn', text: err instanceof Error ? err.message : '导入失败，请检查文件格式' });
    } finally {
      e.target.value = '';
    }
  };

  const isDirActive = localDirStatus.bound && localDirStatus.permission === 'granted';

  return (
    <>
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
              isDirActive
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-slate-50 border-slate-200 text-slate-600'
            }`}
          >
            {isDirActive ? <HardDrive className="w-4 h-4" /> : <Database className="w-4 h-4" />}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
              <span className="font-semibold text-slate-900">
                {isDirActive
                  ? `本地目录持久化：${localDirStatus.dirName}`
                  : localDirStatus.bound
                    ? `本地目录待授权：${localDirStatus.dirName}`
                    : '浏览器本地运行模式（IndexedDB + 离线向量索引）'}
              </span>
              {isDirActive && localDirStatus.lastSyncedAt && (
                <span className="text-slate-400 tabular-nums">
                  · 最近落盘 {localDirStatus.lastSyncedAt}
                  {localDirStatus.syncedFileCount ? `（${localDirStatus.syncedFileCount} 个文件）` : ''}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5 truncate tabular-nums">{moduleSummary}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isDirActive ? (
            <>
              <button
                type="button"
                onClick={handleSyncNow}
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                立即同步落盘
              </button>
              <button
                type="button"
                onClick={() => setModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-600 whitespace-nowrap shrink-0 cursor-pointer"
              >
                存储管理
              </button>
            </>
          ) : localDirStatus.bound ? (
            <button
              type="button"
              onClick={async () => {
                setBusy(true);
                const r = await reauthorizeLocalDir();
                setBusy(false);
                if (!r.ok) setNotice({ type: 'warn', text: r.error || '授权未通过' });
              }}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              恢复目录写入授权
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={handleBindDirectory}
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                选择本地目录保存
              </button>
              <button
                type="button"
                onClick={() => setModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs text-slate-600 whitespace-nowrap shrink-0 cursor-pointer"
              >
                存储与导出
              </button>
            </>
          )}
        </div>
      </div>

      {notice && (
        <div
          className={`px-3.5 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-amber-50 border-amber-200 text-amber-800'
          }`}
        >
          <span className="flex items-center gap-2">
            {notice.type === 'ok' ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
            )}
            {notice.text}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="text-current opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-xl shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">本地存储引擎与目录持久化</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Demo 模式下无需后端服务器，业务数据与 256 维向量检索均在本地完成
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              {/* 当前存储状态 */}
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70">
                  <div className="text-[11px] text-slate-500">浏览器本地数据库</div>
                  <div className="text-sm font-semibold text-slate-900 mt-1">IndexedDB 已启用</div>
                  <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    {db.knowledgeBases.length} 知识库 · {db.datasets.length} 数据集 · {(db.evaluations || []).length} 评测
                  </div>
                </div>
                <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70">
                  <div className="text-[11px] text-slate-500">本地向量检索引擎</div>
                  <div className="text-sm font-semibold text-slate-900 mt-1">{browserVectorStats.engineName}</div>
                  <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    {browserVectorStats.totalVectors} 条向量 · {browserVectorStats.dimension} 维 · 约 {browserVectorStats.storageKbApprox} KB
                  </div>
                </div>
              </div>

              {/* 本地磁盘目录同步说明 */}
              <div className="p-3.5 rounded-xl border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-slate-900">本地磁盘目录同步（File System Access）</div>
                  {localDirStatus.bound ? (
                    <span className="text-[11px] font-medium text-emerald-700">
                      已绑定：{localDirStatus.dirName}
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-500">未绑定</span>
                  )}
                </div>
                <p className="text-slate-600 leading-relaxed">
                  绑定本机文件夹后，平台会自动将工作区数据按结构写入您的硬盘，清缓存或换浏览器也能完整保留：
                </p>
                <div className="font-mono text-[11px] bg-slate-900 text-slate-200 rounded-lg p-3 leading-relaxed">
                  <div>├── aibase-demo-db.json &nbsp;&nbsp;&nbsp;# 全量配置、应用、评测与任务记录</div>
                  <div>├── aibase-vectors.json &nbsp;&nbsp;&nbsp;# 知识库 256 维本地向量索引快照</div>
                  <div>├── datasets/*.jsonl &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;# 标准微调/评测 JSONL 样本文件</div>
                  <div>└── knowledge_bases/*.json # 知识库文档与切片明细</div>
                </div>

                {!localDirStatus.supported && localDirStatus.unsupportedReason && (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 leading-relaxed">
                    {localDirStatus.unsupportedReason}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleBindDirectory}
                    disabled={busy || !localDirStatus.supported}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-medium whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    {localDirStatus.bound ? '更换本地目录' : '选择本地目录'}
                  </button>
                  {localDirStatus.bound && (
                    <>
                      <button
                        type="button"
                        onClick={handleSyncNow}
                        disabled={busy}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                        立即写入全部文件
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await unbindLocalDir();
                          setNotice({ type: 'ok', text: '已解绑本地目录，数据仍安全保存在浏览器 IndexedDB 中' });
                        }}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-rose-600 hover:border-rose-200 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        解绑目录
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* 手动导入导出与向量重建（在 iframe 或 Safari 下同样 100% 可用） */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => exportSnapshot()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    导出全量 JSON
                  </button>
                  <button
                    type="button"
                    onClick={handleExportVectors}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    导出向量快照
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    导入快照恢复
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={handleImportFile}
                    className="hidden"
                  />
                </div>

                <button
                  type="button"
                  onClick={async () => {
                    setBusy(true);
                    const s = await syncBrowserVectorsNow();
                    setBusy(false);
                    setNotice({ type: 'ok', text: `已重建本地向量索引，共 ${s.totalVectors} 条 256 维向量` });
                  }}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 font-medium whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                  重建向量索引
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
