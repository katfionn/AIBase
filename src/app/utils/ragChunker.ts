import type { KnowledgeBase, KnowledgeChunk, KnowledgeDoc } from '../types/platform';

export interface ChunkingOptions {
  delimiter?: string; // '\\n\\n' | '\\n' | '。' | '###' | custom
  chunkSize?: number; // 128 ~ 2048
  chunkOverlap?: number; // 0 ~ 256
  normalizeWhitespace?: boolean;
  stripUrls?: boolean;
}

const STOP_WORDS = new Set([
  '的', '了', '在', '是', '和', '与', '或', '及', '对', '为', '中', '将', '可', '需', '并', '由', '于', '以', '等', '后', '前', '内',
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were', 'has', 'have', 'not', 'but', 'can', 'will',
]);

export function extractKeywords(text: string, maxCount = 4): string[] {
  const tokens = text
    .toLowerCase()
    .replace(/[^\u4e00-\u9fa5a-z0-9]+/gi, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));

  // For Chinese sentences without spaces, also extract 2-4 char meaningful segments via punctuation split
  const cnPhrases = text
    .split(/[，。！？、；：（）()【】\[\]\s\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2 && s.length <= 8);

  const freq = new Map<string, number>();
  for (const t of [...tokens, ...cnPhrases]) {
    if (STOP_WORDS.has(t.toLowerCase())) continue;
    freq.set(t, (freq.get(t) || 0) + 1);
  }

  return Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)
    .slice(0, maxCount)
    .map(([k]) => k);
}

export function preprocessText(raw: string, opts: Pick<ChunkingOptions, 'normalizeWhitespace' | 'stripUrls'>): string {
  let text = raw.replace(/\r\n/g, '\n');
  if (opts.stripUrls) {
    text = text
      .replace(/https?:\/\/[^\s]+/gi, '')
      .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '');
  }
  if (opts.normalizeWhitespace) {
    text = text
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  return text.trim();
}

export function parseDelimiterToken(delimiter?: string): string {
  if (!delimiter || delimiter === '\\n\\n') return '\n\n';
  if (delimiter === '\\n') return '\n';
  return delimiter;
}

export function splitDocumentIntoChunks(rawContent: string, options: ChunkingOptions = {}): KnowledgeChunk[] {
  const chunkSize = Math.max(80, Math.min(2048, Number(options.chunkSize) || 500));
  const chunkOverlap = Math.max(0, Math.min(Math.floor(chunkSize / 2), Number(options.chunkOverlap) || 50));
  const sep = parseDelimiterToken(options.delimiter);

  const cleaned = preprocessText(rawContent, {
    normalizeWhitespace: options.normalizeWhitespace ?? true,
    stripUrls: options.stripUrls ?? false,
  });

  if (!cleaned) return [];

  const atomicUnits = cleaned
    .split(sep)
    .map((s) => s.trim())
    .filter(Boolean);

  const rawChunks: string[] = [];
  let buffer = '';

  const flushUnit = (unit: string) => {
    // If a single unit exceeds chunkSize, slice it with overlap
    if (unit.length > chunkSize) {
      if (buffer) {
        rawChunks.push(buffer);
        buffer = '';
      }
      let start = 0;
      const step = Math.max(40, chunkSize - chunkOverlap);
      while (start < unit.length) {
        const piece = unit.slice(start, start + chunkSize).trim();
        if (piece) rawChunks.push(piece);
        if (start + chunkSize >= unit.length) break;
        start += step;
      }
      return;
    }

    if (!buffer) {
      buffer = unit;
    } else if (buffer.length + sep.length + unit.length <= chunkSize) {
      buffer = `${buffer}${sep === '\n\n' ? '\n' : sep}${unit}`;
    } else {
      rawChunks.push(buffer);
      const tail = chunkOverlap > 0 ? buffer.slice(-chunkOverlap).trim() : '';
      buffer = tail ? `${tail}\n${unit}` : unit;
    }
  };

  for (const u of atomicUnits) {
    flushUnit(u);
  }
  if (buffer.trim()) {
    rawChunks.push(buffer.trim());
  }

  return rawChunks.map((content, idx) => ({
    id: `chk_${idx + 1}_${Math.abs(hashStr(content)).toString(36).slice(0, 5)}`,
    index: idx + 1,
    content,
    charCount: content.length,
    enabled: true,
    keywords: extractKeywords(content, 4),
    hitCount: 0,
  }));
}

