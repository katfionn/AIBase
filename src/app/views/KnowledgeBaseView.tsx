import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  FileText,
  FolderOpen,
  Layers,
  Link2,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
  Edit2,
  Play,
} from 'lucide-react';
import { toast } from 'sonner';
import { usePlatform } from '../store/platformStore';
import type { KnowledgeBase, KnowledgeChunk, KnowledgeDoc } from '../types/platform';
import {
  retrieveChunksFromKnowledgeBase,
  splitDocumentIntoChunks,
  type RetrievalHit,
} from '../utils/ragChunker';
import { ConfirmModal } from '../components/platform/ConfirmModal';
import { DataTableFooter } from '../components/platform/DataTableFooter';
import { DemoLocalStorageBar } from '../components/platform/DemoLocalStorageBar';
import { searchBrowserVectors } from '../services/demoVectorStore';
import { DEFAULT_ICON_BY_KEY } from '../utils/appIcons';
import { GroupedModelSelect } from '../components/models/GroupedModelSelect';
import { ProviderIcon } from '../components/models/ProviderIcon';
import { getModelReadiness } from '../utils/modelConfigRegistry';
import { GlassSelect } from '../components/obsidian/GlassSelect';

type KbSection = 'docs' | 'retrieval' | 'apps' | 'settings';
type ImportSourceType = 'file' | 'text' | 'qa';

const RETRIEVAL_LABEL: Record<'vector' | 'fulltext' | 'hybrid', string> = {
  vector: '向量检索',
  fulltext: '全文检索',
  hybrid: '混合检索',
};

const SOURCE_LABEL: Record<'file' | 'text' | 'qa', string> = {
  file: '本地文件',
  text: '在线文本',
  qa: '问答对',
};

interface DraftImportFile {
  id: string;
  title: string;
  fileName?: string;
  fileSizeBytes?: number;
  content: string;
  tags: string[];
  sourceType: ImportSourceType;
}

