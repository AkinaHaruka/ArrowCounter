import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Minus, Plus, QrCode, UserCheck } from 'lucide-react';
import { ARCHERY_PRESETS } from '@/config';
import { MobileFrame, TopBar } from '@/components/layout/AppShell';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { createSession } from '@/services/scoring';
import type { ScoringMode } from '@/types';

function NumberStepper({
  value,
  min,
  max,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1">
      <button
        type="button"
        onClick={() => onChange(Math.max(min, value - 1))}
        className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-slate-700 shadow-2xs active:scale-95 cursor-pointer"
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <span className="min-w-9 text-center text-sm font-bold text-slate-900 tabular-nums">
        {value}
      </span>
      <button
        type="button"
        onClick={() => onChange(Math.min(max, value + 1))}
        className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-slate-700 shadow-2xs active:scale-95 cursor-pointer"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export function ScoringSetupPage() {
  const navigate = useNavigate();
  const [distance, setDistance] = useState(18);
  const [totalEnds, setTotalEnds] = useState(6);
  const [arrowsPerEnd, setArrowsPerEnd] = useState(6);
  const [allowXRing, setAllowXRing] = useState(true);
  const [scoringMode, setScoringMode] = useState<ScoringMode>('self');
  const [submitting, setSubmitting] = useState(false);

  const handleStart = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const session = await createSession({
        scoring_mode: scoringMode,
        distance,
        total_ends: totalEnds,
        arrows_per_end: arrowsPerEnd,
        allow_x_ring: allowXRing,
      });
      navigate(`/scoring/record/${session.id}`, { replace: true });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <MobileFrame>
      <TopBar title="自由练习设置" backTo="/" />

      <main className="flex-1 space-y-4 p-4 pb-8">
        {/* 射距 */}
        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-slate-900">射距（米）</span>
            <NumberStepper value={distance} min={1} max={200} onChange={setDistance} />
          </div>
          <div className="flex flex-wrap gap-2">
            {ARCHERY_PRESETS.distances.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDistance(d)}
                className={cn(
                  'rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer tabular-nums',
                  distance === d
                    ? 'bg-[#16324F] text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                )}
              >
                {d}m
              </button>
            ))}
          </div>
        </Card>

        {/* 组数与箭数 */}
        <Card className="space-y-4">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-slate-900">总组数</span>
              <NumberStepper value={totalEnds} min={1} max={36} onChange={setTotalEnds} />
            </div>
            <div className="flex flex-wrap gap-2">
              {ARCHERY_PRESETS.ends.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setTotalEnds(n)}
                  className={cn(
                    'rounded-full px-3 py-1 text-xs font-semibold transition-all cursor-pointer tabular-nums',
                    totalEnds === n
                      ? 'bg-[#16324F] text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  )}
                >
                  {n}组
                </button>
              ))}
            </div>
          </div>

          <div className="h-px bg-slate-100" />

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-slate-900">每组箭数</span>
              <NumberStepper value={arrowsPerEnd} min={1} max={12} onChange={setArrowsPerEnd} />
            </div>
            <div className="flex flex-wrap gap-2">
              {ARCHERY_PRESETS.arrowsPerEnd.map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => setArrowsPerEnd(a)}
                  className={cn(
                    'rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer tabular-nums',
                    arrowsPerEnd === a
                      ? 'bg-[#16324F] text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  )}
                >
                  {a}箭/组
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 px-3 py-2 text-center text-xs font-semibold text-[#16324F] tabular-nums">
            共 {totalEnds * arrowsPerEnd} 箭 · 理论满分 {totalEnds * arrowsPerEnd * 10} 环
          </div>
        </Card>

        {/* 记分方式与 X 环 */}
        <Card className="space-y-4">
          <span className="block text-sm font-bold text-slate-900">记分方式</span>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setScoringMode('self')}
              className={cn(
                'flex flex-col items-start rounded-xl border-2 p-3 text-left transition-all cursor-pointer',
                scoringMode === 'self'
                  ? 'border-[#16324F] bg-[#16324F]/5'
                  : 'border-slate-200 bg-white'
              )}
            >
              <UserCheck className="h-5 w-5 text-[#16324F]" />
              <span className="mt-2 text-sm font-bold text-slate-900">自己记录</span>
              <span className="mt-0.5 text-[11px] text-slate-500">直接进入环数录入</span>
            </button>

            <button
              type="button"
              onClick={() => setScoringMode('proxy')}
              className={cn(
                'flex flex-col items-start rounded-xl border-2 p-3 text-left transition-all cursor-pointer',
                scoringMode === 'proxy'
                  ? 'border-[#16324F] bg-[#16324F]/5'
                  : 'border-slate-200 bg-white'
              )}
            >
              <QrCode className="h-5 w-5 text-amber-500" />
              <span className="mt-2 text-sm font-bold text-slate-900">扫码代记</span>
              <span className="mt-0.5 text-[11px] text-slate-500">生成 5 分钟二维码</span>
            </button>
          </div>

          <div className="h-px bg-slate-100" />

          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-slate-900">启用 X 环录入</p>
              <p className="text-xs text-slate-500">X 环按 10 环计分，额外计入同分决胜</p>
            </div>
            <Switch checked={allowXRing} onCheckedChange={setAllowXRing} />
          </div>
        </Card>

        <Button size="lg" className="w-full" disabled={submitting} onClick={handleStart}>
          {submitting
            ? '正在创建场次...'
            : scoringMode === 'proxy'
              ? '创建场次并出示代记二维码'
              : '开始记分'}
        </Button>
      </main>
    </MobileFrame>
  );
}
