import { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Edit2,
  FileSpreadsheet,
  FileUp,
  GitBranch,
  Layers,
  ListChecks,
  Plus,
  Search,
  Settings,
  Sparkles,
  Trash2,
  Upload,
  X,
  ClipboardCheck,
  Image as ImageIcon,
  Volume2,
  Video,
} from 'lucide-react';
import { toast } from 'sonner';
import { usePlatform } from '../store/platformStore';
import type { Dataset, DatasetSample, DatasetType, EvaluationModality } from '../types/platform';
import { ConfirmModal } from '../components/platform/ConfirmModal';
import { DataTableFooter } from '../components/platform/DataTableFooter';
import { DemoLocalStorageBar } from '../components/platform/DemoLocalStorageBar';
import {
  ALL_EVALUATION_MODALITIES,
  MODALITY_META,
  resolveEvalAssetUrl,
  sanitizeMediaUrl,
} from '../utils/multimodalEvaluation';
import { GlassSelect } from '../components/obsidian/GlassSelect';

type DatasetSection = 'samples' | 'export' | 'versions' | 'settings';
type ExportFormat = 'openai_jsonl' | 'alpaca' | 'sharegpt' | 'dpo_jsonl';
type QualityScope = 'gold' | 'verified_plus' | 'all';
type ImportTab = 'tasks' | 'file';

const DATASET_TYPE_LABEL: Record<DatasetType, string> = {
  sft: 'SFT 指令精调',
  dpo: 'DPO 偏好对齐',
  multimodal: '多模态评测',
};

const FORMAT_LABEL: Record<ExportFormat, string> = {
  openai_jsonl: 'OpenAI Messages (JSONL)',
  alpaca: 'Alpaca 指令格式 (JSON)',
  sharegpt: 'ShareGPT 对话格式 (JSONL)',
  dpo_jsonl: 'DPO 偏好对 (JSONL)',
};

const QUALITY_META: Record<
  DatasetSample['quality'],
  { label: string; dotClass: string; textClass: string }
> = {
  gold: { label: '精选', dotClass: 'bg-emerald-500', textClass: 'text-emerald-700' },
  verified: { label: '已审核', dotClass: 'bg-blue-500', textClass: 'text-blue-700' },
  needs_review: { label: '待复核', dotClass: 'bg-amber-500', textClass: 'text-amber-700' },
};

const SOURCE_LABEL: Record<NonNullable<DatasetSample['sourceType']>, string> = {
  task: '任务回流',
  import: '文件导入',
  manual: '手工录入',
};

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseImportedSamples(
  rawText: string,
  fileName: string,
  defaultQuality: DatasetSample['quality']
): Omit<DatasetSample, 'id' | 'createdAt'>[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];
  const lower = fileName.toLowerCase();
  const parsed: Omit<DatasetSample, 'id' | 'createdAt'>[] = [];

  const mapRecordToSample = (obj: Record<string, unknown>): Omit<DatasetSample, 'id' | 'createdAt'> | null => {
    if (!obj || typeof obj !== 'object') return null;

    // 1. OpenAI messages format
    if (Array.isArray(obj.messages)) {
      const msgs = obj.messages as Array<{ role?: string; content?: string }>;
      const sys = msgs.find((m) => m.role === 'system')?.content || '';
      const usr = msgs.find((m) => m.role === 'user')?.content || '';
      const ast = msgs.find((m) => m.role === 'assistant')?.content || '';
      if (usr || ast) {
        return {
          sourceType: 'import',
          appName: String(obj.appName || fileName.replace(/\.[^.]+$/, '')),
          businessLine: String(obj.businessLine || '文件导入'),
          systemPrompt: sys || undefined,
          input: usr,
          output: ast,
          quality: defaultQuality,
          tags: Array.isArray(obj.tags) ? obj.tags.map(String) : ['文件导入'],
        };
      }
    }

    // 2. ShareGPT conversations format
    if (Array.isArray(obj.conversations)) {
      const convs = obj.conversations as Array<{ from?: string; value?: string }>;
      const sys = convs.find((c) => c.from === 'system')?.value || '';
      const usr = convs.find((c) => c.from === 'human' || c.from === 'user')?.value || '';
      const ast = convs.find((c) => c.from === 'gpt' || c.from === 'assistant')?.value || '';
      if (usr || ast) {
        return {
          sourceType: 'import',
          appName: String(obj.appName || fileName.replace(/\.[^.]+$/, '')),
          businessLine: String(obj.businessLine || '文件导入'),
          systemPrompt: sys || undefined,
          input: usr,
          output: ast,
          quality: defaultQuality,
          tags: ['文件导入'],
        };
      }
    }

    // 3. DPO / Alpaca / Generic key-value format
    const instruction = typeof obj.instruction === 'string' ? obj.instruction : '';
    const rawInput =
      typeof obj.prompt === 'string'
        ? obj.prompt
        : typeof obj.input === 'string'
        ? obj.input
        : typeof obj.question === 'string'
        ? obj.question
        : '';
    const mergedInput = instruction && rawInput ? `${instruction}\n${rawInput}` : instruction || rawInput;
    const output =
      typeof obj.chosen === 'string'
        ? obj.chosen
        : typeof obj.output === 'string'
        ? obj.output
        : typeof obj.answer === 'string'
        ? obj.answer
        : typeof obj.response === 'string'
        ? obj.response
        : '';
    const rejected =
      typeof obj.rejected === 'string'
        ? obj.rejected
        : typeof obj.rejectedOutput === 'string'
        ? obj.rejectedOutput
        : undefined;
    const sys = typeof obj.system === 'string' ? obj.system : typeof obj.systemPrompt === 'string' ? obj.systemPrompt : undefined;

    const inputMediaUrl =
      typeof obj.inputMediaUrl === 'string'
        ? sanitizeMediaUrl(obj.inputMediaUrl)
        : typeof obj.image === 'string'
        ? sanitizeMediaUrl(obj.image)
        : typeof obj.audio === 'string'
        ? sanitizeMediaUrl(obj.audio)
        : undefined;
    const expectedMediaUrl =
      typeof obj.expectedMediaUrl === 'string'
        ? sanitizeMediaUrl(obj.expectedMediaUrl)
        : typeof obj.referenceImage === 'string'
        ? sanitizeMediaUrl(obj.referenceImage)
        : undefined;
    const inputMediaType =
      obj.inputMediaType === 'image' || obj.inputMediaType === 'audio' || obj.inputMediaType === 'video'
        ? obj.inputMediaType
        : typeof obj.audio === 'string'
        ? 'audio'
        : inputMediaUrl
        ? 'image'
        : undefined;
    const defectTags = Array.isArray(obj.defectTags) ? obj.defectTags.map(String).filter(Boolean) : undefined;

    if (!mergedInput && !output) return null;
    return {
      sourceType: 'import',
      appName: String(obj.appName || fileName.replace(/\.[^.]+$/, '')),
      businessLine: String(obj.businessLine || '文件导入'),
      systemPrompt: sys,
      input: mergedInput,
      output,
      rejectedOutput: rejected,
      inputMediaUrl,
      inputMediaType,
      expectedMediaUrl,
      defectTags,
      quality: defaultQuality,
      tags: Array.isArray(obj.tags) ? obj.tags.map(String) : ['文件导入'],
    };
  };

  if (lower.endsWith('.csv')) {
    const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) return [];
    const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
    for (let i = 1; i < lines.length; i++) {
      const cols = parseCsvLine(lines[i]);
      const row: Record<string, string> = {};
      headers.forEach((h, idx) => {
        row[h] = cols[idx] || '';
      });
      const item = mapRecordToSample(row);
      if (item) parsed.push(item);
    }
    return parsed;
  }

  // Try JSON array first
  if (trimmed.startsWith('[')) {
    try {
      const arr = JSON.parse(trimmed);
      if (Array.isArray(arr)) {
        for (const el of arr) {
          const item = mapRecordToSample(el as Record<string, unknown>);
          if (item) parsed.push(item);
        }
        return parsed;
      }
    } catch {
      // Fallback to JSONL
    }
  }

  // Parse line-by-line JSONL
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  for (const line of lines) {
    try {
      const obj = JSON.parse(line);
      const item = mapRecordToSample(obj as Record<string, unknown>);
      if (item) parsed.push(item);
    } catch {
      // Ignore malformed lines
    }
  }
  return parsed;
}

function serializeSamples(samples: DatasetSample[], format: ExportFormat): { content: string; ext: string; mime: string } {
  if (format === 'alpaca') {
    const payload = samples.map((s) => ({
      instruction: s.systemPrompt || '请根据用户输入完成高质量回复',
      input: s.input,
      output: s.output,
    }));
    return {
      content: JSON.stringify(payload, null, 2),
      ext: 'json',
      mime: 'application/json;charset=utf-8',
    };
  }

  if (format === 'sharegpt') {
    const lines = samples.map((s) => {
      const conversations: Array<{ from: string; value: string }> = [];
      if (s.systemPrompt) conversations.push({ from: 'system', value: s.systemPrompt });
      conversations.push({ from: 'human', value: s.input });
      conversations.push({ from: 'gpt', value: s.output });
      return JSON.stringify({ conversations });
    });
    return {
      content: lines.join('\n'),
      ext: 'jsonl',
      mime: 'application/x-ndjson;charset=utf-8',
    };
  }

  if (format === 'dpo_jsonl') {
    const lines = samples.map((s) =>
      JSON.stringify({
        prompt: s.systemPrompt ? `${s.systemPrompt}\n\n${s.input}` : s.input,
        chosen: s.output,
        rejected: s.rejectedOutput || '（待补充负向对照输出）',
      })
    );
    return {
      content: lines.join('\n'),
      ext: 'jsonl',
      mime: 'application/x-ndjson;charset=utf-8',
    };
  }

  // Default: openai_jsonl (preserves multimodal media & defect metadata when present)
  const lines = samples.map((s) => {
    const messages: Array<{ role: string; content: string }> = [];
    if (s.systemPrompt) messages.push({ role: 'system', content: s.systemPrompt });
    messages.push({ role: 'user', content: s.input });
    messages.push({ role: 'assistant', content: s.output });
    const record: Record<string, unknown> = { messages };
    if (s.inputMediaUrl) record.inputMediaUrl = s.inputMediaUrl;
    if (s.inputMediaType) record.inputMediaType = s.inputMediaType;
    if (s.expectedMediaUrl) record.expectedMediaUrl = s.expectedMediaUrl;
    if (s.defectTags && s.defectTags.length > 0) record.defectTags = s.defectTags;
    if (s.retrievalCandidates && s.retrievalCandidates.length > 0) record.retrievalCandidates = s.retrievalCandidates;
    return JSON.stringify(record);
  });
  return {
    content: lines.join('\n'),
    ext: 'jsonl',
    mime: 'application/x-ndjson;charset=utf-8',
  };
}