function highlightMatchedText(text: string, terms: string[]): React.ReactNode {
  if (!terms.length) return text;
  const escaped = terms
    .filter((t) => t.trim().length > 0)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!escaped.length) return text;
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(regex);
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark key={idx} className="bg-amber-100 text-slate-900 rounded px-0.5 font-medium">
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export function KnowledgeBaseView() {
  const {
    db,
    runtimeMode,
    upsertKnowledgeBase,
    deleteKnowledgeBase,
    addKnowledgeDoc,
    updateKnowledgeDoc,
    deleteKnowledgeDoc,
    upsertKnowledgeChunk,
    toggleKnowledgeChunk,
    deleteKnowledgeChunk,
    toggleChatAppKnowledgeBase,
  } = usePlatform();

  // 一级目录状态
  const [activeKbId, setActiveKbId] = useState<string | null>(null);
  const [listSearch, setListSearch] = useState('');
  const [listModeFilter, setListModeFilter] = useState<'' | 'vector' | 'fulltext' | 'hybrid'>('');
  const [createKbOpen, setCreateKbOpen] = useState(false);
  const [createKbForm, setCreateKbForm] = useState({
    name: '',
    desc: '',
    embeddingModel: 'text-embedding-3-large',
    indexMode: 'high_quality' as 'high_quality' | 'economy',
    retrievalMode: 'hybrid' as 'vector' | 'fulltext' | 'hybrid',
    chunkSize: 400,
    chunkOverlap: 50,
  });
  const [deleteKbTarget, setDeleteKbTarget] = useState<KnowledgeBase | null>(null);

  // 二级工作区状态
  const [section, setSection] = useState<KbSection>('docs');
  const [inspectDocId, setInspectDocId] = useState<string | null>(null);
  const [importWizardOpen, setImportWizardOpen] = useState(false);

  // 文档列表过滤与分页
  const [docSearch, setDocSearch] = useState('');
  const [docStatusFilter, setDocStatusFilter] = useState<'all' | 'enabled' | 'disabled'>('all');
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [docPage, setDocPage] = useState(1);
  const [docPageSize, setDocPageSize] = useState(10);
  const [deleteDocTarget, setDeleteDocTarget] = useState<KnowledgeDoc | null>(null);

  // 三步导入向导状态
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);
  const [importSource, setImportSource] = useState<ImportSourceType>('file');
  const [draftFiles, setDraftFiles] = useState<DraftImportFile[]>([]);
  const [textDraft, setTextDraft] = useState({ title: '', tags: '', content: '' });
  const [qaPairs, setQaPairs] = useState<{ q: string; a: string }[]>([{ q: '', a: '' }]);
  const [qaTitle, setQaTitle] = useState('');
  const [chunkDelimiter, setChunkDelimiter] = useState('\\n\\n');
  const [chunkSize, setChunkSize] = useState(320);
  const [chunkOverlap, setChunkOverlap] = useState(40);
  const [normalizeWs, setNormalizeWs] = useState(true);
  const [stripUrls, setStripUrls] = useState(false);
  const [importedSummary, setImportedSummary] = useState<{ docCount: number; chunkCount: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 分段详情状态
  const [chunkSearch, setChunkSearch] = useState('');
  const [chunkFilter, setChunkFilter] = useState<'all' | 'enabled' | 'disabled'>('all');
  const [editingChunk, setEditingChunk] = useState<{
    id?: string;
    content: string;
    keywords: string;
  } | null>(null);

  // 召回测试沙盒状态
  const [queryText, setQueryText] = useState('');
  const [testMode, setTestMode] = useState<'vector' | 'fulltext' | 'hybrid'>('hybrid');
  const [testAlpha, setTestAlpha] = useState(0.7);
  const [testTopK, setTestTopK] = useState(4);
  const [testThreshold, setTestThreshold] = useState(0.25);
  const [testRerank, setTestRerank] = useState(true);
  const [testHits, setTestHits] = useState<RetrievalHit[] | null>(null);
  const [testLatency, setTestLatency] = useState(0);
  const [queryHistory, setQueryHistory] = useState<{ query: string; hits: number; time: string }[]>([]);

  // 知识库设置表单
  const [settingsForm, setSettingsForm] = useState<{
    name: string;
    desc: string;
    embeddingModel: string;
    indexMode: 'high_quality' | 'economy';
    chunkSize: number;
    chunkOverlap: number;
    delimiter: string;
    retrievalMode: 'vector' | 'fulltext' | 'hybrid';
    hybridAlpha: number;
    topK: number;
    scoreThreshold: number;
    rerankEnabled: boolean;
  } | null>(null);



  const activeKb = useMemo(
    () => (activeKbId ? db.knowledgeBases.find((k) => k.id === activeKbId) || null : null),
    [db.knowledgeBases, activeKbId]
  );

  const inspectedDoc = useMemo(
    () => (activeKb && inspectDocId ? activeKb.docs.find((d) => d.id === inspectDocId) || null : null),
    [activeKb, inspectDocId]
  );

  const linkedAppsCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const app of db.chatApps) {
      for (const kid of app.knowledgeBaseIds || []) {
        map.set(kid, (map.get(kid) || 0) + 1);
      }
    }
    return map;
  }, [db.chatApps]);

  const filteredKbs = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    return db.knowledgeBases.filter((kb) => {
      if (q && !kb.name.toLowerCase().includes(q) && !kb.desc.toLowerCase().includes(q)) return false;
      if (listModeFilter && (kb.retrievalMode || 'hybrid') !== listModeFilter) return false;
      return true;
    });
  }, [db.knowledgeBases, listSearch, listModeFilter]);

  const openKbWorkspace = (kb: KnowledgeBase) => {
    setActiveKbId(kb.id);
    setSection('docs');
    setInspectDocId(null);
    setImportWizardOpen(false);
    setSelectedDocIds([]);
    setTestMode(kb.retrievalMode || 'hybrid');
    setTestAlpha(kb.hybridAlpha ?? 0.7);
    setTestTopK(kb.topK ?? 4);
    setTestThreshold(kb.scoreThreshold ?? 0.3);
    setTestRerank(kb.rerankEnabled ?? true);
    setTestHits(null);
    setQueryText('');
    setSettingsForm({
      name: kb.name,
      desc: kb.desc,
      embeddingModel: kb.embeddingModel,
      indexMode: kb.indexMode || 'high_quality',
      chunkSize: kb.chunkSize || 400,
      chunkOverlap: kb.chunkOverlap ?? 40,
      delimiter: kb.delimiter || '\\n\\n',
      retrievalMode: kb.retrievalMode || 'hybrid',
      hybridAlpha: kb.hybridAlpha ?? 0.7,
      topK: kb.topK ?? 4,
      scoreThreshold: kb.scoreThreshold ?? 0.35,
      rerankEnabled: kb.rerankEnabled ?? true,
    });
  };

  const openImportWizard = () => {
    if (!activeKb) return;
    setWizardStep(1);
    setImportSource('file');
    setDraftFiles([]);
    setTextDraft({ title: '', tags: '', content: '' });
    setQaPairs([{ q: '', a: '' }]);
    setQaTitle('');
    setChunkDelimiter(activeKb.delimiter || '\\n\\n');
    setChunkSize(activeKb.chunkSize || 320);
    setChunkOverlap(activeKb.chunkOverlap ?? 40);
    setNormalizeWs(true);
    setStripUrls(false);
    setImportedSummary(null);
    setImportWizardOpen(true);
    setInspectDocId(null);
    setSection('docs');
  };

  const handleLocalFileSelect = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const loaded: DraftImportFile[] = [];
    for (const file of Array.from(files)) {
      try {
        const text = await file.text();
        if (!text.trim()) continue;
        loaded.push({
          id: `df_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          title: file.name,
          fileName: file.name,
          fileSizeBytes: file.size,
          content: text,
          tags: [file.name.split('.').pop()?.toUpperCase() || 'TXT'],
          sourceType: 'file',
        });
      } catch {
        toast.error(`读取文件「${file.name}」失败`);
      }
    }
    if (loaded.length > 0) {
      setDraftFiles((prev) => [...prev, ...loaded]);
      toast.success(`已载入 ${loaded.length} 个文件`);
    }
  };

  // 将步骤 1 的数据源汇总为待切分文档清单
  const pendingImportDocs = useMemo<DraftImportFile[]>(() => {
    if (importSource === 'file') return draftFiles;
    if (importSource === 'text') {
      if (!textDraft.title.trim() || !textDraft.content.trim()) return [];
      return [
        {
          id: 'draft_text',
          title: textDraft.title.trim(),
          content: textDraft.content,
          tags: textDraft.tags
            .split(/[,，\s]+/)
            .map((s) => s.trim())
            .filter(Boolean),
          sourceType: 'text',
        },
      ];
    }
    const validPairs = qaPairs.filter((p) => p.q.trim() && p.a.trim());
    if (validPairs.length === 0) return [];
    const compiled = validPairs.map((p, idx) => `Q${idx + 1}: ${p.q.trim()}\nA${idx + 1}: ${p.a.trim()}`).join('\n\n');
    return [
      {
        id: 'draft_qa',
        title: qaTitle.trim() || `问答知识集 (${validPairs.length} 组)`,
        content: compiled,
        tags: ['QA问答'],
        sourceType: 'qa',
      },
    ];
  }, [importSource, draftFiles, textDraft, qaPairs, qaTitle]);

  // 步骤 2 实时分段预览计算
  const previewChunkGroups = useMemo(() => {
    return pendingImportDocs.map((doc) => {
      const chunks = splitDocumentIntoChunks(doc.content, {
        delimiter: chunkDelimiter,
        chunkSize,
        chunkOverlap,
        normalizeWhitespace: normalizeWs,
        stripUrls,
      });
      return { doc, chunks };
    });
  }, [pendingImportDocs, chunkDelimiter, chunkSize, chunkOverlap, normalizeWs, stripUrls]);

  const totalPreviewChunks = useMemo(
    () => previewChunkGroups.reduce((sum, g) => sum + g.chunks.length, 0),
    [previewChunkGroups]
  );

  const handleCommitImport = () => {
    if (!activeKb || previewChunkGroups.length === 0) return;
    let totalChunks = 0;
    for (const group of previewChunkGroups) {
      totalChunks += group.chunks.length;
      addKnowledgeDoc(activeKb.id, {
        title: group.doc.title,
        content: group.doc.content,
        tags: group.doc.tags,
        sourceType: group.doc.sourceType,
        fileName: group.doc.fileName,
        fileSizeBytes: group.doc.fileSizeBytes,
        charCount: group.doc.content.length,
        enabled: true,
        indexStatus: 'indexed',
        delimiter: chunkDelimiter,
        chunkSize,
        chunkOverlap,
        chunks: group.chunks,
      });
    }
    setImportedSummary({ docCount: previewChunkGroups.length, chunkCount: totalChunks });
    setWizardStep(3);
    toast.success(`已入库 ${previewChunkGroups.length} 篇文档，共生成 ${totalChunks} 个分段`);
  };

  const handleCreateKbSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!createKbForm.name.trim()) {
      toast.error('请填写知识库名称');
      return;
    }
    upsertKnowledgeBase({
      name: createKbForm.name.trim(),
      desc: createKbForm.desc.trim(),
      embeddingModel: createKbForm.embeddingModel,
      indexMode: createKbForm.indexMode,
      retrievalMode: createKbForm.retrievalMode,
      chunkSize: Number(createKbForm.chunkSize) || 400,
      chunkOverlap: Number(createKbForm.chunkOverlap) || 50,
      delimiter: '\\n\\n',
      hybridAlpha: 0.7,
      topK: 4,
      scoreThreshold: 0.35,
      rerankEnabled: true,
      rerankModel: 'bge-reranker-v2-m3',
    });
    setCreateKbOpen(false);
    setCreateKbForm({
      name: '',
      desc: '',
      embeddingModel: 'text-embedding-3-large',
      indexMode: 'high_quality',
      retrievalMode: 'hybrid',
      chunkSize: 400,
      chunkOverlap: 50,
    });
    toast.success('知识库已创建');
  };

  const handleRunRetrievalTest = async (overrideQuery?: string) => {
    if (!activeKb) return;
    const q = (overrideQuery ?? queryText).trim();
    if (!q) {
      toast.error('请输入要测试的查询问题');
      return;
    }
    if (overrideQuery !== undefined) setQueryText(overrideQuery);
    const t0 = performance.now();

    if (runtimeMode === 'demo') {
      const vecRes = await searchBrowserVectors([activeKb.id], q, {
        topK: testTopK,
        minScore: Math.max(0.05, testThreshold * 0.45),
        searchMode: testMode === 'fulltext' ? 'keyword' : testMode,
      });

      const mapped: RetrievalHit[] = [];
      for (const hit of vecRes.hits) {
        const doc = activeKb.docs.find((d) => d.id === hit.docId);
        if (!doc) continue;
        const chunk =
          (doc.chunks || []).find((c) => c.id === hit.chunkId) || {
            id: hit.chunkId,
            index: hit.chunkIndex,
            content: hit.content,
            charCount: hit.content.length,
            enabled: true,
            keywords: hit.matchedTerms,
            hitCount: 0,
          };
        mapped.push({
          doc,
          chunk,
          score: hit.hybridScore,
          vectorScore: hit.vectorScore,
          keywordScore: hit.keywordScore,
          matchedTerms: hit.matchedTerms,
        });
      }

      const finalHits =
        mapped.length > 0
          ? mapped
          : retrieveChunksFromKnowledgeBase(activeKb, q, {
              mode: testMode,
              hybridAlpha: testAlpha,
              topK: testTopK,
              scoreThreshold: testThreshold,
              rerankEnabled: testRerank,
            });
      setTestHits(finalHits);
      setTestLatency(vecRes.latencyMs);
      const nowTime = new Date().toTimeString().slice(0, 8);
      setQueryHistory((prev) =>
        [{ query: q, hits: finalHits.length, time: nowTime }, ...prev.filter((h) => h.query !== q)].slice(0, 8)
      );
      return;
    }

    const hits = retrieveChunksFromKnowledgeBase(activeKb, q, {
      mode: testMode,
      hybridAlpha: testAlpha,
      topK: testTopK,
      scoreThreshold: testThreshold,
      rerankEnabled: testRerank,
    });
    const elapsed = Math.max(12, Math.round(performance.now() - t0 + 18 + Math.random() * 24));
    setTestHits(hits);
    setTestLatency(elapsed);
    const nowTime = new Date().toTimeString().slice(0, 8);
    setQueryHistory((prev) => [{ query: q, hits: hits.length, time: nowTime }, ...prev.filter((h) => h.query !== q)].slice(0, 8));
  };

  // 文档过滤与分页
  const filteredDocs = useMemo(() => {
    if (!activeKb) return [];
    const q = docSearch.trim().toLowerCase();
    return activeKb.docs.filter((doc) => {
      if (q && !doc.title.toLowerCase().includes(q) && !doc.tags.some((t) => t.toLowerCase().includes(q))) {
        return false;
      }
      const isEnabled = doc.enabled !== false;
      if (docStatusFilter === 'enabled' && !isEnabled) return false;
      if (docStatusFilter === 'disabled' && isEnabled) return false;
      return true;
    });
  }, [activeKb, docSearch, docStatusFilter]);

  const pagedDocs = useMemo(() => {
    const start = (docPage - 1) * docPageSize;
    return filteredDocs.slice(start, start + docPageSize);
  }, [filteredDocs, docPage, docPageSize]);

  // 分段过滤
  const filteredChunks = useMemo(() => {
    if (!inspectedDoc) return [];
    const chunks = inspectedDoc.chunks || [];
    const q = chunkSearch.trim().toLowerCase();
    return chunks.filter((c) => {
      if (chunkFilter === 'enabled' && !c.enabled) return false;
      if (chunkFilter === 'disabled' && c.enabled) return false;
      if (q && !c.content.toLowerCase().includes(q) && !c.keywords.some((k) => k.toLowerCase().includes(q))) {
        return false;
      }
      return true;
    });
  }, [inspectedDoc, chunkSearch, chunkFilter]);

  // =========================================================================
  // 视图 A：一级知识库目录页
  // =========================================================================
  if (!activeKb) {
    return (
      <div className="h-full flex flex-col bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <h1 className="text-base font-semibold text-slate-900">知识库</h1>
          <button
            type="button"
            onClick={() => setCreateKbOpen(true)}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus size={15} /> 新建知识库
          </button>
        </div>

        {/* Demo 模式本地向量索引与目录持久化栏 */}
        {runtimeMode === 'demo' && (
          <div className="px-5 pt-3 shrink-0">
            <DemoLocalStorageBar module="knowledge_base" />
          </div>
        )}

        {/* 检索与模式筛选栏 */}
        <div className="px-5 py-3 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={listSearch}
                onChange={(e) => setListSearch(e.target.value)}
                placeholder="搜索知识库名称或描述"
                className="h-8 pl-8 pr-3 w-64 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
              />
            </div>
            <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-md text-xs">
              {(
                [
                  { id: '', label: '全部' },
                  { id: 'hybrid', label: '混合检索' },
                  { id: 'vector', label: '向量检索' },
                  { id: 'fulltext', label: '全文检索' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id || 'all'}
                  type="button"
                  onClick={() => setListModeFilter(item.id)}
                  className={`px-2.5 py-1 rounded text-xs transition-colors cursor-pointer whitespace-nowrap ${
                    listModeFilter === item.id
                      ? 'bg-white text-slate-900 font-medium shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
          <div className="text-xs text-slate-500 tabular-nums">
            共 {filteredKbs.length} 个知识库 ·{' '}
            {filteredKbs.reduce((s, k) => s + k.docs.length, 0)} 篇文档 ·{' '}
            {filteredKbs.reduce((s, k) => s + k.docs.reduce((ds, d) => ds + (d.chunks?.length || d.chunkCount), 0), 0)} 个分段
          </div>
        </div>

        {/* 知识库卡片网格 */}
        <div className="flex-1 overflow-y-auto p-5">
          {filteredKbs.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center">
              <FolderOpen className="w-10 h-10 text-slate-300 mb-3" />
              <p className="text-sm font-medium text-slate-700">暂无匹配的知识库</p>
              <p className="text-xs text-slate-500 mt-1">新建知识库并导入文档，即可为对话应用提供精准检索增强</p>
              <button
                type="button"
                onClick={() => setCreateKbOpen(true)}
                className="mt-4 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-lg cursor-pointer"
              >
                新建第一个知识库
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredKbs.map((kb) => {
                const totalChunks = kb.docs.reduce((sum, d) => sum + (d.chunks?.length || d.chunkCount), 0);
                const totalChars = kb.docs.reduce((sum, d) => sum + (d.charCount ?? d.content.length), 0);
                const linkedCount = linkedAppsCountMap.get(kb.id) || 0;
                const mode = kb.retrievalMode || 'hybrid';

                return (
                  <div
                    key={kb.id}
                    onClick={() => openKbWorkspace(kb)}
                    className="group bg-white border border-slate-200 hover:border-blue-400 rounded-xl p-5 flex flex-col justify-between transition-colors cursor-pointer"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                            <BookOpen size={18} />
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-slate-900 group-hover:text-blue-600 transition-colors truncate">
                              {kb.name}
                            </h3>
                            <div className="text-[11px] text-slate-500 font-mono mt-0.5 flex items-center gap-1 truncate">
                              <ProviderIcon
                                provider={
                                  db.models.find((m) => m.id === kb.embeddingModel)?.provider || 'OpenAI'
                                }
                                size={13}
                              />
                              <span className="truncate">{kb.embeddingModel}</span>
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteKbTarget(kb);
                          }}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded hover:bg-red-50 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                          title="删除知识库"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>

                      <p className="text-xs text-slate-600 mt-3 leading-relaxed line-clamp-2 min-h-[36px]">
                        {kb.desc || '暂无知识库说明'}
                      </p>
                    </div>

                    <div className="mt-4 pt-3.5 border-t border-slate-100 space-y-2">
                      <div className="flex items-center justify-between text-xs text-slate-600 tabular-nums">
                        <span>
                          {kb.docs.length} 篇文档 · {totalChunks} 分段 · {totalChars.toLocaleString()} 字
                        </span>
                        <span className="text-blue-600 font-medium">{linkedCount} 个关联应用</span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>
                          {RETRIEVAL_LABEL[mode]} · Top {kb.topK ?? 4}
                          {kb.rerankEnabled !== false ? ' · Rerank' : ''}
                        </span>
                        <span className="font-mono tabular-nums">{kb.updatedAt.slice(0, 16)}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 新建知识库弹窗 */}
        {createKbOpen && (
          <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
            <form
              onSubmit={handleCreateKbSubmit}
              className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-2xl overflow-hidden"
            >
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">新建知识库</h3>
                <button
                  type="button"
                  onClick={() => setCreateKbOpen(false)}
                  className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
              <div className="p-5 space-y-4 text-xs">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    <span className="text-red-500 mr-1">*</span>知识库名称
                  </label>
                  <input
                    value={createKbForm.name}
                    onChange={(e) => setCreateKbForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="例如：售后政策与客服 SOP 知识库"
                    className="w-full h-9 px-3 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">用途说明</label>
                  <textarea
                    rows={2}
                    value={createKbForm.desc}
                    onChange={(e) => setCreateKbForm((f) => ({ ...f, desc: e.target.value }))}
                    placeholder="描述该知识库包含的业务资料范围，便于应用配置时识别"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">向量模型（按模型渠道分组）</label>
                    <GroupedModelSelect
                      value={createKbForm.embeddingModel}
                      onChange={(modelId) => setCreateKbForm((f) => ({ ...f, embeddingModel: modelId }))}
                      models={db.models}
                      channels={db.channels}
                      deployments={db.deployments || []}
                      filterFn={(m) =>
                        m.type === '向量模型' || Boolean(m.capabilities?.outputModalities.includes('embedding'))
                      }
                      placeholder="选择向量模型..."
                      emptyText="暂无向量模型，请先在模型管理登记"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">默认检索策略</label>
                    <GlassSelect
                      value={createKbForm.retrievalMode}
                      onChange={(e) =>
                        setCreateKbForm((f) => ({
                          ...f,
                          retrievalMode: e.target.value as 'vector' | 'fulltext' | 'hybrid',
                        }))
                      }
                      className="w-full h-9 px-2.5 border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="hybrid">混合检索</option>
                      <option value="vector">向量检索</option>
                      <option value="fulltext">全文检索</option>
                    </GlassSelect>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">默认分段上限（字符）</label>
                    <input
                      type="number"
                      min={120}
                      max={2048}
                      value={createKbForm.chunkSize}
                      onChange={(e) => setCreateKbForm((f) => ({ ...f, chunkSize: Number(e.target.value) }))}
                      className="w-full h-9 px-3 border border-slate-200 rounded-lg tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">分段重叠长度（字符）</label>
                    <input
                      type="number"
                      min={0}
                      max={256}
                      value={createKbForm.chunkOverlap}
                      onChange={(e) => setCreateKbForm((f) => ({ ...f, chunkOverlap: Number(e.target.value) }))}
                      className="w-full h-9 px-3 border border-slate-200 rounded-lg tabular-nums"
                    />
                  </div>
                </div>
              </div>
              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreateKbOpen(false)}
                  className="px-4 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                >
                  创建知识库
                </button>
              </div>
            </form>
          </div>
        )}

        <ConfirmModal
          open={Boolean(deleteKbTarget)}
          title="确认删除知识库"
          description={`确定删除知识库「${deleteKbTarget?.name || ''}」及其全部文档和分段索引吗？关联的对话应用将自动解除挂载。`}
          confirmLabel="确认删除"
          danger
          onConfirm={() => {
            if (deleteKbTarget) {
              deleteKnowledgeBase(deleteKbTarget.id);
              toast.success('知识库已删除');
            }
            setDeleteKbTarget(null);
          }}
          onCancel={() => setDeleteKbTarget(null)}
        />
      </div>
    );
  }

  // =========================================================================
  // 视图 B：单个知识库工作区（文档管理 / 三步导入 / 分段详情 / 召回测试 / 关联应用 / 设置）
  // =========================================================================
  const kbTotalChunks = activeKb.docs.reduce((sum, d) => sum + (d.chunks?.length || d.chunkCount), 0);
  const linkedApps = db.chatApps.filter((a) => (a.knowledgeBaseIds || []).includes(activeKb.id));

  return (
    <div className="h-full flex flex-col bg-white rounded-xl border border-slate-200 overflow-hidden">
      {/* 工作区顶部栏 */}
      <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              setActiveKbId(null);
              setInspectDocId(null);
              setImportWizardOpen(false);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-slate-600 border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer shrink-0"
          >
            <ArrowLeft size={14} /> 知识库列表
          </button>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 truncate">{activeKb.name}</h2>
            <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums truncate">
              {activeKb.docs.length} 篇文档 · {kbTotalChunks} 个分段 · {RETRIEVAL_LABEL[activeKb.retrievalMode || 'hybrid']} ·{' '}
              <span className="font-mono">{activeKb.embeddingModel}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setImportWizardOpen(false);
              setInspectDocId(null);
              setSection('retrieval');
            }}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Play size={13} /> 召回测试
          </button>
          <button
            type="button"
            onClick={openImportWizard}
            className="px-3.5 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Upload size={13} /> 导入文档
          </button>
        </div>
      </div>

      {/* 主体：左侧二级导航 + 右侧工作区 */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <aside className="w-48 border-r border-slate-200 bg-slate-50/50 p-2.5 space-y-1 shrink-0">
          {(
            [
              { id: 'docs' as const, label: '文档管理', count: activeKb.docs.length, icon: FileText },
              { id: 'retrieval' as const, label: '召回测试', icon: SlidersHorizontal },
              { id: 'apps' as const, label: '关联应用', count: linkedApps.length, icon: Link2 },
              { id: 'settings' as const, label: '知识库设置', icon: Settings },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = section === item.id && !importWizardOpen;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setImportWizardOpen(false);
                  setInspectDocId(null);
                  setSection(item.id);
                }}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-md text-xs transition-colors cursor-pointer ${
                  active
                    ? 'bg-blue-50 text-blue-600 font-medium'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Icon size={14} />
                  <span>{item.label}</span>
                </span>
                {'count' in item && (
                  <span className="text-[11px] font-mono tabular-nums text-slate-400">{item.count}</span>
                )}
              </button>
            );
          })}
        </aside>

        {/* 右侧动态面板 */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          {/* ====== 子视图 0：三步文档导入向导 ====== */}
          {importWizardOpen && (
            <div className="flex-1 flex flex-col overflow-hidden">
              {/* 步骤条 */}
              <div className="px-6 py-3.5 border-b border-slate-200 bg-slate-50/60 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-6 text-xs">
                  {[
                    { step: 1 as const, label: '1. 选择数据源' },
                    { step: 2 as const, label: '2. 分段清洗与预览' },
                    { step: 3 as const, label: '3. 完成索引入库' },
                  ].map((s) => (
                    <div
                      key={s.step}
                      className={`flex items-center gap-2 ${
                        wizardStep === s.step
                          ? 'text-blue-600 font-semibold'
                          : wizardStep > s.step
                            ? 'text-emerald-700 font-medium'
                            : 'text-slate-400'
                      }`}
                    >
                      <span
                        className={`w-5 h-5 rounded-full text-[11px] flex items-center justify-center border ${
                          wizardStep === s.step
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : wizardStep > s.step
                              ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                              : 'border-slate-300 text-slate-400'
                        }`}
                      >
                        {wizardStep > s.step ? <Check size={11} /> : s.step}
                      </span>
                      <span>{s.label}</span>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setImportWizardOpen(false)}
                  className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  退出导入
                </button>
              </div>

              {/* Step 1: 选择数据源 */}
              {wizardStep === 1 && (
                <div className="flex-1 overflow-y-auto p-6 space-y-5">
                  <div className="grid grid-cols-3 gap-3 max-w-2xl">
                    {(
                      [
                        { id: 'file' as const, title: '上传本地文件', desc: '支持 .md / .txt / .csv / .json 批量导入' },
                        { id: 'text' as const, title: '在线录入文本', desc: '直接粘贴规范文档或业务说明' },
                        { id: 'qa' as const, title: '批量问答对 (QA)', desc: '按问-答结构精准切分，提升客服命中率' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setImportSource(opt.id)}
                        className={`text-left p-4 rounded-lg border transition-colors cursor-pointer ${
                          importSource === opt.id
                            ? 'border-blue-600 bg-blue-50/50'
                            : 'border-slate-200 hover:border-slate-300 bg-white'
                        }`}
                      >
                        <div className="text-xs font-semibold text-slate-900">{opt.title}</div>
                        <div className="text-[11px] text-slate-500 mt-1">{opt.desc}</div>
                      </button>
                    ))}
                  </div>

                  {importSource === 'file' && (
                    <div className="max-w-2xl space-y-4">
                      <div
                        onClick={() => fileInputRef.current?.click()}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          handleLocalFileSelect(e.dataTransfer.files);
                        }}
                        className="border-2 border-dashed border-slate-300 hover:border-blue-500 rounded-xl p-8 text-center bg-slate-50/60 transition-colors cursor-pointer"
                      >
                        <Upload className="w-7 h-7 text-slate-400 mx-auto mb-2" />
                        <p className="text-xs font-medium text-slate-700">点击选择文件或拖拽到此处上传</p>
                        <p className="text-[11px] text-slate-500 mt-1">
                          支持 Markdown (.md)、纯文本 (.txt)、CSV、JSON，可一次选择多个文件
                        </p>
                        <input
                          ref={fileInputRef}
                          type="file"
                          multiple
                          accept=".md,.txt,.csv,.json,text/plain,text/markdown"
                          className="hidden"
                          onChange={(e) => {
                            handleLocalFileSelect(e.target.files);
                            e.target.value = '';
                          }}
                        />
                      </div>

                      {draftFiles.length > 0 && (
                        <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                          {draftFiles.map((f) => (
                            <div key={f.id} className="px-4 py-2.5 flex items-center justify-between text-xs">
                              <div className="flex items-center gap-2 min-w-0">
                                <FileText size={14} className="text-blue-600 shrink-0" />
                                <span className="font-medium text-slate-800 truncate">{f.title}</span>
                                <span className="text-slate-400 font-mono tabular-nums">
                                  {f.content.length.toLocaleString()} 字
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => setDraftFiles((prev) => prev.filter((x) => x.id !== f.id))}
                                className="text-slate-400 hover:text-red-600 cursor-pointer"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {importSource === 'text' && (
                    <div className="max-w-2xl space-y-3.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-slate-700">文档基础内容</span>
                        <button
                          type="button"
                          onClick={() =>
                            setTextDraft({
                              title: '海外售后退换货与赔付标准.md',
                              tags: '售后, 退换货, 欧美区',
                              content:
                                '一、7 天无理由退货规则\n商品签收后 7 个自然日内，保持外包装完好且未影响二次销售，支持全额原路退款；定制刻字类与个人贴身用品不在无理由退货范围内。\n\n二、质量问题极速补发\n若买家提供开箱破损照片或功能故障视频，客服可在工单系统直接发起免费补发或 100% 退款，单笔 50 美元以下无需退回原件。\n\n三、物流超期赔付标准\n标准渠道超过承诺时效 10 个工作日未妥投，系统自动发放 15% 订单金额无门槛优惠券；超过 25 个工作日确认丢件则全额赔付。',
                            })
                          }
                          className="text-blue-600 hover:underline cursor-pointer"
                        >
                          填入示例文档
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <input
                          value={textDraft.title}
                          onChange={(e) => setTextDraft((d) => ({ ...d, title: e.target.value }))}
                          placeholder="文档标题（如：售后退换货标准.md）"
                          className="h-9 px-3 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                        />
                        <input
                          value={textDraft.tags}
                          onChange={(e) => setTextDraft((d) => ({ ...d, tags: e.target.value }))}
                          placeholder="标签（逗号分隔，如：售后, 客服）"
                          className="h-9 px-3 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                        />
                      </div>
                      <textarea
                        rows={10}
                        value={textDraft.content}
                        onChange={(e) => setTextDraft((d) => ({ ...d, content: e.target.value }))}
                        placeholder="粘贴或输入文档正文，建议按空行分段以便自动切分..."
                        className="w-full p-3 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 leading-relaxed"
                      />
                    </div>
                  )}

                  {importSource === 'qa' && (
                    <div className="max-w-2xl space-y-3 text-xs">
                      <input
                        value={qaTitle}
                        onChange={(e) => setQaTitle(e.target.value)}
                        placeholder="问答集合标题（如：常见问题 FAQ）"
                        className="w-full h-9 px-3 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                      <div className="space-y-2.5">
                        {qaPairs.map((pair, idx) => (
                          <div key={idx} className="p-3 border border-slate-200 rounded-lg space-y-2 bg-slate-50/50">
                            <div className="flex items-center justify-between">
                              <span className="font-medium text-slate-600">问答 #{idx + 1}</span>
                              {qaPairs.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => setQaPairs((prev) => prev.filter((_, i) => i !== idx))}
                                  className="text-slate-400 hover:text-red-600 cursor-pointer"
                                >
                                  <Trash2 size={13} />
                                </button>
                              )}
                            </div>
                            <input
                              value={pair.q}
                              onChange={(e) =>
                                setQaPairs((prev) => prev.map((p, i) => (i === idx ? { ...p, q: e.target.value } : p)))
                              }
                              placeholder="用户常见问题 (Question)"
                              className="w-full h-8 px-2.5 bg-white border border-slate-200 rounded"
                            />
                            <textarea
                              rows={2}
                              value={pair.a}
                              onChange={(e) =>
                                setQaPairs((prev) => prev.map((p, i) => (i === idx ? { ...p, a: e.target.value } : p)))
                              }
                              placeholder="标准回复内容 (Answer)"
                              className="w-full p-2.5 bg-white border border-slate-200 rounded"
                            />
                          </div>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => setQaPairs((prev) => [...prev, { q: '', a: '' }])}
                        className="text-blue-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus size={13} /> 添加一组问答
                      </button>
                    </div>
                  )}

                  <div className="pt-2">
                    <button
                      type="button"
                      disabled={pendingImportDocs.length === 0}
                      onClick={() => setWizardStep(2)}
                      className="px-5 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-medium rounded-lg cursor-pointer"
                    >
                      下一步：分段设置与预览 ({pendingImportDocs.length} 篇)
                    </button>
                  </div>
                </div>
              )}

              {/* Step 2: 分段规则配置 + 右侧实时切分预览 */}
              {wizardStep === 2 && (
                <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0 overflow-hidden">
                  <div className="lg:col-span-5 border-r border-slate-200 p-5 overflow-y-auto space-y-5 text-xs">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">分段与清洗规则</h3>
                      <p className="text-slate-500 mt-0.5">调整参数后，右侧将实时重算切分结果</p>
                    </div>

                    <div className="space-y-3">
                      <div>
                        <label className="block font-medium text-slate-700 mb-1">分段标识符</label>
                        <GlassSelect
                          value={chunkDelimiter}
                          onChange={(e) => setChunkDelimiter(e.target.value)}
                          className="w-full h-9 px-2.5 border border-slate-200 rounded-lg bg-white font-mono"
                        >
                          <option value="\n\n">双换行 \n\n</option>
                          <option value="\n">单换行 \n</option>
                          <option value="。">中文句号 。</option>
                          <option value="###">Markdown 标题 ###</option>
                        </GlassSelect>
                      </div>

                      <div>
                        <div className="flex justify-between mb-1">
                          <label className="font-medium text-slate-700">分段最大长度</label>
                          <span className="font-mono text-blue-600 tabular-nums">{chunkSize} 字符</span>
                        </div>
                        <input
                          type="range"
                          min={100}
                          max={1200}
                          step={20}
                          value={chunkSize}
                          onChange={(e) => setChunkSize(Number(e.target.value))}
                          className="w-full accent-blue-600"
                        />
                      </div>

                      <div>
                        <div className="flex justify-between mb-1">
                          <label className="font-medium text-slate-700">分段重叠长度</label>
                          <span className="font-mono text-slate-700 tabular-nums">{chunkOverlap} 字符</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={Math.min(200, Math.floor(chunkSize / 2))}
                          step={10}
                          value={chunkOverlap}
                          onChange={(e) => setChunkOverlap(Number(e.target.value))}
                          className="w-full accent-blue-600"
                        />
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-100 space-y-2">
                      <div className="font-medium text-slate-700">文本预处理</div>
                      <label className="flex items-center gap-2 text-slate-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={normalizeWs}
                          onChange={(e) => setNormalizeWs(e.target.checked)}
                        />
                        <span>合并连续空格、制表符与多余空行</span>
                      </label>
                      <label className="flex items-center gap-2 text-slate-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={stripUrls}
                          onChange={(e) => setStripUrls(e.target.checked)}
                        />
                        <span>自动移除正文中的 URL 链接与邮箱</span>
                      </label>
                    </div>

                    <div className="pt-4 border-t border-slate-100 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setWizardStep(1)}
                        className="px-4 py-2 border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        上一步
                      </button>
                      <button
                        type="button"
                        disabled={totalPreviewChunks === 0}
                        onClick={handleCommitImport}
                        className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white font-medium rounded-lg cursor-pointer"
                      >
                        保存并构建索引（{totalPreviewChunks} 个分段）
                      </button>
                    </div>
                  </div>

                  {/* 右侧实时切分预览 */}
                  <div className="lg:col-span-7 bg-slate-50/70 p-5 overflow-y-auto space-y-4">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800">分段切分预览</span>
                      <span className="text-slate-500 tabular-nums">
                        {previewChunkGroups.length} 篇文档 · 预计生成 {totalPreviewChunks} 个分段
                      </span>
                    </div>

                    {previewChunkGroups.map(({ doc, chunks }) => (
                      <div key={doc.id} className="space-y-2.5">
                        <div className="text-xs font-medium text-slate-700 flex items-center justify-between">
                          <span>{doc.title}</span>
                          <span className="text-slate-400 tabular-nums">{chunks.length} 分段</span>
                        </div>
                        {chunks.map((chk) => (
                          <div key={chk.id} className="bg-white border border-slate-200 rounded-lg p-3.5 text-xs space-y-2">
                            <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono tabular-nums">
                              <span># {String(chk.index).padStart(2, '0')}</span>
                              <span>{chk.charCount} 字符</span>
                            </div>
                            <p className="text-slate-700 leading-relaxed whitespace-pre-wrap">{chk.content}</p>
                            {chk.keywords.length > 0 && (
                              <div className="text-[11px] text-slate-500">
                                关键词：{chk.keywords.join(' · ')}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Step 3: 入库完成 */}
              {wizardStep === 3 && (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                  <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mb-4">
                    <CheckCircle2 size={26} />
                  </div>
                  <h3 className="text-base font-semibold text-slate-900">文档已完成分段并写入索引</h3>
                  <p className="text-xs text-slate-500 mt-1.5 tabular-nums">
                    本次共导入 {importedSummary?.docCount || 0} 篇文档，生成 {importedSummary?.chunkCount || 0} 个可用分段，已实时生效。
                  </p>
                  <div className="mt-6 flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setImportWizardOpen(false);
                        setSection('docs');
                      }}
                      className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                    >
                      前往文档列表
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setImportWizardOpen(false);
                        setSection('retrieval');
                      }}
                      className="px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                    >
                      立即进行召回测试
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ====== 子视图 1A：文档管理列表 ====== */}
          {!importWizardOpen && section === 'docs' && !inspectedDoc && (
            <div className="flex-1 flex flex-col overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-100 bg-slate-50/50 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      value={docSearch}
                      onChange={(e) => {
                        setDocSearch(e.target.value);
                        setDocPage(1);
                      }}
                      placeholder="搜索文档名或标签"
                      className="h-8 pl-8 pr-3 w-56 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <GlassSelect
                    value={docStatusFilter}
                    onChange={(e) => {
                      setDocStatusFilter(e.target.value as 'all' | 'enabled' | 'disabled');
                      setDocPage(1);
                    }}
                    className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md text-slate-700"
                  >
                    <option value="all">全部状态</option>
                    <option value="enabled">已启用</option>
                    <option value="disabled">已禁用</option>
                  </GlassSelect>
                </div>

                {selectedDocIds.length > 0 && (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-slate-500">已选 {selectedDocIds.length} 项</span>
                    <button
                      type="button"
                      onClick={() => {
                        selectedDocIds.forEach((id) => updateKnowledgeDoc(activeKb.id, id, { enabled: true }));
                        setSelectedDocIds([]);
                        toast.success('已批量启用所选文档');
                      }}
                      className="px-2.5 py-1 border border-slate-200 rounded bg-white hover:bg-slate-50 cursor-pointer"
                    >
                      批量启用
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        selectedDocIds.forEach((id) => updateKnowledgeDoc(activeKb.id, id, { enabled: false }));
                        setSelectedDocIds([]);
                        toast.success('已批量禁用所选文档');
                      }}
                      className="px-2.5 py-1 border border-slate-200 rounded bg-white hover:bg-slate-50 cursor-pointer"
                    >
                      批量禁用
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        selectedDocIds.forEach((id) => deleteKnowledgeDoc(activeKb.id, id));
                        setSelectedDocIds([]);
                        toast.success('已批量删除所选文档');
                      }}
                      className="px-2.5 py-1 border border-red-200 text-red-600 rounded bg-white hover:bg-red-50 cursor-pointer"
                    >
                      批量删除
                    </button>
                  </div>
                )}
              </div>

              <div className="flex-1 overflow-auto">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-50 sticky top-0 z-10">
                    <tr>
                      <th className="w-10 px-4 py-3 text-left">
                        <input
                          type="checkbox"
                          checked={pagedDocs.length > 0 && pagedDocs.every((d) => selectedDocIds.includes(d.id))}
                          onChange={(e) =>
                            setSelectedDocIds(e.target.checked ? pagedDocs.map((d) => d.id) : [])
                          }
                        />
                      </th>
                      <th className="px-4 py-3 text-left font-medium text-slate-500">文档名称</th>
                      <th className="px-4 py-3 text-left font-medium text-slate-500">来源</th>
                      <th className="px-4 py-3 text-left font-medium text-slate-500">分段数</th>
                      <th className="px-4 py-3 text-left font-medium text-slate-500">字符数</th>
                      <th className="px-4 py-3 text-left font-medium text-slate-500">召回命中</th>
                      <th className="px-4 py-3 text-left font-medium text-slate-500">启用状态</th>
                      <th className="px-4 py-3 text-left font-medium text-slate-500">更新时间</th>
                      <th className="px-4 py-3 text-left font-medium text-slate-500">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {pagedDocs.map((doc) => {
                      const enabled = doc.enabled !== false;
                      const chunkLen = doc.chunks?.length || doc.chunkCount;
                      const charLen = doc.charCount ?? doc.content.length;
                      return (
                        <tr key={doc.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="px-4 py-3">
                            <input
                              type="checkbox"
                              checked={selectedDocIds.includes(doc.id)}
                              onChange={(e) =>
                                setSelectedDocIds((prev) =>
                                  e.target.checked ? [...prev, doc.id] : prev.filter((id) => id !== doc.id)
                                )
                              }
                            />
                          </td>
                          <td className="px-4 py-3 max-w-xs">
                            <button
                              type="button"
                              onClick={() => {
                                setInspectDocId(doc.id);
                                setChunkSearch('');
                                setChunkFilter('all');
                              }}
                              className="text-left font-medium text-slate-900 hover:text-blue-600 truncate block w-full cursor-pointer"
                            >
                              {doc.title}
                            </button>
                            {doc.tags.length > 0 && (
                              <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                                {doc.tags.join(' · ')}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                            {SOURCE_LABEL[doc.sourceType || 'text']}
                          </td>
                          <td className="px-4 py-3 font-mono tabular-nums text-slate-800 whitespace-nowrap">
                            {chunkLen}
                          </td>
                          <td className="px-4 py-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                            {charLen.toLocaleString()}
                          </td>
                          <td className="px-4 py-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                            {doc.hitCount ?? 0}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <button
                              type="button"
                              role="switch"
                              aria-checked={enabled}
                              onClick={() => {
                                updateKnowledgeDoc(activeKb.id, doc.id, { enabled: !enabled });
                                toast.success(enabled ? '已禁用该文档参与检索' : '已启用该文档参与检索');
                              }}
                              className={`relative inline-flex h-4.5 w-8 items-center rounded-full transition-colors cursor-pointer ${
                                enabled ? 'bg-blue-600' : 'bg-slate-300'
                              }`}
                            >
                              <span
                                className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                                  enabled ? 'translate-x-4' : 'translate-x-0.5'
                                }`}
                              />
                            </button>
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                            {doc.updatedAt.slice(0, 16)}
                          </td>
                          <td className="px-4 py-3 text-left space-x-3 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setInspectDocId(doc.id);
                                setChunkSearch('');
                                setChunkFilter('all');
                              }}
                              className="text-blue-600 hover:text-blue-700 font-medium cursor-pointer"
                            >
                              分段管理
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const reChunks = splitDocumentIntoChunks(doc.content, {
                                  delimiter: activeKb.delimiter || '\\n\\n',
                                  chunkSize: activeKb.chunkSize || 400,
                                  chunkOverlap: activeKb.chunkOverlap ?? 40,
                                });
                                updateKnowledgeDoc(activeKb.id, doc.id, {
                                  chunks: reChunks,
                                  chunkCount: reChunks.length,
                                  delimiter: activeKb.delimiter,
                                  chunkSize: activeKb.chunkSize,
                                  chunkOverlap: activeKb.chunkOverlap,
                                });
                                toast.success(`已按最新分段规则重切为 ${reChunks.length} 个分段`);
                              }}
                              className="text-slate-600 hover:text-slate-900 cursor-pointer"
                            >
                              重新分段
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteDocTarget(doc)}
                              className="text-slate-500 hover:text-red-600 cursor-pointer"
                            >
                              删除
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {pagedDocs.length === 0 && (
                      <tr>
                        <td colSpan={9} className="py-16 text-center text-slate-400">
                          暂无文档，点击右上角「导入文档」上传本地文件或在线录入
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <DataTableFooter
                total={filteredDocs.length}
                page={docPage}
                pageSize={docPageSize}
                onPageChange={setDocPage}
                onPageSizeChange={(s) => {
                  setDocPageSize(s);
                  setDocPage(1);
                }}
              />
            </div>
          )}

          {/* ====== 子视图 1B：文档分段详情与编辑（Chunk Inspector） ====== */}
          {!importWizardOpen && section === 'docs' && inspectedDoc && (
            <div className="flex-1 flex flex-col overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0 bg-slate-50/40">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setInspectDocId(null)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-slate-600 bg-white border border-slate-200 rounded hover:bg-slate-50 cursor-pointer"
                  >
                    <ArrowLeft size={13} /> 返回文档列表
                  </button>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 truncate">{inspectedDoc.title}</div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      共 {(inspectedDoc.chunks || []).length} 个分段 ·{' '}
                      {(inspectedDoc.charCount ?? inspectedDoc.content.length).toLocaleString()} 字符 · 分段上限{' '}
                      {inspectedDoc.chunkSize || activeKb.chunkSize}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingChunk({ content: '', keywords: '' })}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus size={13} /> 新增分段
                </button>
              </div>

              <div className="px-5 py-2.5 border-b border-slate-100 flex items-center gap-2.5 shrink-0">
                <div className="relative">
                  <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    value={chunkSearch}
                    onChange={(e) => setChunkSearch(e.target.value)}
                    placeholder="搜索分段正文或关键词"
                    className="h-8 pl-8 pr-3 w-64 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-md text-xs">
                  {(
                    [
                      { id: 'all' as const, label: '全部' },
                      { id: 'enabled' as const, label: '已启用' },
                      { id: 'disabled' as const, label: '已禁用' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setChunkFilter(f.id)}
                      className={`px-2.5 py-1 rounded cursor-pointer ${
                        chunkFilter === f.id ? 'bg-white text-slate-900 font-medium shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-3">
                {filteredChunks.length === 0 ? (
                  <div className="py-14 text-center text-xs text-slate-400">暂无匹配的分段内容</div>
                ) : (
                  filteredChunks.map((chk: KnowledgeChunk) => (
                    <div
                      key={chk.id}
                      className={`border rounded-lg p-4 text-xs transition-colors ${
                        chk.enabled ? 'bg-white border-slate-200' : 'bg-slate-50 border-slate-200 opacity-70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-slate-100">
                        <div className="flex items-center gap-3 font-mono text-[11px] text-slate-500 tabular-nums">
                          <span className="font-semibold text-slate-800">
                            # {String(chk.index).padStart(3, '0')}
                          </span>
                          <span>{chk.charCount} 字符</span>
                          <span>命中 {chk.hitCount} 次</span>
                        </div>
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() =>
                              setEditingChunk({
                                id: chk.id,
                                content: chk.content,
                                keywords: chk.keywords.join(', '),
                              })
                            }
                            className="text-slate-600 hover:text-blue-600 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit2 size={12} /> 编辑
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              deleteKnowledgeChunk(activeKb.id, inspectedDoc.id, chk.id);
                              toast.success('分段已删除');
                            }}
                            className="text-slate-500 hover:text-red-600 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 size={12} /> 删除
                          </button>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={chk.enabled}
                            onClick={() => toggleKnowledgeChunk(activeKb.id, inspectedDoc.id, chk.id)}
                            className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors cursor-pointer ${
                              chk.enabled ? 'bg-blue-600' : 'bg-slate-300'
                            }`}
                          >
                            <span
                              className={`inline-block h-3 w-3 rounded-full bg-white transition-transform ${
                                chk.enabled ? 'translate-x-3.5' : 'translate-x-0.5'
                              }`}
                            />
                          </button>
                        </div>
                      </div>
                      <p className="text-slate-800 leading-relaxed whitespace-pre-wrap">{chk.content}</p>
                      {chk.keywords.length > 0 && (
                        <div className="mt-2.5 text-[11px] text-slate-500">
                          检索关键词：{chk.keywords.join(' · ')}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* ====== 子视图 2：召回测试沙盒（Retrieval Sandbox） ====== */}
          {!importWizardOpen && section === 'retrieval' && (
            <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0 overflow-hidden">
              {/* 左侧：查询输入 + 实时检索参数调节 + 测试历史 */}
              <div className="lg:col-span-5 border-r border-slate-200 p-5 overflow-y-auto space-y-5 text-xs">
                <div className="space-y-2.5">
                  <label className="block font-semibold text-slate-900">源文本查询</label>
                  <textarea
                    rows={4}
                    value={queryText}
                    onChange={(e) => setQueryText(e.target.value)}
                    placeholder="输入业务真实提问，测试当前知识库的分段命中效果..."
                    className="w-full p-3 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 leading-relaxed"
                  />
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-400">快捷测试：</span>
                    {activeKb.docs.slice(0, 3).map((d) => {
                      const sampleQ = d.title.replace(/\.md$|\.txt$/i, '');
                      return (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => handleRunRetrievalTest(sampleQ)}
                          className="text-[11px] text-blue-600 hover:underline cursor-pointer"
                        >
                          {sampleQ.slice(0, 14)}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRunRetrievalTest()}
                    className="w-full py-2 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Play size={13} /> 执行召回测试
                  </button>
                </div>

                {/* 检索参数调节 */}
                <div className="pt-4 border-t border-slate-100 space-y-3.5">
                  <div className="font-semibold text-slate-900">检索策略配置</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'vector' as const, label: '向量检索' },
                        { id: 'fulltext' as const, label: '全文检索' },
                        { id: 'hybrid' as const, label: '混合检索' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setTestMode(m.id)}
                        className={`py-1.5 rounded-md border text-center cursor-pointer transition-colors ${
                          testMode === m.id
                            ? 'border-blue-600 bg-blue-50 text-blue-700 font-medium'
                            : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {testMode === 'hybrid' && (
                    <div>
                      <div className="flex justify-between mb-1">
                        <span className="text-slate-600">语义 / 关键词权重</span>
                        <span className="font-mono tabular-nums text-slate-800">
                          {Math.round(testAlpha * 100)}% / {Math.round((1 - testAlpha) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.1}
                        max={0.9}
                        step={0.05}
                        value={testAlpha}
                        onChange={(e) => setTestAlpha(Number(e.target.value))}
                        className="w-full accent-blue-600"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="flex justify-between mb-1">
                        <span className="text-slate-600">Top K</span>
                        <span className="font-mono tabular-nums text-slate-800">{testTopK}</span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={10}
                        value={testTopK}
                        onChange={(e) => setTestTopK(Number(e.target.value))}
                        className="w-full accent-blue-600"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between mb-1">
                        <span className="text-slate-600">Score 阈值</span>
                        <span className="font-mono tabular-nums text-slate-800">{testThreshold.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={0.9}
                        step={0.05}
                        value={testThreshold}
                        onChange={(e) => setTestThreshold(Number(e.target.value))}
                        className="w-full accent-blue-600"
                      />
                    </div>
                  </div>

                  <label className="flex items-center justify-between pt-1 cursor-pointer">
                    <span className="text-slate-700">启用 Rerank 重排模型</span>
                    <input
                      type="checkbox"
                      checked={testRerank}
                      onChange={(e) => setTestRerank(e.target.checked)}
                    />
                  </label>
                </div>

                {/* 历史记录 */}
                {queryHistory.length > 0 && (
                  <div className="pt-4 border-t border-slate-100 space-y-2">
                    <div className="font-semibold text-slate-900">最近测试记录</div>
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                      {queryHistory.map((h, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => handleRunRetrievalTest(h.query)}
                          className="w-full px-3 py-2 bg-white hover:bg-slate-50 flex items-center justify-between gap-2 text-left cursor-pointer"
                        >
                          <span className="text-slate-700 truncate">{h.query}</span>
                          <span className="text-[11px] font-mono text-slate-400 shrink-0 tabular-nums">
                            {h.hits} 条 · {h.time}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 右侧：Chunk 级命中结果 */}
              <div className="lg:col-span-7 bg-slate-50/70 p-5 overflow-y-auto space-y-3.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-900">召回分段结果</span>
                  {testHits !== null && (
                    <span className="text-slate-500 font-mono tabular-nums">
                      命中 {testHits.length} 条 · 耗时 {testLatency} ms · {RETRIEVAL_LABEL[testMode]}
                    </span>
                  )}
                </div>

                {testHits === null ? (
                  <div className="h-64 flex flex-col items-center justify-center text-center text-xs text-slate-400">
                    <Layers className="w-8 h-8 text-slate-300 mb-2" />
                    <p>在左侧输入测试问题并点击「执行召回测试」</p>
                    <p className="mt-1">将展示精确到分段级别的相似度得分与命中关键词高亮</p>
                  </div>
                ) : testHits.length === 0 ? (
                  <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
                    未命中达到 Score 阈值 ({testThreshold.toFixed(2)}) 的分段，可尝试调低阈值或切换「混合检索」。
                  </div>
                ) : (
                  testHits.map((hit, idx) => (
                    <div key={`${hit.doc.id}_${hit.chunk.id}`} className="bg-white border border-slate-200 rounded-lg p-4 text-xs space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono font-semibold text-blue-600">#{idx + 1}</span>
                          <span className="font-medium text-slate-900 truncate">{hit.doc.title}</span>
                          <span className="text-slate-400 font-mono">
                            分段 #{String(hit.chunk.index).padStart(2, '0')}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums">
                          <span className="text-slate-400">
                            向量 {hit.vectorScore.toFixed(2)} / 词频 {hit.keywordScore.toFixed(2)}
                          </span>
                          <span className="font-semibold text-emerald-700">
                            综合得分 {hit.score.toFixed(2)}
                          </span>
                        </div>
                      </div>
                      <p className="text-slate-700 leading-relaxed whitespace-pre-wrap">
                        {highlightMatchedText(hit.chunk.content, hit.matchedTerms)}
                      </p>
                      <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                        <span>{hit.chunk.charCount} 字符</span>
                        <button
                          type="button"
                          onClick={() => {
                            setSection('docs');
                            setInspectDocId(hit.doc.id);
                          }}
                          className="text-blue-600 hover:underline cursor-pointer"
                        >
                          查看所属文档分段
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* ====== 子视图 3：关联应用管理 ====== */}
          {!importWizardOpen && section === 'apps' && (
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">关联对话应用</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  开启挂载后，对应对话应用在回复用户时会自动按当前知识库检索策略召回参考资料
                </p>
              </div>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden bg-white">
                {db.chatApps.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-400">
                    暂无对话型应用，请先在「应用管理」中创建对话型应用
                  </div>
                ) : (
                  db.chatApps.map((app) => {
                    const bound = (app.knowledgeBaseIds || []).includes(activeKb.id);
                    return (
                      <div key={app.id} className="px-4 py-3.5 flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <img
                            src={app.iconUrl || DEFAULT_ICON_BY_KEY.chat}
                            alt={app.name}
                            className="w-9 h-9 rounded-lg border border-slate-200 object-cover shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-slate-900 truncate">{app.name}</span>
                              <span className="text-[11px] text-slate-400 font-mono">{app.id}</span>
                            </div>
                            <p className="text-xs text-slate-500 truncate mt-0.5">{app.desc || '暂无应用描述'}</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            toggleChatAppKnowledgeBase(app.id, activeKb.id);
                            toast.success(bound ? `已解除「${app.name}」的知识库挂载` : `已为「${app.name}」挂载此知识库`);
                          }}
                          className={`px-3.5 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer shrink-0 ${
                            bound
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {bound ? '已挂载（点击解绑）' : '挂载此知识库'}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* ====== 子视图 4：知识库设置 ====== */}
          {!importWizardOpen && section === 'settings' && settingsForm && (
            <div className="flex-1 overflow-y-auto p-6">
              <div className="max-w-2xl space-y-5 text-xs">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">知识库默认配置</h3>
                  <p className="text-slate-500 mt-0.5">修改向量模型、默认分段与检索参数</p>
                </div>

                <div className="space-y-4">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">知识库名称</label>
                    <input
                      value={settingsForm.name}
                      onChange={(e) => setSettingsForm({ ...settingsForm, name: e.target.value })}
                      className="w-full h-9 px-3 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">知识库描述</label>
                    <textarea
                      rows={2}
                      value={settingsForm.desc}
                      onChange={(e) => setSettingsForm({ ...settingsForm, desc: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">向量模型（按模型渠道分组）</label>
                      <GroupedModelSelect
                        value={settingsForm.embeddingModel}
                        onChange={(modelId) => setSettingsForm({ ...settingsForm, embeddingModel: modelId })}
                        models={db.models}
                        channels={db.channels}
                        deployments={db.deployments || []}
                        filterFn={(m) =>
                          m.type === '向量模型' || Boolean(m.capabilities?.outputModalities.includes('embedding'))
                        }
                        placeholder="选择向量模型..."
                      />
                      {settingsForm.retrievalMode !== 'fulltext' && (() => {
                        const embModel = db.models.find((m) => m.id === settingsForm.embeddingModel);
                        if (!embModel) return null;
                        const rd = getModelReadiness(embModel, db.channels, db.deployments || []);
                        if (rd.ready) return null;
                        return (
                          <p className="mt-1.5 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1">
                            前置提醒：{rd.reason}（在线向量检索将受影响；{rd.suggestion}）
                          </p>
                        );
                      })()}
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">默认检索模式</label>
                      <GlassSelect
                        value={settingsForm.retrievalMode}
                        onChange={(e) =>
                          setSettingsForm({
                            ...settingsForm,
                            retrievalMode: e.target.value as 'vector' | 'fulltext' | 'hybrid',
                          })
                        }
                        className="w-full h-9 px-2.5 border border-slate-200 rounded-lg bg-white"
                      >
                        <option value="hybrid">混合检索</option>
                        <option value="vector">向量检索</option>
                        <option value="fulltext">全文检索</option>
                      </GlassSelect>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">默认分段长度</label>
                      <input
                        type="number"
                        min={100}
                        max={2048}
                        value={settingsForm.chunkSize}
                        onChange={(e) => setSettingsForm({ ...settingsForm, chunkSize: Number(e.target.value) })}
                        className="w-full h-9 px-3 border border-slate-200 rounded-lg tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">分段重叠</label>
                      <input
                        type="number"
                        min={0}
                        max={256}
                        value={settingsForm.chunkOverlap}
                        onChange={(e) => setSettingsForm({ ...settingsForm, chunkOverlap: Number(e.target.value) })}
                        className="w-full h-9 px-3 border border-slate-200 rounded-lg tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">默认 Top K</label>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={settingsForm.topK}
                        onChange={(e) => setSettingsForm({ ...settingsForm, topK: Number(e.target.value) })}
                        className="w-full h-9 px-3 border border-slate-200 rounded-lg tabular-nums"
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settingsForm.rerankEnabled}
                      onChange={(e) => setSettingsForm({ ...settingsForm, rerankEnabled: e.target.checked })}
                    />
                    <span>默认开启 Rerank 重排模型优化召回排序</span>
                  </label>
                </div>

                <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setDeleteKbTarget(activeKb)}
                    className="px-3.5 py-2 text-red-600 border border-red-200 hover:bg-red-50 rounded-lg cursor-pointer"
                  >
                    删除此知识库
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!settingsForm.name.trim()) {
                        toast.error('知识库名称不能为空');
                        return;
                      }
                      upsertKnowledgeBase({
                        id: activeKb.id,
                        ...settingsForm,
                        name: settingsForm.name.trim(),
                        desc: settingsForm.desc.trim(),
                      });
                      setTestMode(settingsForm.retrievalMode);
                      setTestTopK(settingsForm.topK);
                      setTestThreshold(settingsForm.scoreThreshold);
                      setTestRerank(settingsForm.rerankEnabled);
                      toast.success('知识库设置已保存');
                    }}
                    className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-lg cursor-pointer"
                  >
                    保存设置
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 弹窗：新增 / 编辑分段 */}
      {editingChunk && inspectedDoc && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                {editingChunk.id ? '编辑分段内容' : '新增分段'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingChunk(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">分段正文 *</label>
                <textarea
                  rows={6}
                  value={editingChunk.content}
                  onChange={(e) => setEditingChunk({ ...editingChunk, content: e.target.value })}
                  className="w-full p-3 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 leading-relaxed"
                />
                <div className="text-[11px] text-slate-400 mt-1 text-right tabular-nums">
                  {editingChunk.content.length} 字符
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">检索关键词（逗号分隔）</label>
                <input
                  value={editingChunk.keywords}
                  onChange={(e) => setEditingChunk({ ...editingChunk, keywords: e.target.value })}
                  placeholder="例如：额度审批, 5000积分"
                  className="w-full h-9 px-3 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </div>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingChunk(null)}
                className="px-4 py-1.5 text-xs border border-slate-200 rounded-lg bg-white cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!editingChunk.content.trim()) {
                    toast.error('分段正文不能为空');
                    return;
                  }
                  upsertKnowledgeChunk(activeKb.id, inspectedDoc.id, {
                    id: editingChunk.id,
                    content: editingChunk.content.trim(),
                    keywords: editingChunk.keywords
                      .split(/[,，\s]+/)
                      .map((s) => s.trim())
                      .filter(Boolean),
                  });
                  setEditingChunk(null);
                  toast.success(editingChunk.id ? '分段已更新' : '已新增分段');
                }}
                className="px-4 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
              >
                保存分段
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteDocTarget)}
        title="确认删除文档"
        description={`确定删除文档「${deleteDocTarget?.title || ''}」及其全部分段吗？`}
        confirmLabel="确认删除"
        danger
        onConfirm={() => {
          if (deleteDocTarget) {
            deleteKnowledgeDoc(activeKb.id, deleteDocTarget.id);
            if (inspectDocId === deleteDocTarget.id) setInspectDocId(null);
            toast.success('文档已删除');
          }
          setDeleteDocTarget(null);
        }}
        onCancel={() => setDeleteDocTarget(null)}
      />

      <ConfirmModal
        open={Boolean(deleteKbTarget)}
        title="确认删除知识库"
        description={`确定删除知识库「${deleteKbTarget?.name || ''}」吗？相关对话应用的挂载也将自动解除。`}
        confirmLabel="确认删除"
        danger
        onConfirm={() => {
          if (deleteKbTarget) {
            deleteKnowledgeBase(deleteKbTarget.id);
            setActiveKbId(null);
            toast.success('知识库已删除');
          }
          setDeleteKbTarget(null);
        }}
        onCancel={() => setDeleteKbTarget(null)}
      />
    </div>
  );
}
