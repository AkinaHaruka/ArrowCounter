import { Badge } from '@/components/ui/badge';

interface StatSummaryProps {
  totalScore: number;
  expectedMaxScore: number;
  avgScore: string;
  scoreVariance: string;
  scoreStdDev: string;
  tenPlusXCount: number;
  xCount: number;
  missCount: number;
  convertedGrade?: string | null;
  gradeLabel?: string;
}

export function StatSummary({
  totalScore,
  expectedMaxScore,
  avgScore,
  scoreVariance,
  scoreStdDev,
  tenPlusXCount,
  xCount,
  missCount,
  convertedGrade,
  gradeLabel,
}: StatSummaryProps) {
  const metrics = [
    { label: '箭均环数', value: avgScore },
    { label: '方差 σ²', value: scoreVariance },
    { label: '标准差 σ', value: scoreStdDev },
    { label: '10+X 环', value: String(tenPlusXCount) },
    { label: 'X 环数', value: String(xCount) },
    { label: '脱靶 (M)', value: String(missCount) },
  ];

  return (
    <div className="w-full rounded-2xl bg-gradient-to-br from-[#16324F] via-[#1C3F64] to-[#26527E] p-5 text-white shadow-md">
      <div className="flex items-end justify-between border-b border-white/15 pb-4">
        <div>
          <p className="text-xs font-medium text-white/75">总环数</p>
          <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
            <span className="text-5xl font-extrabold leading-none text-amber-400">
              {totalScore}
            </span>
            {expectedMaxScore > 0 && (
              <span className="text-sm text-white/60">/ {expectedMaxScore}</span>
            )}
          </div>
        </div>

        {convertedGrade && (
          <div className="text-right">
            <p className="text-xs font-medium text-white/75">换算成绩</p>
            <div className="mt-1 flex items-center justify-end gap-1.5">
              <span className="text-3xl font-extrabold tabular-nums">{convertedGrade}</span>
              {gradeLabel && <Badge variant="goldSolid">{gradeLabel}</Badge>}
            </div>
          </div>
        )}
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2.5">
        {metrics.map((m) => (
          <div
            key={m.label}
            className="flex flex-col items-center rounded-xl bg-white/10 px-2 py-2.5 backdrop-blur-xs"
          >
            <span className="text-sm font-bold tabular-nums">{m.value}</span>
            <span className="mt-0.5 text-[11px] text-white/70">{m.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