function hashStr(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h;
}

export interface RetrievalHit {
  doc: KnowledgeDoc;
  chunk: KnowledgeChunk;
  score: number;
  vectorScore: number;
  keywordScore: number;
  matchedTerms: string[];
}

export interface RetrievalParams {
  mode: 'vector' | 'fulltext' | 'hybrid';
  hybridAlpha: number; // 0~1 vector weight
  topK: number;
  scoreThreshold: number;
  rerankEnabled: boolean;
}

function buildBigrams(s: string): Set<string> {
  const clean = s.toLowerCase().replace(/\s+/g, '');
  const set = new Set<string>();
  for (let i = 0; i < clean.length - 1; i += 1) {
    set.add(clean.slice(i, i + 2));
  }
  return set;
}

export function retrieveChunksFromKnowledgeBase(
  kb: KnowledgeBase,
  query: string,
  params: RetrievalParams
): RetrievalHit[] {
  const q = query.trim();
  if (!q) return [];
  const qLower = q.toLowerCase();
  const terms = Array.from(
    new Set(
      qLower
        .split(/[\s,，。？！?!、；：]+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 1)
    )
  );
  const qBigrams = buildBigrams(qLower);

  const hits: RetrievalHit[] = [];

  for (const doc of kb.docs) {
    if (doc.enabled === false) continue;
    const chunks =
      doc.chunks && doc.chunks.length > 0
        ? doc.chunks
        : splitDocumentIntoChunks(doc.content, { chunkSize: kb.chunkSize, chunkOverlap: kb.chunkOverlap });

    for (const chunk of chunks) {
      if (!chunk.enabled) continue;
      const hay = `${doc.title} ${chunk.content} ${chunk.keywords.join(' ')} ${doc.tags.join(' ')}`.toLowerCase();

      // 1. Fulltext / BM25-like lexical score
      const matchedTerms: string[] = [];
      for (const t of terms) {
        if (hay.includes(t)) matchedTerms.push(t);
      }
      // Also check 2-char Chinese substrings from query
      if (matchedTerms.length === 0 && qBigrams.size > 0) {
        for (const bg of qBigrams) {
          if (hay.includes(bg)) matchedTerms.push(bg);
        }
      }
      const exactBonus = hay.includes(qLower) ? 0.25 : 0;
      const termRatio = terms.length > 0 ? matchedTerms.length / Math.max(terms.length, matchedTerms.length > 0 ? matchedTerms.length : 1) : 0;
      const keywordScore = Math.min(0.99, Number((termRatio * 0.72 + exactBonus).toFixed(3)));

      // 2. Semantic bigram Jaccard + coverage approximation for vector retrieval
      const cBigrams = buildBigrams(hay);
      let overlap = 0;
      for (const bg of qBigrams) {
        if (cBigrams.has(bg)) overlap += 1;
      }
      const coverage = qBigrams.size > 0 ? overlap / qBigrams.size : 0;
      const vectorScore = Math.min(0.99, Number((coverage * 0.82 + (matchedTerms.length > 0 ? 0.14 : 0)).toFixed(3)));

      let score = 0;
      if (params.mode === 'vector') {
        score = vectorScore;
      } else if (params.mode === 'fulltext') {
        score = keywordScore;
      } else {
        const a = Math.max(0, Math.min(1, params.hybridAlpha));
        score = Number((vectorScore * a + keywordScore * (1 - a)).toFixed(3));
      }

      if (params.rerankEnabled && score > 0.15) {
        const titleBoost = doc.title.toLowerCase().includes(qLower) || terms.some((t) => doc.title.toLowerCase().includes(t)) ? 0.08 : 0.03;
        score = Math.min(0.99, Number((score + titleBoost).toFixed(3)));
      }

      if (score >= params.scoreThreshold && (matchedTerms.length > 0 || overlap > 0)) {
        hits.push({
          doc,
          chunk,
          score,
          vectorScore,
          keywordScore,
          matchedTerms: matchedTerms.slice(0, 6),
        });
      }
    }
  }

  return hits
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(1, params.topK));
}
