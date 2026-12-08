import { getRingClasses } from '@/lib/archery';
import { cn } from '@/lib/utils';
import type { EndRecord } from '@/types';

interface ScoreCardProps {
  endsData: EndRecord[];
  totalEnds: number;
  arrowsPerEnd: number;
  activeEndNo?: number;
  activeArrowNo?: number;
  readonly?: boolean;
  onSelectCell?: (endNo: number, arrowNo: number) => void;
}

export function ScoreCard({
  endsData,
  totalEnds,
  arrowsPerEnd,
  activeEndNo = 1,
  activeArrowNo = 1,
  readonly = false,
  onSelectCell,
}: ScoreCardProps) {
  const endMap = new Map<number, EndRecord>();
  (endsData || []).forEach((e) => endMap.set(e.end_no, e));

  const arrowHeaders = Array.from({ length: arrowsPerEnd }, (_, i) => i + 1);
  let running = 0;

  const rows = Array.from({ length: totalEnds }, (_, idx) => {
    const endNo = idx + 1;
    const rec = endMap.get(endNo);
    const arrowMap = new Map<number, string>();
    rec?.arrows?.forEach((a) => {
      if (a.label) arrowMap.set(a.arrow_no, a.label);
    });
    const endTotal = rec?.end_total || 0;
    running += endTotal;
    return {
      endNo,
      endTotal,
      cumulativeTotal: running,
      arrows: arrowHeaders.map((arrowNo) => ({
        arrowNo,
        label: arrowMap.get(arrowNo) || '',
      })),
    };
  });

  return (
    <div className="w-full overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_2px_12px_rgba(15,23,42,0.04)]">
      {/* Header */}
      <div className="flex items-center border-b border-slate-100 bg-slate-50 px-2.5 py-2 text-[11px] font-semibold text-slate-500">
        <div className="w-8 shrink-0 text-center">组</div>
        <div className="flex flex-1 flex-wrap justify-center gap-1.5">
          {arrowHeaders.map((n) => (
            <div key={n} className="w-8 text-center">
              {n}
            </div>
          ))}
        </div>
        <div className="w-9 shrink-0 text-center">组计</div>
        <div className="w-10 shrink-0 text-center">累计</div>
      </div>

      {/* Rows */}
      <div className="divide-y divide-slate-100">
        {rows.map((row) => {
          const isRowActive = !readonly && row.endNo === activeEndNo;
          return (
            <div
              key={row.endNo}
              className={cn(
                'flex items-center px-2.5 py-2 transition-colors',
                isRowActive ? 'bg-sky-50/70' : 'bg-white'
              )}
            >
              <div className="w-8 shrink-0 text-center text-xs font-bold text-slate-500">
                G{row.endNo}
              </div>

              <div className="flex flex-1 flex-wrap justify-center gap-1.5">
                {row.arrows.map((arrow) => {
                  const isActive = isRowActive && arrow.arrowNo === activeArrowNo;
                  return (
                    <button
                      key={arrow.arrowNo}
                      type="button"
                      disabled={readonly}
                      onClick={() => onSelectCell?.(row.endNo, arrow.arrowNo)}
                      className={cn(
                        'flex h-8 w-8 items-center justify-center rounded-lg border text-xs font-bold tabular-nums transition-all',
                        getRingClasses(arrow.label),
                        !readonly && 'cursor-pointer active:scale-95',
                        isActive && 'scale-105 ring-2 ring-[#16324F] ring-offset-1'
                      )}
                    >
                      {arrow.label || '-'}
                    </button>
                  );
                })}
              </div>

              <div className="w-9 shrink-0 text-center text-xs font-semibold text-slate-700 tabular-nums">
                {row.endTotal}
              </div>
              <div className="w-10 shrink-0 text-center text-sm font-bold text-[#16324F] tabular-nums">
                {row.cumulativeTotal}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