function deterministicShuffle<T>(items: T[]): T[] {
  const copy = [...items];
  let seed = 20260401;
  for (let i = copy.length - 1; i > 0; i--) {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    const j = seed % (i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export function DatasetManagementView() {
  const {
    db,
    upsertDataset,
    deleteDataset,
    addDatasetSample,
    updateDatasetSample,
    batchUpdateDatasetSamples,
    batchDeleteDatasetSamples,
    batchImportDatasetSamples,
    deleteDatasetSample,
    publishDatasetVersion,
    launchEvaluationWithIntent,
  } = usePlatform();

  // Level 1 directory state
  const [activeDatasetId, setActiveDatasetId] = useState<string | null>(null);
  const [dirSearch, setDirSearch] = useState('');
  const [dirTypeFilter, setDirTypeFilter] = useState<'all' | DatasetType>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<{
    name: string;
    type: DatasetType;
    modality: EvaluationModality;
    format: ExportFormat;
    desc: string;
  }>({
    name: '',
    type: 'sft',
    modality: 'text',
    format: 'openai_jsonl',
    desc: '',
  });
  const [deleteDatasetTarget, setDeleteDatasetTarget] = useState<Dataset | null>(null);

  // Level 2 workspace state
  const [section, setSection] = useState<DatasetSection>('samples');
  const [sampleSearch, setSampleSearch] = useState('');
  const [qualityFilter, setQualityFilter] = useState<'all' | DatasetSample['quality']>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'task' | 'import' | 'manual'>('all');
  const [selectedSampleIds, setSelectedSampleIds] = useState<string[]>([]);
  const [samplePage, setSamplePage] = useState(1);
  const [samplePageSize, setSamplePageSize] = useState(10);
  const [deleteSampleTarget, setDeleteSampleTarget] = useState<DatasetSample | null>(null);
  const [batchDeleteConfirmOpen, setBatchDeleteConfirmOpen] = useState(false);

  // Slide-over review drawer state
  const [reviewSampleId, setReviewSampleId] = useState<string | null>(null);
  const [reviewDraft, setReviewDraft] = useState<{
    systemPrompt: string;
    input: string;
    output: string;
    rejectedOutput: string;
    inputMediaUrl: string;
    expectedMediaUrl: string;
    quality: DatasetSample['quality'];
    tagsText: string;
    reviewerNote: string;
  } | null>(null);

  // Add manual sample modal
  const [addSampleOpen, setAddSampleOpen] = useState(false);
  const [newSampleForm, setNewSampleForm] = useState({
    businessLine: db.businessLines[0]?.name || '智能客服事业部',
    appName: db.simpleApps[0]?.name || '手工标注样本',
    quality: 'verified' as DatasetSample['quality'],
    systemPrompt: '',
    input: '',
    output: '',
    rejectedOutput: '',
    inputMediaUrl: '',
    expectedMediaUrl: '',
    tagsText: '',
  });

  // Multi-channel import modal (Task backfill + Local file upload)
  const [importOpen, setImportOpen] = useState(false);
  const [importTab, setImportTab] = useState<ImportTab>('tasks');
  const [taskSearch, setTaskSearch] = useState('');
  const [taskStatusFilter, setTaskStatusFilter] = useState<'all' | 'completed' | 'failed'>('completed');
  const [hideExportedTasks, setHideExportedTasks] = useState(true);
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);
  const [importQuality, setImportQuality] = useState<DatasetSample['quality']>('needs_review');

  // File import state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importFileName, setImportFileName] = useState('');
  const [importFileRaw, setImportFileRaw] = useState('');

  // Export & Split state
  const [exportScope, setExportScope] = useState<QualityScope>('verified_plus');
  const [exportFormat, setExportFormat] = useState<ExportFormat>('openai_jsonl');
  const [splitEnabled, setSplitEnabled] = useState(true);
  const [trainRatio, setTrainRatio] = useState(80);
  const [shuffleSplit, setShuffleSplit] = useState(true);

  // Version publish state
  const [versionNote, setVersionNote] = useState('');

  // Settings form state
  const [settingsForm, setSettingsForm] = useState<{
    name: string;
    type: DatasetType;
    modality: EvaluationModality;
    format: ExportFormat;
    desc: string;
  }>({
    name: '',
    type: 'sft',
    modality: 'text',
    format: 'openai_jsonl',
    desc: '',
  });

  const activeDataset = useMemo(
    () => db.datasets.find((d) => d.id === activeDatasetId) || null,
    [db.datasets, activeDatasetId]
  );

  const handleLaunchDatasetEval = (ds: Dataset) => {
    const modality: EvaluationModality = ds.modality || (ds.type === 'multimodal' ? 'image_gen' : 'text');
    launchEvaluationWithIntent({
      modality,
      datasetSource: 'custom_dataset',
      datasetId: ds.id,
      name: `${ds.name} 评测`,
      sourceModule: 'datasets',
    });
    toast.success(`已载入数据集「${ds.name}」，跳转至模型评测`);
  };

  const openDatasetWorkspace = (ds: Dataset) => {
    setActiveDatasetId(ds.id);
    setSection('samples');
    setSampleSearch('');
    setQualityFilter('all');
    setSourceFilter('all');
    setSelectedSampleIds([]);
    setSamplePage(1);
    setReviewSampleId(null);
    setReviewDraft(null);
    setExportFormat(ds.format || (ds.type === 'dpo' ? 'dpo_jsonl' : 'openai_jsonl'));
    setSettingsForm({
      name: ds.name,
      type: ds.type,
      modality: ds.modality || (ds.type === 'multimodal' ? 'image_gen' : 'text'),
      format: ds.format || (ds.type === 'dpo' ? 'dpo_jsonl' : 'openai_jsonl'),
      desc: ds.desc,
    });
  };

  // Filtered directory datasets
  const filteredDatasets = useMemo(() => {
    const q = dirSearch.trim().toLowerCase();
    return db.datasets.filter((ds) => {
      if (dirTypeFilter !== 'all' && ds.type !== dirTypeFilter) return false;
      if (!q) return true;
      return (
        ds.name.toLowerCase().includes(q) ||
        ds.desc.toLowerCase().includes(q) ||
        ds.id.toLowerCase().includes(q)
      );
    });
  }, [db.datasets, dirSearch, dirTypeFilter]);

  // Filtered samples in workspace
  const filteredSamples = useMemo(() => {
    if (!activeDataset) return [];
    const q = sampleSearch.trim().toLowerCase();
    return activeDataset.samples.filter((s) => {
      if (qualityFilter !== 'all' && s.quality !== qualityFilter) return false;
      const src = s.sourceType || (s.sourceTaskId ? 'task' : 'manual');
      if (sourceFilter !== 'all' && src !== sourceFilter) return false;
      if (!q) return true;
      return (
        s.id.toLowerCase().includes(q) ||
        s.input.toLowerCase().includes(q) ||
        s.output.toLowerCase().includes(q) ||
        s.appName.toLowerCase().includes(q) ||
        s.businessLine.toLowerCase().includes(q) ||
        (s.tags || []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [activeDataset, sampleSearch, qualityFilter, sourceFilter]);

  const pagedSamples = useMemo(() => {
    const start = (samplePage - 1) * samplePageSize;
    return filteredSamples.slice(start, start + samplePageSize);
  }, [filteredSamples, samplePage, samplePageSize]);

  // Stats for active dataset
  const dsStats = useMemo(() => {
    const samples = activeDataset?.samples || [];
    const total = samples.length;
    const gold = samples.filter((s) => s.quality === 'gold').length;
    const verified = samples.filter((s) => s.quality === 'verified').length;
    const needsReview = samples.filter((s) => s.quality === 'needs_review').length;
    const passed = gold + verified;
    const passRate = total > 0 ? Math.round((passed / total) * 100) : 0;
    const avgInputChars = total > 0 ? Math.round(samples.reduce((sum, s) => sum + s.input.length, 0) / total) : 0;
    const avgOutputChars = total > 0 ? Math.round(samples.reduce((sum, s) => sum + s.output.length, 0) / total) : 0;
    return { total, gold, verified, needsReview, passed, passRate, avgInputChars, avgOutputChars };
  }, [activeDataset]);

  // Open slide-over review drawer for a sample
  const openReviewDrawer = (sample: DatasetSample) => {
    setReviewSampleId(sample.id);
    setReviewDraft({
      systemPrompt: sample.systemPrompt || '',
      input: sample.input,
      output: sample.output,
      rejectedOutput: sample.rejectedOutput || '',
      inputMediaUrl: sample.inputMediaUrl || '',
      expectedMediaUrl: sample.expectedMediaUrl || '',
      quality: sample.quality,
      tagsText: (sample.tags || []).join(', '),
      reviewerNote: sample.reviewerNote || '',
    });
  };

  const reviewIndex = useMemo(
    () => (reviewSampleId ? filteredSamples.findIndex((s) => s.id === reviewSampleId) : -1),
    [filteredSamples, reviewSampleId]
  );

  const currentReviewSample = reviewIndex >= 0 ? filteredSamples[reviewIndex] : null;

  const saveReview = (advanceNext: boolean) => {
    if (!activeDataset || !currentReviewSample || !reviewDraft) return;
    if (!reviewDraft.input.trim() || !reviewDraft.output.trim()) {
      toast.error('输入内容和期望输出不能为空');
      return;
    }
    const tags = reviewDraft.tagsText
      .split(/[,，]/)
      .map((t) => t.trim())
      .filter(Boolean);

    updateDatasetSample(activeDataset.id, currentReviewSample.id, {
      systemPrompt: reviewDraft.systemPrompt.trim() || undefined,
      input: reviewDraft.input.trim(),
      output: reviewDraft.output.trim(),
      rejectedOutput: reviewDraft.rejectedOutput.trim() || undefined,
      inputMediaUrl: sanitizeMediaUrl(reviewDraft.inputMediaUrl.trim()) || undefined,
      expectedMediaUrl: sanitizeMediaUrl(reviewDraft.expectedMediaUrl.trim()) || undefined,
      quality: reviewDraft.quality,
      tags,
      reviewerNote: reviewDraft.reviewerNote.trim() || undefined,
    });

    if (advanceNext) {
      const nextSample = filteredSamples[reviewIndex + 1];
      if (nextSample) {
        openReviewDrawer(nextSample);
        toast.success('已保存，自动切换下一条样本');
      } else {
        setReviewSampleId(null);
        setReviewDraft(null);
        toast.success('已保存，当前筛选列表已全部审阅完毕');
      }
    } else {
      toast.success('样本标注已保存');
    }
  };

  // Tasks eligible for backfill
  const candidateTasks = useMemo(() => {
    const q = taskSearch.trim().toLowerCase();
    return db.tasks.filter((t) => {
      if (taskStatusFilter !== 'all' && t.status !== taskStatusFilter) return false;
      if (hideExportedTasks && t.exportedDatasetId) return false;
      if (!q) return true;
      return (
        t.id.toLowerCase().includes(q) ||
        t.appName.toLowerCase().includes(q) ||
        t.businessLine.toLowerCase().includes(q) ||
        (t.inputSummary || '').toLowerCase().includes(q)
      );
    });
  }, [db.tasks, taskSearch, taskStatusFilter, hideExportedTasks]);

  // Parsed file samples preview
  const parsedFileSamples = useMemo(() => {
    if (!importFileRaw.trim()) return [];
    return parseImportedSamples(importFileRaw, importFileName || 'upload.jsonl', importQuality);
  }, [importFileRaw, importFileName, importQuality]);

  // Export & Split derived data
  const exportEligibleSamples = useMemo(() => {
    if (!activeDataset) return [];
    const list = activeDataset.samples.filter((s) => {
      if (exportScope === 'gold') return s.quality === 'gold';
      if (exportScope === 'verified_plus') return s.quality === 'gold' || s.quality === 'verified';
      return true;
    });
    return shuffleSplit ? deterministicShuffle(list) : list;
  }, [activeDataset, exportScope, shuffleSplit]);

  const splitResult = useMemo(() => {
    if (!splitEnabled || exportEligibleSamples.length <= 1) {
      return { train: exportEligibleSamples, val: [] as DatasetSample[] };
    }
    const trainCount = Math.max(
      1,
      Math.min(exportEligibleSamples.length - 1, Math.round((exportEligibleSamples.length * trainRatio) / 100))
    );
    return {
      train: exportEligibleSamples.slice(0, trainCount),
      val: exportEligibleSamples.slice(trainCount),
    };
  }, [exportEligibleSamples, splitEnabled, trainRatio]);

  const exportPreviewText = useMemo(() => {
    const previewItems = exportEligibleSamples.slice(0, 2);
    if (previewItems.length === 0) return '// 当前筛选条件下暂无可导出样本';
    return serializeSamples(previewItems, exportFormat).content;
  }, [exportEligibleSamples, exportFormat]);

  const triggerFileDownload = (samples: DatasetSample[], suffix: string) => {
    if (!activeDataset || samples.length === 0) {
      toast.error('当前没有可导出的样本');
      return;
    }
    const { content, ext, mime } = serializeSamples(samples, exportFormat);
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeDataset.name}_${suffix}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success(`已导出 ${samples.length} 条样本（${FORMAT_LABEL[exportFormat]}）`);
  };

  const handleFilePicked = (file: File) => {
    setImportFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      setImportFileRaw(typeof reader.result === 'string' ? reader.result : '');
    };
    reader.readAsText(file, 'utf-8');
  };

  // =========================================================================
  // LEVEL 1: 数据集目录视图
  // =========================================================================
  if (!activeDataset) {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-base font-semibold text-gray-900">数据集</h1>
          <button
            type="button"
            onClick={() => {
              setCreateForm({ name: '', type: 'sft', modality: 'text', format: 'openai_jsonl', desc: '' });
              setCreateOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            新建数据集
          </button>
        </div>

        <DemoLocalStorageBar module="dataset" />

        {/* 搜索与类型过滤 */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-72">
            <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={dirSearch}
              onChange={(e) => setDirSearch(e.target.value)}
              placeholder="搜索数据集名称、描述或 ID..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-gray-200 rounded-lg focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="inline-flex items-center bg-gray-100 p-0.5 rounded-lg text-xs">
            {(
              [
                ['all', '全部'],
                ['sft', 'SFT 指令精调'],
                ['dpo', 'DPO 偏好对齐'],
                ['multimodal', '多模态评测'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setDirTypeFilter(key)}
                className={`px-3 py-1 rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  dirTypeFilter === key
                    ? 'bg-white text-gray-900 font-medium shadow-xs'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* 数据集网格 */}
        {filteredDatasets.length === 0 ? (
          <div className="bg-white border border-gray-200 rounded-xl p-12 text-center">
            <Layers className="w-8 h-8 text-gray-300 mx-auto mb-2" />
            <p className="text-sm font-medium text-gray-700">暂无匹配的数据集</p>
            <p className="text-xs text-gray-500 mt-1">新建数据集或切换筛选条件以管理微调与评测样本</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredDatasets.map((ds) => {
              const total = ds.samples.length;
              const gold = ds.samples.filter((s) => s.quality === 'gold').length;
              const verified = ds.samples.filter((s) => s.quality === 'verified').length;
              const needsReview = ds.samples.filter((s) => s.quality === 'needs_review').length;
              const passRate = total > 0 ? Math.round(((gold + verified) / total) * 100) : 0;
              const latestVer = ds.versions?.[0]?.version || '未发版';

              return (
                <div
                  key={ds.id}
                  onClick={() => openDatasetWorkspace(ds)}
                  className="group bg-white border border-gray-200 hover:border-blue-400 rounded-xl p-4 transition-all cursor-pointer flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                          <Layers className="w-4.5 h-4.5" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-sm font-semibold text-gray-900 truncate group-hover:text-blue-600 transition-colors">
                            {ds.name}
                          </h3>
                          <div className="text-[11px] text-gray-500 mt-0.5">
                            {DATASET_TYPE_LABEL[ds.type]} · {MODALITY_META[ds.modality || (ds.type === 'multimodal' ? 'image_gen' : 'text')].shortLabel} · {latestVer}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleLaunchDatasetEval(ds);
                          }}
                          title="使用此数据集发起评测"
                          className="p-1.5 text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-md opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                        >
                          <ClipboardCheck className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteDatasetTarget(ds);
                          }}
                          title="删除数据集"
                          className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-md opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <p className="text-xs text-gray-600 mt-3 line-clamp-2 leading-relaxed min-h-[2.25rem]">
                      {ds.desc || '暂无数据集说明'}
                    </p>
                  </div>

                  <div className="space-y-2.5 pt-3 border-t border-gray-100">
                    {/* 质检进度条 */}
                    <div>
                      <div className="flex items-center justify-between text-[11px] mb-1">
                        <span className="text-gray-500">
                          精选 <span className="text-gray-800 font-medium tabular-nums">{gold}</span> · 已审核{' '}
                          <span className="text-gray-800 font-medium tabular-nums">{verified}</span> · 待复核{' '}
                          <span className={needsReview > 0 ? 'text-amber-600 font-medium tabular-nums' : 'text-gray-800 tabular-nums'}>
                            {needsReview}
                          </span>
                        </span>
                        <span className="font-medium text-gray-700 tabular-nums">通过率 {passRate}%</span>
                      </div>
                      <div className="h-1.5 w-full bg-gray-100 rounded-full overflow-hidden flex">
                        {total > 0 && (
                          <>
                            <div
                              className="bg-emerald-500 h-full"
                              style={{ width: `${(gold / total) * 100}%` }}
                            />
                            <div
                              className="bg-blue-500 h-full"
                              style={{ width: `${(verified / total) * 100}%` }}
                            />
                            <div
                              className="bg-amber-400 h-full"
                              style={{ width: `${(needsReview / total) * 100}%` }}
                            />
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-gray-500 tabular-nums">
                      <span>共 {total} 条样本</span>
                      <span>更新于 {ds.updatedAt.slice(0, 16)}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* 新建数据集弹窗 */}
        {createOpen && (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
            <div className="bg-white rounded-xl border border-gray-200 w-full max-w-lg shadow-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-gray-900">新建数据集</h3>
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="p-1 text-gray-400 hover:text-gray-700 rounded cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    数据集名称 <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={createForm.name}
                    onChange={(e) => setCreateForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="例如：客服工单分类 SFT 语料集"
                    className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">数据集类型</label>
                    <GlassSelect
                      value={createForm.type}
                      onChange={(e) => {
                        const t = e.target.value as DatasetType;
                        setCreateForm((f) => ({
                          ...f,
                          type: t,
                          modality: t === 'multimodal' && f.modality === 'text' ? 'vision' : f.modality,
                          format: t === 'dpo' ? 'dpo_jsonl' : 'openai_jsonl',
                        }));
                      }}
                      className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg bg-white focus:outline-none focus:border-blue-500"
                    >
                      <option value="sft">SFT 指令精调</option>
                      <option value="dpo">DPO 偏好对齐</option>
                      <option value="multimodal">多模态评测</option>
                    </GlassSelect>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">适用模态</label>
                    <GlassSelect
                      value={createForm.modality}
                      onChange={(e) => setCreateForm((f) => ({ ...f, modality: e.target.value as EvaluationModality }))}
                      className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg bg-white focus:outline-none focus:border-blue-500"
                    >
                      {ALL_EVALUATION_MODALITIES.map((m) => (
                        <option key={m} value={m}>
                          {MODALITY_META[m].label}
                        </option>
                      ))}
                    </GlassSelect>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">默认导出格式</label>
                    <GlassSelect
                      value={createForm.format}
                      onChange={(e) => setCreateForm((f) => ({ ...f, format: e.target.value as ExportFormat }))}
                      className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg bg-white focus:outline-none focus:border-blue-500"
                    >
                      <option value="openai_jsonl">OpenAI Messages (JSONL)</option>
                      <option value="alpaca">Alpaca 指令格式 (JSON)</option>
                      <option value="sharegpt">ShareGPT 对话格式 (JSONL)</option>
                      <option value="dpo_jsonl">DPO 偏好对 (JSONL)</option>
                    </GlassSelect>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">用途说明</label>
                  <textarea
                    rows={3}
                    value={createForm.desc}
                    onChange={(e) => setCreateForm((f) => ({ ...f, desc: e.target.value }))}
                    placeholder="描述语料来源、标注规范及目标微调或评测模型..."
                    className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>
              <div className="px-5 py-3 bg-gray-50 border-t border-gray-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-3.5 py-1.5 text-xs text-gray-600 hover:text-gray-900 border border-gray-200 bg-white rounded-lg cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!createForm.name.trim()) {
                      toast.error('请输入数据集名称');
                      return;
                    }
                    upsertDataset({
                      name: createForm.name.trim(),
                      type: createForm.type,
                      modality: createForm.modality,
                      format: createForm.format,
                      desc: createForm.desc.trim(),
                    });
                    setCreateOpen(false);
                    toast.success('数据集已创建');
                  }}
                  className="px-4 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                >
                  创建数据集
                </button>
              </div>
            </div>
          </div>
        )}

        <ConfirmModal
          open={Boolean(deleteDatasetTarget)}
          title="确认删除数据集"
          description={`确定删除数据集「${deleteDatasetTarget?.name || ''}」及其全部 ${deleteDatasetTarget?.samples.length || 0} 条样本吗？`}
          confirmLabel="确认删除"
          danger
          onConfirm={() => {
            if (deleteDatasetTarget) {
              deleteDataset(deleteDatasetTarget.id);
              toast.success('数据集已删除');
            }
            setDeleteDatasetTarget(null);
          }}
          onCancel={() => setDeleteDatasetTarget(null)}
        />
      </div>
    );
  }

  // =========================================================================
  // LEVEL 2: 数据集工作台
  // =========================================================================
  const allCurrentPageSelected =
    pagedSamples.length > 0 && pagedSamples.every((s) => selectedSampleIds.includes(s.id));

  const toggleSelectAllPage = () => {
    if (allCurrentPageSelected) {
      const pageIds = new Set(pagedSamples.map((s) => s.id));
      setSelectedSampleIds((prev) => prev.filter((id) => !pageIds.has(id)));
    } else {
      setSelectedSampleIds((prev) => Array.from(new Set([...prev, ...pagedSamples.map((s) => s.id)])));
    }
  };

  const toggleRowSelection = (id: string) => {
    setSelectedSampleIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const latestVersionLabel = activeDataset.versions?.[0]?.version || '未发版';

  return (
    <div className="space-y-4">
      {/* 顶部工作台导航条 */}
      <div className="bg-white border border-gray-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              setActiveDatasetId(null);
              setReviewSampleId(null);
              setReviewDraft(null);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-gray-600 hover:text-gray-900 border border-gray-200 rounded-lg hover:bg-gray-50 whitespace-nowrap cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            数据集列表
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-gray-900 truncate">{activeDataset.name}</h2>
              <span className="text-xs text-gray-400">·</span>
              <span className="text-xs text-gray-600 whitespace-nowrap">{DATASET_TYPE_LABEL[activeDataset.type]}</span>
              <span className="px-1.5 py-0.5 text-[10px] font-medium rounded border border-slate-200 bg-slate-50 text-slate-600 whitespace-nowrap">
                {MODALITY_META[activeDataset.modality || (activeDataset.type === 'multimodal' ? 'image_gen' : 'text')].shortLabel}
              </span>
            </div>
            <div className="text-[11px] text-gray-500 mt-0.5 tabular-nums">
              总样本 {dsStats.total} · 已审通过 {dsStats.passed}（{dsStats.passRate}%）· 待复核 {dsStats.needsReview} · 最新版本 {latestVersionLabel}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => handleLaunchDatasetEval(activeDataset)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-indigo-700 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-lg whitespace-nowrap cursor-pointer"
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            发起评测
          </button>
          <button
            type="button"
            onClick={() => {
              setImportTab('tasks');
              setSelectedTaskIds([]);
              setImportFileName('');
              setImportFileRaw('');
              setImportOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-700 bg-white border border-gray-200 hover:bg-gray-50 rounded-lg whitespace-nowrap cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            批量导入 / 任务回流
          </button>
          <button
            type="button"
            onClick={() => {
              setNewSampleForm({
                businessLine: db.businessLines[0]?.name || '智能客服事业部',
                appName: db.simpleApps[0]?.name || '手工标注样本',
                quality: 'verified',
                systemPrompt: '',
                input: '',
                output: '',
                rejectedOutput: '',
                inputMediaUrl: '',
                expectedMediaUrl: '',
                tagsText: '',
              });
              setAddSampleOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            添加样本
          </button>
        </div>
      </div>

      {/* 左右分栏主体 */}
      <div className="flex flex-col lg:flex-row gap-4 items-start">
        {/* 左侧二级导航 */}
        <aside className="w-full lg:w-44 shrink-0 bg-white border border-gray-200 rounded-xl p-2 flex lg:flex-col gap-1 overflow-x-auto">
          {(
            [
              { id: 'samples', label: '样本标注', icon: ListChecks, count: dsStats.total },
              { id: 'export', label: '切分与导出', icon: Download },
              { id: 'versions', label: '版本快照', icon: GitBranch, count: activeDataset.versions?.length || 0 },
              { id: 'settings', label: '数据集设置', icon: Settings },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-blue-50 text-blue-600 font-medium'
                    : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {'count' in item && (
                  <span className="text-[11px] tabular-nums opacity-75">{item.count}</span>
                )}
              </button>
            );
          })}
        </aside>

        {/* 右侧内容区 */}
        <div className="flex-1 min-w-0 w-full space-y-4">
          {/* ==================== 1. 样本标注 ==================== */}
          {section === 'samples' && (
            <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
              {/* 工具栏 */}
              <div className="p-3.5 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative w-60">
                    <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={sampleSearch}
                      onChange={(e) => {
                        setSampleSearch(e.target.value);
                        setSamplePage(1);
                      }}
                      placeholder="搜索输入、输出、标签或 ID..."
                      className="w-full pl-8 pr-3 py-1.5 text-xs border border-gray-200 rounded-lg focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  <div className="inline-flex items-center bg-gray-100 p-0.5 rounded-lg text-xs">
                    {(
                      [
                        ['all', `全部 ${dsStats.total}`],
                        ['needs_review', `待复核 ${dsStats.needsReview}`],
                        ['verified', `已审核 ${dsStats.verified}`],
                        ['gold', `精选 ${dsStats.gold}`],
                      ] as const
                    ).map(([k, label]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => {
                          setQualityFilter(k);
                          setSamplePage(1);
                        }}
                        className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
                          qualityFilter === k
                            ? 'bg-white text-gray-900 font-medium shadow-xs'
                            : 'text-gray-600 hover:text-gray-900'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <GlassSelect
                    value={sourceFilter}
                    onChange={(e) => {
                      setSourceFilter(e.target.value as 'all' | 'task' | 'import' | 'manual');
                      setSamplePage(1);
                    }}
                    className="px-2.5 py-1.5 text-xs border border-gray-200 rounded-lg bg-white text-gray-700 focus:outline-none focus:border-blue-500"
                  >
                    <option value="all">全部来源</option>
                    <option value="task">任务回流</option>
                    <option value="import">文件导入</option>
                    <option value="manual">手工录入</option>
                  </GlassSelect>
                </div>

                <button
                  type="button"
                  disabled={filteredSamples.length === 0}
                  onClick={() => {
                    const firstTarget =
                      filteredSamples.find((s) => s.quality === 'needs_review') || filteredSamples[0];
                    if (firstTarget) openReviewDrawer(firstTarget);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-600 bg-blue-50 hover:bg-blue-100 disabled:opacity-40 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  连续标注审阅
                </button>
              </div>

              {/* 批量操作栏 */}
              {selectedSampleIds.length > 0 && (
                <div className="px-4 py-2.5 bg-blue-50/80 border-b border-blue-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-blue-800 font-medium tabular-nums">
                    已勾选 {selectedSampleIds.length} 条样本
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        batchUpdateDatasetSamples(activeDataset.id, selectedSampleIds, { quality: 'verified' });
                        toast.success(`已将 ${selectedSampleIds.length} 条样本标记为已审核`);
                        setSelectedSampleIds([]);
                      }}
                      className="px-2.5 py-1 bg-white border border-blue-200 text-blue-700 hover:bg-blue-50 rounded-md cursor-pointer"
                    >
                      批量设为已审核
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        batchUpdateDatasetSamples(activeDataset.id, selectedSampleIds, { quality: 'gold' });
                        toast.success(`已将 ${selectedSampleIds.length} 条样本标记为精选`);
                        setSelectedSampleIds([]);
                      }}
                      className="px-2.5 py-1 bg-white border border-emerald-200 text-emerald-700 hover:bg-emerald-50 rounded-md cursor-pointer"
                    >
                      批量设为精选
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        batchUpdateDatasetSamples(activeDataset.id, selectedSampleIds, { quality: 'needs_review' });
                        toast.success(`已将 ${selectedSampleIds.length} 条样本退回待复核`);
                        setSelectedSampleIds([]);
                      }}
                      className="px-2.5 py-1 bg-white border border-amber-200 text-amber-700 hover:bg-amber-50 rounded-md cursor-pointer"
                    >
                      退回待复核
                    </button>
                    <button
                      type="button"
                      onClick={() => setBatchDeleteConfirmOpen(true)}
                      className="px-2.5 py-1 bg-white border border-red-200 text-red-600 hover:bg-red-50 rounded-md cursor-pointer"
                    >
                      批量删除
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedSampleIds([])}
                      className="px-2 py-1 text-gray-500 hover:text-gray-800 cursor-pointer"
                    >
                      取消选择
                    </button>
                  </div>
                </div>
              )}

              {/* 样本表格 */}
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-gray-50/80 border-b border-gray-200 text-[11px] font-medium text-gray-500">
                      <th className="py-2.5 pl-4 pr-2 w-9">
                        <input
                          type="checkbox"
                          checked={allCurrentPageSelected}
                          onChange={toggleSelectAllPage}
                          className="rounded border-gray-300 cursor-pointer"
                        />
                      </th>
                      <th className="py-2.5 px-3 w-40">样本 ID / 来源</th>
                      <th className="py-2.5 px-3 w-40">业务线 / 应用</th>
                      <th className="py-2.5 px-3 min-w-[220px]">输入 (Prompt)</th>
                      <th className="py-2.5 px-3 min-w-[240px]">
                        {activeDataset.type === 'dpo' ? '期望输出 (Chosen / Rejected)' : '期望输出 (Response)'}
                      </th>
                      <th className="py-2.5 px-3 w-24">质量状态</th>
                      <th className="py-2.5 px-3 w-36">更新时间</th>
                      <th className="py-2.5 px-3 w-40 text-left">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 text-xs">
                    {pagedSamples.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-12 text-center text-gray-500">
                          暂无符合条件的样本，点击右上角「批量导入 / 任务回流」或「添加样本」开始沉淀数据
                        </td>
                      </tr>
                    ) : (
                      pagedSamples.map((s) => {
                        const qMeta = QUALITY_META[s.quality];
                        const srcType = s.sourceType || (s.sourceTaskId ? 'task' : 'manual');
                        const checked = selectedSampleIds.includes(s.id);
                        return (
                          <tr
                            key={s.id}
                            className={`hover:bg-gray-50/70 transition-colors ${checked ? 'bg-blue-50/30' : ''}`}
                          >
                            <td className="py-3 pl-4 pr-2 align-top">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleRowSelection(s.id)}
                                className="rounded border-gray-300 mt-0.5 cursor-pointer"
                              />
                            </td>
                            <td className="py-3 px-3 align-top">
                              <div className="font-mono text-[11px] text-gray-800">{s.id}</div>
                              <div className="text-[11px] text-gray-500 mt-0.5">
                                {SOURCE_LABEL[srcType]}
                                {s.sourceTaskId ? ` · ${s.sourceTaskId}` : ''}
                              </div>
                            </td>
                            <td className="py-3 px-3 align-top">
                              <div className="text-gray-900 font-medium truncate max-w-[150px]">{s.businessLine}</div>
                              <div className="text-[11px] text-gray-500 truncate max-w-[150px] mt-0.5">{s.appName}</div>
                            </td>
                            <td className="py-3 px-3 align-top">
                              <div className="flex items-start gap-2.5">
                                {s.inputMediaUrl && s.inputMediaType !== 'audio' && s.inputMediaType !== 'video' && (
                                  <img
                                    src={resolveEvalAssetUrl(s.inputMediaUrl)}
                                    alt="输入媒体"
                                    className="w-11 h-11 rounded border border-gray-200 object-cover shrink-0 bg-gray-50"
                                  />
                                )}
                                <div className="min-w-0">
                                  <div className="text-gray-800 line-clamp-2 leading-relaxed">{s.input}</div>
                                  {s.systemPrompt && (
                                    <div className="text-[11px] text-gray-400 mt-0.5 truncate max-w-[260px]">
                                      System: {s.systemPrompt}
                                    </div>
                                  )}
                                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                    {s.inputMediaUrl && (
                                      <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-blue-50 text-blue-700">
                                        {s.inputMediaType === 'audio' ? (
                                          <Volume2 className="w-2.5 h-2.5" />
                                        ) : s.inputMediaType === 'video' ? (
                                          <Video className="w-2.5 h-2.5" />
                                        ) : (
                                          <ImageIcon className="w-2.5 h-2.5" />
                                        )}
                                        媒体输入
                                      </span>
                                    )}
                                    {s.retrievalCandidates && s.retrievalCandidates.length > 0 && (
                                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 tabular-nums">
                                        候选文档 {s.retrievalCandidates.length} 条
                                      </span>
                                    )}
                                    {s.defectTags && s.defectTags.length > 0 && (
                                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-50 text-rose-700">
                                        缺陷: {s.defectTags.slice(0, 2).join(' / ')}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-3 align-top">
                              <div className="flex items-start gap-2.5">
                                {s.expectedMediaUrl && (
                                  <img
                                    src={resolveEvalAssetUrl(s.expectedMediaUrl)}
                                    alt="期望参考图"
                                    className="w-11 h-11 rounded border border-gray-200 object-cover shrink-0 bg-gray-50"
                                  />
                                )}
                                <div className="min-w-0">
                                  <div className="text-gray-800 line-clamp-2 leading-relaxed">{s.output}</div>
                                  {s.rejectedOutput && (
                                    <div className="text-[11px] text-rose-600/80 mt-0.5 line-clamp-1">
                                      负向对照: {s.rejectedOutput}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-3 align-top whitespace-nowrap">
                              <span className={`inline-flex items-center gap-1.5 font-medium ${qMeta.textClass}`}>
                                <span className={`w-1.5 h-1.5 rounded-full ${qMeta.dotClass}`} />
                                {qMeta.label}
                              </span>
                            </td>
                            <td className="py-3 px-3 align-top text-[11px] text-gray-500 tabular-nums whitespace-nowrap">
                              {(s.reviewedAt || s.createdAt).slice(0, 16)}
                            </td>
                            <td className="py-3 px-3 align-top text-left whitespace-nowrap">
                              <div className="flex items-center gap-2.5">
                                <button
                                  type="button"
                                  onClick={() => openReviewDrawer(s)}
                                  className="text-blue-600 hover:text-blue-800 font-medium cursor-pointer"
                                >
                                  标注审阅
                                </button>
                                {s.quality === 'needs_review' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      updateDatasetSample(activeDataset.id, s.id, { quality: 'verified' });
                                      toast.success('已审核通过');
                                    }}
                                    className="text-emerald-600 hover:text-emerald-800 cursor-pointer"
                                  >
                                    快速通过
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setDeleteSampleTarget(s)}
                                  className="text-gray-400 hover:text-red-600 cursor-pointer"
                                >
                                  删除
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              <DataTableFooter
                total={filteredSamples.length}
                page={samplePage}
                pageSize={samplePageSize}
                onPageChange={setSamplePage}
                onPageSizeChange={(size) => {
                  setSamplePageSize(size);
                  setSamplePage(1);
                }}
              />
            </div>
          )}

          {/* ==================== 2. 切分与导出 ==================== */}
          {section === 'export' && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
              {/* 左侧配置区 */}
              <div className="xl:col-span-5 bg-white border border-gray-200 rounded-xl p-5 space-y-5">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900">数据质量分布</h3>
                  <div className="grid grid-cols-3 gap-3 mt-3 pt-3 border-t border-gray-100">
                    <div>
                      <div className="text-[11px] text-gray-500">精选 (Gold)</div>
                      <div className="text-lg font-semibold text-emerald-600 tabular-nums mt-0.5">{dsStats.gold}</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-gray-500">已审核</div>
                      <div className="text-lg font-semibold text-blue-600 tabular-nums mt-0.5">{dsStats.verified}</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-gray-500">待复核</div>
                      <div className="text-lg font-semibold text-amber-600 tabular-nums mt-0.5">{dsStats.needsReview}</div>
                    </div>
                  </div>
                  <div className="text-[11px] text-gray-500 mt-3 tabular-nums">
                    平均输入长度 {dsStats.avgInputChars} 字符 · 平均输出长度 {dsStats.avgOutputChars} 字符
                  </div>
                </div>

                <div className="space-y-4 pt-4 border-t border-gray-100">
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1.5">导出样本范围</label>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      {(
                        [
                          ['gold', `仅精选 (${dsStats.gold})`],
                          ['verified_plus', `已通过 (${dsStats.passed})`],
                          ['all', `全部 (${dsStats.total})`],
                        ] as const
                      ).map(([scope, label]) => (
                        <button
                          key={scope}
                          type="button"
                          onClick={() => setExportScope(scope)}
                          className={`py-2 px-2 rounded-lg border text-center transition-colors tabular-nums cursor-pointer ${
                            exportScope === scope
                              ? 'border-blue-500 bg-blue-50 text-blue-700 font-medium'
                              : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1.5">目标训练格式</label>
                    <GlassSelect
                      value={exportFormat}
                      onChange={(e) => setExportFormat(e.target.value as ExportFormat)}
                      className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg bg-white focus:outline-none focus:border-blue-500"
                    >
                      <option value="openai_jsonl">OpenAI Messages (JSONL)</option>
                      <option value="alpaca">Alpaca 指令格式 (JSON)</option>
                      <option value="sharegpt">ShareGPT 对话格式 (JSONL)</option>
                      <option value="dpo_jsonl">DPO 偏好对 (JSONL)</option>
                    </GlassSelect>
                  </div>

                  <div className="space-y-3 pt-2 border-t border-gray-100">
                    <label className="flex items-center justify-between text-xs cursor-pointer">
                      <span className="font-medium text-gray-700">启用训练集 / 验证集自动切分</span>
                      <input
                        type="checkbox"
                        checked={splitEnabled}
                        onChange={(e) => setSplitEnabled(e.target.checked)}
                        className="rounded border-gray-300 cursor-pointer"
                      />
                    </label>

                    {splitEnabled && (
                      <div className="space-y-2.5 bg-gray-50 rounded-lg p-3">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-gray-600">训练集比例</span>
                          <span className="font-semibold text-gray-900 tabular-nums">
                            {trainRatio}% / 验证集 {100 - trainRatio}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={50}
                          max={95}
                          step={5}
                          value={trainRatio}
                          onChange={(e) => setTrainRatio(Number(e.target.value))}
                          className="w-full accent-blue-600 cursor-pointer"
                        />
                        <div className="flex items-center justify-between text-[11px] text-gray-500 tabular-nums">
                          <span>训练集 {splitResult.train.length} 条</span>
                          <span>验证集 {splitResult.val.length} 条</span>
                        </div>
                        <label className="flex items-center gap-2 text-xs text-gray-600 pt-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={shuffleSplit}
                            onChange={(e) => setShuffleSplit(e.target.checked)}
                            className="rounded border-gray-300 cursor-pointer"
                          />
                          切分前按确定性种子打乱样本顺序
                        </label>
                      </div>
                    )}
                  </div>

                  <div className="pt-2 flex flex-wrap gap-2">
                    {splitEnabled ? (
                      <>
                        <button
                          type="button"
                          disabled={splitResult.train.length === 0}
                          onClick={() => triggerFileDownload(splitResult.train, `train_${exportFormat}`)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-40 rounded-lg whitespace-nowrap cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          导出训练集（{splitResult.train.length}）
                        </button>
                        <button
                          type="button"
                          disabled={splitResult.val.length === 0}
                          onClick={() => triggerFileDownload(splitResult.val, `val_${exportFormat}`)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-gray-700 bg-white border border-gray-200 hover:bg-gray-50 disabled:opacity-40 rounded-lg whitespace-nowrap cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          导出验证集（{splitResult.val.length}）
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={exportEligibleSamples.length === 0}
                        onClick={() => triggerFileDownload(exportEligibleSamples, `full_${exportFormat}`)}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-40 rounded-lg whitespace-nowrap cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        导出完整数据集（{exportEligibleSamples.length} 条）
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* 右侧实时预览区 */}
              <div className="xl:col-span-7 bg-white border border-gray-200 rounded-xl flex flex-col overflow-hidden">
                <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-gray-900">实时格式预览</h3>
                    <p className="text-[11px] text-gray-500">
                      展示前 2 条符合筛选范围的样本，格式：{FORMAT_LABEL[exportFormat]}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(exportPreviewText);
                      toast.success('已复制预览内容');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-gray-600 hover:text-gray-900 border border-gray-200 rounded-lg hover:bg-gray-50 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    复制预览
                  </button>
                </div>
                <pre className="flex-1 p-4 text-xs font-mono text-gray-800 bg-gray-50/70 overflow-auto leading-relaxed whitespace-pre-wrap break-all max-h-[520px]">
                  {exportPreviewText}
                </pre>
              </div>
            </div>
          )}

          {/* ==================== 3. 版本快照 ==================== */}
          {section === 'versions' && (
            <div className="space-y-4">
              <div className="bg-white border border-gray-200 rounded-xl p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <h3 className="text-sm font-semibold text-gray-900">发布新版本快照</h3>
                    <p className="text-xs text-gray-500 mt-0.5 tabular-nums">
                      将冻结当前共 {dsStats.total} 条样本（其中已审通过 {dsStats.passed} 条）的统计基线，生成版本号 v1.
                      {activeDataset.versions?.length || 0}
                    </p>
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    value={versionNote}
                    onChange={(e) => setVersionNote(e.target.value)}
                    placeholder="填写本次版本变更说明，例如：新增 120 条售后退款回流样本并完成人工复核"
                    className="flex-1 px-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      publishDatasetVersion(activeDataset.id, versionNote);
                      setVersionNote('');
                      toast.success('已发布新的数据集版本快照');
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    <GitBranch className="w-3.5 h-3.5" />
                    发布版本快照
                  </button>
                </div>
              </div>

              <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-gray-100">
                  <h3 className="text-sm font-semibold text-gray-900">历史版本记录</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-gray-50/80 border-b border-gray-200 text-[11px] font-medium text-gray-500">
                        <th className="py-2.5 px-4 w-28">版本号</th>
                        <th className="py-2.5 px-4 w-28">总样本数</th>
                        <th className="py-2.5 px-4 w-28">已审通过</th>
                        <th className="py-2.5 px-4 w-28">通过率</th>
                        <th className="py-2.5 px-4">版本说明</th>
                        <th className="py-2.5 px-4 w-44">发布时间</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 text-xs">
                      {!activeDataset.versions || activeDataset.versions.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-10 text-center text-gray-500">
                            尚未发布版本快照，请在上方填写说明并发布首个版本
                          </td>
                        </tr>
                      ) : (
                        activeDataset.versions.map((ver, idx) => {
                          const rate = ver.sampleCount > 0 ? Math.round((ver.verifiedCount / ver.sampleCount) * 100) : 0;
                          return (
                            <tr key={ver.id} className="hover:bg-gray-50/70">
                              <td className="py-3 px-4 font-mono font-semibold text-gray-900 tabular-nums">
                                {ver.version}
                                {idx === 0 && (
                                  <span className="ml-2 text-[11px] font-sans font-normal text-blue-600">最新</span>
                                )}
                              </td>
                              <td className="py-3 px-4 tabular-nums text-gray-800">{ver.sampleCount}</td>
                              <td className="py-3 px-4 tabular-nums text-emerald-700 font-medium">{ver.verifiedCount}</td>
                              <td className="py-3 px-4 tabular-nums text-gray-700">{rate}%</td>
                              <td className="py-3 px-4 text-gray-700">{ver.note}</td>
                              <td className="py-3 px-4 text-gray-500 tabular-nums">{ver.createdAt}</td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ==================== 4. 数据集设置 ==================== */}
          {section === 'settings' && (
            <div className="space-y-4 max-w-2xl">
              <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
                <h3 className="text-sm font-semibold text-gray-900">基础信息配置</h3>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">数据集名称</label>
                  <input
                    type="text"
                    value={settingsForm.name}
                    onChange={(e) => setSettingsForm((f) => ({ ...f, name: e.target.value }))}
                    className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">数据集类型</label>
                    <GlassSelect
                      value={settingsForm.type}
                      onChange={(e) => setSettingsForm((f) => ({ ...f, type: e.target.value as DatasetType }))}
                      className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg bg-white focus:outline-none focus:border-blue-500"
                    >
                      <option value="sft">SFT 指令精调</option>
                      <option value="dpo">DPO 偏好对齐</option>
                      <option value="multimodal">多模态评测</option>
                    </GlassSelect>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">适用模态</label>
                    <GlassSelect
                      value={settingsForm.modality}
                      onChange={(e) => setSettingsForm((f) => ({ ...f, modality: e.target.value as EvaluationModality }))}
                      className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg bg-white focus:outline-none focus:border-blue-500"
                    >
                      {ALL_EVALUATION_MODALITIES.map((m) => (
                        <option key={m} value={m}>
                          {MODALITY_META[m].label}
                        </option>
                      ))}
                    </GlassSelect>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">默认导出格式</label>
                    <GlassSelect
                      value={settingsForm.format}
                      onChange={(e) => setSettingsForm((f) => ({ ...f, format: e.target.value as ExportFormat }))}
                      className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg bg-white focus:outline-none focus:border-blue-500"
                    >
                      <option value="openai_jsonl">OpenAI Messages (JSONL)</option>
                      <option value="alpaca">Alpaca 指令格式 (JSON)</option>
                      <option value="sharegpt">ShareGPT 对话格式 (JSONL)</option>
                      <option value="dpo_jsonl">DPO 偏好对 (JSONL)</option>
                    </GlassSelect>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">描述说明</label>
                  <textarea
                    rows={3}
                    value={settingsForm.desc}
                    onChange={(e) => setSettingsForm((f) => ({ ...f, desc: e.target.value }))}
                    className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (!settingsForm.name.trim()) {
                        toast.error('数据集名称不能为空');
                        return;
                      }
                      upsertDataset({
                        id: activeDataset.id,
                        name: settingsForm.name.trim(),
                        type: settingsForm.type,
                        modality: settingsForm.modality,
                        format: settingsForm.format,
                        desc: settingsForm.desc.trim(),
                        samples: activeDataset.samples,
                        versions: activeDataset.versions,
                      });
                      setExportFormat(settingsForm.format);
                      toast.success('数据集设置已保存');
                    }}
                    className="px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                  >
                    保存更改
                  </button>
                </div>
              </div>

              <div className="bg-white border border-red-200 rounded-xl p-5 flex items-center justify-between gap-4">
                <div>
                  <h4 className="text-sm font-semibold text-red-700">删除此数据集</h4>
                  <p className="text-xs text-gray-500 mt-0.5">
                    删除后将永久移除该数据集内的全部样本与历史版本记录，操作不可恢复
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDeleteDatasetTarget(activeDataset)}
                  className="px-3.5 py-2 text-xs font-medium text-red-600 border border-red-200 hover:bg-red-50 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  删除数据集
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 标注审阅侧滑抽屉 (Slide-over Review Drawer)                                 */}
      {/* ========================================================================= */}
      {currentReviewSample && reviewDraft && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/35">
          <div className="bg-white w-full max-w-2xl h-full shadow-2xl border-l border-gray-200 flex flex-col">
            {/* Drawer Header */}
            <div className="px-5 py-3.5 border-b border-gray-200 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <Edit2 className="w-4 h-4 text-blue-600 shrink-0" />
                <h3 className="text-sm font-semibold text-gray-900 truncate">样本标注审阅</h3>
                <span className="text-xs text-gray-400">·</span>
                <span className="text-xs text-gray-500 tabular-nums whitespace-nowrap">
                  第 {reviewIndex + 1} / {filteredSamples.length} 条
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={reviewIndex <= 0}
                  onClick={() => {
                    const prev = filteredSamples[reviewIndex - 1];
                    if (prev) openReviewDrawer(prev);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-gray-600 border border-gray-200 rounded-md hover:bg-gray-50 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  上一条
                </button>
                <button
                  type="button"
                  disabled={reviewIndex >= filteredSamples.length - 1}
                  onClick={() => {
                    const next = filteredSamples[reviewIndex + 1];
                    if (next) openReviewDrawer(next);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-gray-600 border border-gray-200 rounded-md hover:bg-gray-50 disabled:opacity-40 cursor-pointer"
                >
                  下一条
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReviewSampleId(null);
                    setReviewDraft(null);
                  }}
                  className="p-1.5 text-gray-400 hover:text-gray-700 rounded cursor-pointer ml-1"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Metadata strip */}
            <div className="px-5 py-2.5 bg-gray-50 border-b border-gray-100 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-gray-500 tabular-nums shrink-0">
              <span>ID: {currentReviewSample.id}</span>
              <span>
                来源:{' '}
                {SOURCE_LABEL[currentReviewSample.sourceType || (currentReviewSample.sourceTaskId ? 'task' : 'manual')]}
                {currentReviewSample.sourceTaskId ? ` (${currentReviewSample.sourceTaskId})` : ''}
              </span>
              <span>业务线: {currentReviewSample.businessLine}</span>
              <span>应用: {currentReviewSample.appName}</span>
            </div>

            {/* Editable body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* 质量等级 */}
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1.5">质量评定</label>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  {(
                    [
                      ['gold', '精选 (Gold)', 'border-emerald-500 bg-emerald-50 text-emerald-700'],
                      ['verified', '已审核 (Verified)', 'border-blue-500 bg-blue-50 text-blue-700'],
                      ['needs_review', '待复核', 'border-amber-500 bg-amber-50 text-amber-700'],
                    ] as const
                  ).map(([q, label, activeCls]) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => setReviewDraft((d) => (d ? { ...d, quality: q } : d))}
                      className={`py-2 px-3 rounded-lg border font-medium transition-colors cursor-pointer ${
                        reviewDraft.quality === q
                          ? activeCls
                          : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">System Prompt（可选）</label>
                <textarea
                  rows={2}
                  value={reviewDraft.systemPrompt}
                  onChange={(e) => setReviewDraft((d) => (d ? { ...d, systemPrompt: e.target.value } : d))}
                  placeholder="可选，指定系统角色或回答准则..."
                  className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-gray-700">输入 (Prompt / User)</label>
                  <span className="text-[11px] text-gray-400 tabular-nums">{reviewDraft.input.length} 字符</span>
                </div>
                <textarea
                  rows={4}
                  value={reviewDraft.input}
                  onChange={(e) => setReviewDraft((d) => (d ? { ...d, input: e.target.value } : d))}
                  className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:border-blue-500 leading-relaxed"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-gray-700">
                    {activeDataset.type === 'dpo' ? '正向期望输出 (Chosen)' : '期望输出 (Assistant)'}
                  </label>
                  <span className="text-[11px] text-gray-400 tabular-nums">{reviewDraft.output.length} 字符</span>
                </div>
                <textarea
                  rows={5}
                  value={reviewDraft.output}
                  onChange={(e) => setReviewDraft((d) => (d ? { ...d, output: e.target.value } : d))}
                  className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:border-blue-500 leading-relaxed"
                />
              </div>

              {(activeDataset.type === 'multimodal' ||
                (activeDataset.modality && activeDataset.modality !== 'text') ||
                reviewDraft.inputMediaUrl ||
                reviewDraft.expectedMediaUrl) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-gray-50 border border-gray-200 rounded-lg">
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">输入媒体 URL（图片/音频/视频）</label>
                    <input
                      type="text"
                      value={reviewDraft.inputMediaUrl}
                      onChange={(e) => setReviewDraft((d) => (d ? { ...d, inputMediaUrl: e.target.value } : d))}
                      placeholder="/assets/eval/... 或 https://..."
                      className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-gray-200 rounded-lg"
                    />
                    {reviewDraft.inputMediaUrl && !reviewDraft.inputMediaUrl.startsWith('data:audio') && (
                      <img
                        src={resolveEvalAssetUrl(reviewDraft.inputMediaUrl)}
                        alt="输入媒体预览"
                        className="mt-2 h-24 w-full object-cover rounded border border-gray-200 bg-white"
                      />
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">期望参考媒体 URL（可选）</label>
                    <input
                      type="text"
                      value={reviewDraft.expectedMediaUrl}
                      onChange={(e) => setReviewDraft((d) => (d ? { ...d, expectedMediaUrl: e.target.value } : d))}
                      placeholder="/assets/eval/... 或 https://..."
                      className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-gray-200 rounded-lg"
                    />
                    {reviewDraft.expectedMediaUrl && (
                      <img
                        src={resolveEvalAssetUrl(reviewDraft.expectedMediaUrl)}
                        alt="参考媒体预览"
                        className="mt-2 h-24 w-full object-cover rounded border border-gray-200 bg-white"
                      />
                    )}
                  </div>
                </div>
              )}

              {(activeDataset.type === 'dpo' || reviewDraft.rejectedOutput) && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-rose-700">负向对照输出 (Rejected)</label>
                    <span className="text-[11px] text-gray-400 tabular-nums">
                      {reviewDraft.rejectedOutput.length} 字符
                    </span>
                  </div>
                  <textarea
                    rows={3}
                    value={reviewDraft.rejectedOutput}
                    onChange={(e) => setReviewDraft((d) => (d ? { ...d, rejectedOutput: e.target.value } : d))}
                    placeholder="DPO 训练中不期望模型生成的劣质或越界回复..."
                    className="w-full px-3 py-2 text-xs border border-rose-200 rounded-lg focus:outline-none focus:border-rose-400 leading-relaxed"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">分类标签（逗号分隔）</label>
                  <input
                    type="text"
                    value={reviewDraft.tagsText}
                    onChange={(e) => setReviewDraft((d) => (d ? { ...d, tagsText: e.target.value } : d))}
                    placeholder="例如：售后退款, 合规拒答"
                    className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">审阅备注</label>
                  <input
                    type="text"
                    value={reviewDraft.reviewerNote}
                    onChange={(e) => setReviewDraft((d) => (d ? { ...d, reviewerNote: e.target.value } : d))}
                    placeholder="记录修订要点或复核意见..."
                    className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>
            </div>

            {/* Drawer Footer */}
            <div className="px-5 py-3.5 bg-gray-50 border-t border-gray-200 flex items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setDeleteSampleTarget(currentReviewSample)}
                className="text-xs text-red-600 hover:text-red-700 cursor-pointer"
              >
                删除此样本
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => saveReview(false)}
                  className="px-3.5 py-1.5 text-xs font-medium text-gray-700 bg-white border border-gray-200 hover:bg-gray-50 rounded-lg cursor-pointer"
                >
                  保存修改
                </button>
                <button
                  type="button"
                  onClick={() => saveReview(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  保存并审阅下一条
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 多渠道批量导入 / 任务回流 Modal                                              */}
      {/* ========================================================================= */}
      {importOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-gray-200 w-full max-w-4xl max-h-[88vh] shadow-2xl flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-gray-200 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-4">
                <h3 className="text-sm font-semibold text-gray-900">导入样本到「{activeDataset.name}」</h3>
                <div className="inline-flex items-center bg-gray-100 p-0.5 rounded-lg text-xs">
                  <button
                    type="button"
                    onClick={() => setImportTab('tasks')}
                    className={`px-3 py-1 rounded-md transition-colors cursor-pointer ${
                      importTab === 'tasks' ? 'bg-white text-gray-900 font-medium shadow-xs' : 'text-gray-600'
                    }`}
                  >
                    从任务中心批量回流
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportTab('file')}
                    className={`px-3 py-1 rounded-md transition-colors cursor-pointer ${
                      importTab === 'file' ? 'bg-white text-gray-900 font-medium shadow-xs' : 'text-gray-600'
                    }`}
                  >
                    上传本地 JSONL / CSV
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="p-1 text-gray-400 hover:text-gray-700 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Tab 1: 任务回流 */}
            {importTab === 'tasks' && (
              <>
                <div className="px-5 py-3 bg-gray-50/70 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-56">
                      <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={taskSearch}
                        onChange={(e) => setTaskSearch(e.target.value)}
                        placeholder="搜索任务 ID、应用或输入..."
                        className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-gray-200 rounded-lg focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <GlassSelect
                      value={taskStatusFilter}
                      onChange={(e) => setTaskStatusFilter(e.target.value as 'all' | 'completed' | 'failed')}
                      className="px-2.5 py-1.5 text-xs border border-gray-200 rounded-lg bg-white"
                    >
                      <option value="completed">已完成任务</option>
                      <option value="failed">失败任务</option>
                      <option value="all">全部状态</option>
                    </GlassSelect>
                    <label className="inline-flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hideExportedTasks}
                        onChange={(e) => setHideExportedTasks(e.target.checked)}
                        className="rounded border-gray-300"
                      />
                      隐藏已回流任务
                    </label>
                  </div>

                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-gray-500">入库初始状态：</span>
                    <GlassSelect
                      value={importQuality}
                      onChange={(e) => setImportQuality(e.target.value as DatasetSample['quality'])}
                      className="px-2.5 py-1 text-xs border border-gray-200 rounded-lg bg-white"
                    >
                      <option value="needs_review">待复核</option>
                      <option value="verified">已审核</option>
                      <option value="gold">精选</option>
                    </GlassSelect>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="sticky top-0 bg-gray-50 border-b border-gray-200 text-[11px] font-medium text-gray-500">
                      <tr>
                        <th className="py-2.5 pl-5 pr-2 w-10">
                          <input
                            type="checkbox"
                            checked={
                              candidateTasks.length > 0 &&
                              candidateTasks.every((t) => selectedTaskIds.includes(t.id))
                            }
                            onChange={() => {
                              if (
                                candidateTasks.length > 0 &&
                                candidateTasks.every((t) => selectedTaskIds.includes(t.id))
                              ) {
                                setSelectedTaskIds([]);
                              } else {
                                setSelectedTaskIds(candidateTasks.map((t) => t.id));
                              }
                            }}
                            className="rounded border-gray-300 cursor-pointer"
                          />
                        </th>
                        <th className="py-2.5 px-3 w-36">任务 ID</th>
                        <th className="py-2.5 px-3 w-40">业务线 / 应用</th>
                        <th className="py-2.5 px-3">输入摘要</th>
                        <th className="py-2.5 px-3">输出 / 报错摘要</th>
                        <th className="py-2.5 px-3 w-20">状态</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 text-xs">
                      {candidateTasks.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-12 text-center text-gray-500">
                            当前条件下没有可回流的调用任务（可尝试取消勾选「隐藏已回流任务」）
                          </td>
                        </tr>
                      ) : (
                        candidateTasks.map((t) => {
                          const checked = selectedTaskIds.includes(t.id);
                          return (
                            <tr
                              key={t.id}
                              onClick={() =>
                                setSelectedTaskIds((prev) =>
                                  prev.includes(t.id) ? prev.filter((x) => x !== t.id) : [...prev, t.id]
                                )
                              }
                              className={`hover:bg-gray-50 cursor-pointer ${checked ? 'bg-blue-50/40' : ''}`}
                            >
                              <td className="py-2.5 pl-5 pr-2 align-top">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => {}}
                                  className="rounded border-gray-300 mt-0.5"
                                />
                              </td>
                              <td className="py-2.5 px-3 align-top font-mono text-[11px] text-gray-800">
                                {t.id}
                                {t.exportedDatasetId && (
                                  <div className="text-[10px] text-emerald-600 font-sans mt-0.5">已回流</div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 align-top">
                                <div className="text-gray-900 font-medium">{t.businessLine}</div>
                                <div className="text-[11px] text-gray-500">{t.appName}</div>
                              </td>
                              <td className="py-2.5 px-3 align-top text-gray-700 max-w-[220px]">
                                <div className="line-clamp-2">{t.inputSummary || '—'}</div>
                              </td>
                              <td className="py-2.5 px-3 align-top text-gray-700 max-w-[240px]">
                                <div className="line-clamp-2">{t.outputSummary || t.errorMessage || '—'}</div>
                              </td>
                              <td className="py-2.5 px-3 align-top whitespace-nowrap">
                                <span
                                  className={
                                    t.status === 'completed'
                                      ? 'text-emerald-600 font-medium'
                                      : t.status === 'failed'
                                      ? 'text-red-600 font-medium'
                                      : 'text-blue-600'
                                  }
                                >
                                  {t.status === 'completed' ? '已完成' : t.status === 'failed' ? '已失败' : '进行中'}
                                </span>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="px-5 py-3 bg-gray-50 border-t border-gray-200 flex items-center justify-between shrink-0">
                  <span className="text-xs text-gray-500 tabular-nums">已选择 {selectedTaskIds.length} 条任务</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setImportOpen(false)}
                      className="px-3.5 py-1.5 text-xs text-gray-600 bg-white border border-gray-200 rounded-lg cursor-pointer"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      disabled={selectedTaskIds.length === 0}
                      onClick={() => {
                        const picked = db.tasks.filter((t) => selectedTaskIds.includes(t.id));
                        const toImport: Omit<DatasetSample, 'id' | 'createdAt'>[] = picked.map((t) => ({
                          sourceTaskId: t.id,
                          sourceType: 'task',
                          appName: t.appName,
                          businessLine: t.businessLine,
                          input: t.inputSummary || `任务 ${t.id} 输入`,
                          output:
                            t.status === 'failed'
                              ? '（待标注人员补充标准回复）'
                              : t.outputSummary || '（已完成任务产物）',
                          rejectedOutput:
                            t.status === 'failed' ? t.errorMessage || t.errorCode || '模型调用失败' : undefined,
                          quality: importQuality,
                          tags: ['任务回流', t.appType],
                        }));
                        batchImportDatasetSamples(activeDataset.id, toImport, selectedTaskIds);
                        setImportOpen(false);
                        toast.success(`已成功回流 ${toImport.length} 条任务样本`);
                      }}
                      className="px-4 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-40 rounded-lg cursor-pointer"
                    >
                      确认回流（{selectedTaskIds.length} 条）
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* Tab 2: 本地文件导入 */}
            {importTab === 'file' && (
              <>
                <div className="flex-1 overflow-y-auto p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-gray-600">入库初始状态：</span>
                      <GlassSelect
                        value={importQuality}
                        onChange={(e) => setImportQuality(e.target.value as DatasetSample['quality'])}
                        className="px-2.5 py-1 text-xs border border-gray-200 rounded-lg bg-white"
                      >
                        <option value="needs_review">待复核</option>
                        <option value="verified">已审核</option>
                        <option value="gold">精选</option>
                      </GlassSelect>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setImportFileName('sample_sft_batch.jsonl');
                        setImportFileRaw(
                          [
                            JSON.stringify({
                              messages: [
                                { role: 'system', content: '你是企业合规客服助手，回复简洁准确。' },
                                { role: 'user', content: '企业版年度订阅支持开发票吗？' },
                                { role: 'assistant', content: '支持。付款完成后可在「账单中心」申请增值税专用发票或普通电子发票，通常 1-3 个工作日内开具。' },
                              ],
                            }),
                            JSON.stringify({
                              instruction: '提取工单核心诉求并分类',
                              input: '调用生图接口频繁返回 ERR_RATE_LIMIT，希望能临时提高并发配额到 100 QPS',
                              output: '【分类】配额扩容申请\n【诉求】将生图能力并发限流阈值临时提升至 100 QPS',
                            }),
                            JSON.stringify({
                              prompt: '帮我把这段用户评论改写得更客观：这产品慢得像蜗牛！',
                              chosen: '用户反馈系统响应速度较慢，建议排查当前链路耗时并优化性能体验。',
                              rejected: '用户说产品像蜗牛一样垃圾。',
                            }),
                          ].join('\n')
                        );
                      }}
                      className="text-xs text-blue-600 hover:text-blue-800 cursor-pointer"
                    >
                      填入示例 JSONL 数据
                    </button>
                  </div>

                  {/* 上传区域 */}
                  <div
                    onClick={() => fileInputRef.current?.click()}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const file = e.dataTransfer.files?.[0];
                      if (file) handleFilePicked(file);
                    }}
                    className="border-2 border-dashed border-gray-200 hover:border-blue-400 rounded-xl p-6 text-center cursor-pointer transition-colors bg-gray-50/50"
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".jsonl,.json,.csv,.txt"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleFilePicked(f);
                      }}
                    />
                    <FileUp className="w-6 h-6 text-blue-500 mx-auto mb-2" />
                    <div className="text-xs font-medium text-gray-800">
                      {importFileName ? `已载入文件：${importFileName}` : '点击选择或拖拽本地 JSONL / JSON / CSV 文件'}
                    </div>
                    <p className="text-[11px] text-gray-500 mt-1">
                      自动兼容 OpenAI Messages、Alpaca、ShareGPT、DPO（prompt/chosen/rejected）及标准 CSV 列头
                    </p>
                  </div>

                  {/* 解析预览 */}
                  {parsedFileSamples.length > 0 && (
                    <div className="border border-gray-200 rounded-lg overflow-hidden">
                      <div className="px-3.5 py-2 bg-gray-50 border-b border-gray-200 flex items-center justify-between text-xs">
                        <span className="font-medium text-gray-800 flex items-center gap-1.5">
                          <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                          解析成功，共识别 {parsedFileSamples.length} 条有效样本（预览前 5 条）
                        </span>
                      </div>
                      <div className="divide-y divide-gray-100">
                        {parsedFileSamples.slice(0, 5).map((item, idx) => (
                          <div key={idx} className="p-3 text-xs space-y-1">
                            <div className="text-gray-900">
                              <span className="text-gray-400 mr-1.5">#{idx + 1} 输入:</span>
                              {item.input}
                            </div>
                            <div className="text-gray-700">
                              <span className="text-emerald-600 mr-1.5">输出:</span>
                              {item.output}
                            </div>
                            {item.rejectedOutput && (
                              <div className="text-rose-600/80">
                                <span className="mr-1.5">负向:</span>
                                {item.rejectedOutput}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="px-5 py-3 bg-gray-50 border-t border-gray-200 flex items-center justify-between shrink-0">
                  <span className="text-xs text-gray-500 tabular-nums">
                    待导入 {parsedFileSamples.length} 条样本
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setImportOpen(false)}
                      className="px-3.5 py-1.5 text-xs text-gray-600 bg-white border border-gray-200 rounded-lg cursor-pointer"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      disabled={parsedFileSamples.length === 0}
                      onClick={() => {
                        batchImportDatasetSamples(activeDataset.id, parsedFileSamples);
                        setImportOpen(false);
                        toast.success(`已批量导入 ${parsedFileSamples.length} 条样本`);
                      }}
                      className="px-4 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-40 rounded-lg cursor-pointer"
                    >
                      确认导入（{parsedFileSamples.length} 条）
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 手动添加单条样本 Modal                                                       */}
      {/* ========================================================================= */}
      {addSampleOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-gray-200 w-full max-w-xl shadow-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-gray-900">添加单条样本</h3>
              <button
                type="button"
                onClick={() => setAddSampleOpen(false)}
                className="p-1 text-gray-400 hover:text-gray-700 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5 max-h-[75vh] overflow-y-auto">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">归属业务线</label>
                  <GlassSelect
                    value={newSampleForm.businessLine}
                    onChange={(e) => setNewSampleForm((f) => ({ ...f, businessLine: e.target.value }))}
                    className="w-full px-2.5 py-1.5 text-xs border border-gray-200 rounded-lg bg-white"
                  >
                    {db.businessLines.map((b) => (
                      <option key={b.id} value={b.name}>
                        {b.name}
                      </option>
                    ))}
                    <option value="平台标注">平台标注</option>
                  </GlassSelect>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">关联应用</label>
                  <input
                    type="text"
                    value={newSampleForm.appName}
                    onChange={(e) => setNewSampleForm((f) => ({ ...f, appName: e.target.value }))}
                    className="w-full px-2.5 py-1.5 text-xs border border-gray-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">质量等级</label>
                  <GlassSelect
                    value={newSampleForm.quality}
                    onChange={(e) =>
                      setNewSampleForm((f) => ({ ...f, quality: e.target.value as DatasetSample['quality'] }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs border border-gray-200 rounded-lg bg-white"
                  >
                    <option value="gold">精选</option>
                    <option value="verified">已审核</option>
                    <option value="needs_review">待复核</option>
                  </GlassSelect>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">System Prompt（可选）</label>
                <input
                  type="text"
                  value={newSampleForm.systemPrompt}
                  onChange={(e) => setNewSampleForm((f) => ({ ...f, systemPrompt: e.target.value }))}
                  placeholder="系统角色设定..."
                  className="w-full px-3 py-1.5 text-xs border border-gray-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  输入内容 (Prompt) <span className="text-red-500">*</span>
                </label>
                <textarea
                  rows={3}
                  value={newSampleForm.input}
                  onChange={(e) => setNewSampleForm((f) => ({ ...f, input: e.target.value }))}
                  placeholder="用户输入或待处理指令..."
                  className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  {activeDataset.type === 'dpo' ? '正向输出 (Chosen)' : '期望输出 (Response)'}{' '}
                  <span className="text-red-500">*</span>
                </label>
                <textarea
                  rows={4}
                  value={newSampleForm.output}
                  onChange={(e) => setNewSampleForm((f) => ({ ...f, output: e.target.value }))}
                  placeholder="理想的标准回答或期望结构化产物..."
                  className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:border-blue-500"
                />
              </div>

              {activeDataset.type === 'dpo' && (
                <div>
                  <label className="block text-xs font-medium text-rose-700 mb-1">负向对照输出 (Rejected)</label>
                  <textarea
                    rows={3}
                    value={newSampleForm.rejectedOutput}
                    onChange={(e) => setNewSampleForm((f) => ({ ...f, rejectedOutput: e.target.value }))}
                    placeholder="需要对齐规避的劣质输出..."
                    className="w-full px-3 py-2 text-xs border border-rose-200 rounded-lg focus:outline-none focus:border-rose-400"
                  />
                </div>
              )}

              {(activeDataset.type === 'multimodal' ||
                (activeDataset.modality && activeDataset.modality !== 'text')) && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">输入媒体 URL（可选）</label>
                    <input
                      type="text"
                      value={newSampleForm.inputMediaUrl}
                      onChange={(e) => setNewSampleForm((f) => ({ ...f, inputMediaUrl: e.target.value }))}
                      placeholder="/assets/eval/... 或 https://..."
                      className="w-full px-2.5 py-1.5 text-xs font-mono border border-gray-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">参考媒体 URL（可选）</label>
                    <input
                      type="text"
                      value={newSampleForm.expectedMediaUrl}
                      onChange={(e) => setNewSampleForm((f) => ({ ...f, expectedMediaUrl: e.target.value }))}
                      placeholder="/assets/eval/... 或 https://..."
                      className="w-full px-2.5 py-1.5 text-xs font-mono border border-gray-200 rounded-lg"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">标签（逗号分隔）</label>
                <input
                  type="text"
                  value={newSampleForm.tagsText}
                  onChange={(e) => setNewSampleForm((f) => ({ ...f, tagsText: e.target.value }))}
                  placeholder="例如：售后场景, 高频问答"
                  className="w-full px-3 py-1.5 text-xs border border-gray-200 rounded-lg"
                />
              </div>
            </div>
            <div className="px-5 py-3 bg-gray-50 border-t border-gray-100 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAddSampleOpen(false)}
                className="px-3.5 py-1.5 text-xs text-gray-600 bg-white border border-gray-200 rounded-lg cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!newSampleForm.input.trim() || !newSampleForm.output.trim()) {
                    toast.error('请填写输入内容和期望输出');
                    return;
                  }
                  const cleanInputMedia = sanitizeMediaUrl(newSampleForm.inputMediaUrl.trim());
                  const cleanExpectedMedia = sanitizeMediaUrl(newSampleForm.expectedMediaUrl.trim());
                  addDatasetSample(activeDataset.id, {
                    sourceType: 'manual',
                    businessLine: newSampleForm.businessLine,
                    appName: newSampleForm.appName.trim() || '手工录入',
                    systemPrompt: newSampleForm.systemPrompt.trim() || undefined,
                    input: newSampleForm.input.trim(),
                    output: newSampleForm.output.trim(),
                    rejectedOutput: newSampleForm.rejectedOutput.trim() || undefined,
                    inputMediaUrl: cleanInputMedia,
                    inputMediaType: cleanInputMedia
                      ? activeDataset.modality === 'audio'
                        ? 'audio'
                        : activeDataset.modality === 'video_gen'
                        ? 'video'
                        : 'image'
                      : undefined,
                    expectedMediaUrl: cleanExpectedMedia,
                    quality: newSampleForm.quality,
                    tags: newSampleForm.tagsText
                      .split(/[,，]/)
                      .map((t) => t.trim())
                      .filter(Boolean),
                  });
                  setAddSampleOpen(false);
                  toast.success('样本已添加');
                }}
                className="px-4 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
              >
                保存样本
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Modals */}
      <ConfirmModal
        open={Boolean(deleteSampleTarget)}
        title="确认删除样本"
        description={`确定删除样本 ${deleteSampleTarget?.id || ''} 吗？`}
        confirmLabel="确认删除"
        danger
        onConfirm={() => {
          if (deleteSampleTarget) {
            deleteDatasetSample(activeDataset.id, deleteSampleTarget.id);
            if (reviewSampleId === deleteSampleTarget.id) {
              setReviewSampleId(null);
              setReviewDraft(null);
            }
            setSelectedSampleIds((prev) => prev.filter((x) => x !== deleteSampleTarget.id));
            toast.success('样本已删除');
          }
          setDeleteSampleTarget(null);
        }}
        onCancel={() => setDeleteSampleTarget(null)}
      />

      <ConfirmModal
        open={batchDeleteConfirmOpen}
        title="确认批量删除样本"
        description={`确定从「${activeDataset.name}」中删除已勾选的 ${selectedSampleIds.length} 条样本吗？`}
        confirmLabel="确认删除"
        danger
        onConfirm={() => {
          batchDeleteDatasetSamples(activeDataset.id, selectedSampleIds);
          setSelectedSampleIds([]);
          setBatchDeleteConfirmOpen(false);
          toast.success('已批量删除所选样本');
        }}
        onCancel={() => setBatchDeleteConfirmOpen(false)}
      />

      <ConfirmModal
        open={Boolean(deleteDatasetTarget)}
        title="确认删除数据集"
        description={`确定删除数据集「${deleteDatasetTarget?.name || ''}」及其全部样本吗？`}
        confirmLabel="确认删除"
        danger
        onConfirm={() => {
          if (deleteDatasetTarget) {
            deleteDataset(deleteDatasetTarget.id);
            setActiveDatasetId(null);
            toast.success('数据集已删除');
          }
          setDeleteDatasetTarget(null);
        }}
        onCancel={() => setDeleteDatasetTarget(null)}
      />
    </div>
  );
}
