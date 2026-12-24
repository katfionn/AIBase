import { ChevronLeft, ChevronRight } from 'lucide-react';

export const PAGE_SIZE_OPTIONS = [10, 20, 30, 50, 100] as const;

interface DataTableFooterProps {
  total: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}

export function DataTableFooter({
  total,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
}: DataTableFooterProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const end = Math.min(total, safePage * pageSize);

  const visiblePages: number[] = [];
  const startP = Math.max(1, safePage - 2);
  const endP = Math.min(totalPages, startP + 4);
  for (let p = startP; p <= endP; p += 1) {
    visiblePages.push(p);
  }

  return (
    <div className="og-pagination px-5 py-3 border-t border-white/[0.08] bg-white/[0.02] text-xs text-[#a6abba] shrink-0">
      <div className="tabular-nums">
        共 <span className="font-semibold text-[#e6e9f2]">{total}</span> 条记录
        {total > 0 && (
          <span className="ml-2 text-[#767d8e]">
            · 显示第 {start}–{end} 条
          </span>
        )}
      </div>

      <div className="flex items-center gap-3">
        <div className="flex items-center gap-1.5">
          <span className="text-[#767d8e]">每页</span>
          <select
            aria-label="每页条数"
            value={pageSize}
            onChange={(e) => {
              onPageSizeChange(Number(e.target.value));
              onPageChange(1);
            }}
            className="h-7 px-2 border border-white/15 rounded-md text-xs tabular-nums focus:outline-none"
          >
            {PAGE_SIZE_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt} 条/页
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => onPageChange(safePage - 1)}
            className="og-pagination-btn"
            aria-label="上一页"
          >
            <ChevronLeft size={14} />
          </button>
          {visiblePages.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => onPageChange(p)}
              className={`og-pagination-btn tabular-nums ${p === safePage ? 'is-active' : ''}`}
            >
              {p}
            </button>
          ))}
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => onPageChange(safePage + 1)}
            className="og-pagination-btn"
            aria-label="下一页"
          >
            <ChevronRight size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
