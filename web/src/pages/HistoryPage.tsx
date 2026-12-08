import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { BottomTabBar, LoadingState, MobileFrame, TopBar } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { SegmentedTabs } from '@/components/ui/switch';
import { formatDateTime } from '@/lib/archery';
import { deleteSession, getMyStats, listSessions } from '@/services/scoring';
import type { ScoringSessionBrief, UserStatsResponse } from '@/types';

export function HistoryPage() {
  const navigate = useNavigate();
  const [scope, setScope] = useState<'archer' | 'scorer'>('archer');
  const [stats, setStats] = useState<UserStatsResponse | null>(null);
  const [sessions, setSessions] = useState<ScoringSessionBrief[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(
    async (targetPage: number, append: boolean) => {
      if (!append) setLoading(true);
      try {
        const [st, res] = await Promise.all([
          append ? Promise.resolve(null) : getMyStats({ days: 60 }).catch(() => null),
          listSessions({ scope, page: targetPage, page_size: 15 }),
        ]);
        if (st) setStats(st);
        setSessions((prev) => (append ? [...prev, ...(res.results || [])] : res.results || []));
        setPage(targetPage);
        setHasMore(Boolean(res.next));
      } finally {
        setLoading(false);
      }
    },
    [scope]
  );

  useEffect(() => {
    loadData(1, false);
  }, [loadData]);

  const handleDelete = async (e: React.MouseEvent, sessionId: number) => {
    e.stopPropagation();
    if (!window.confirm('确定永久删除该条自由训练记录吗？删除后不可恢复。')) return;
    await deleteSession(sessionId);
    toast.success('已删除记录');
    loadData(1, false);
  };

  return (
    <MobileFrame className="pb-22">
      <TopBar title="射箭记录与统计" dark />

      {stats && (
        <section className="bg-gradient-to-b from-[#16324F] to-[#234B74] px-4 pt-1 pb-5 text-white">
          <div className="grid grid-cols-4 gap-2 text-center">
            <div className="rounded-xl bg-white/10 py-2.5">
              <div className="text-base font-extrabold text-amber-400 tabular-nums">
                {stats.overall_avg_score}
              </div>
              <div className="mt-0.5 text-[11px] text-white/75">生涯均环</div>
            </div>
            <div className="rounded-xl bg-white/10 py-2.5">
              <div className="text-base font-extrabold text-amber-400 tabular-nums">
                {stats.avg_variance}
              </div>
              <div className="mt-0.5 text-[11px] text-white/75">平均方差</div>
            </div>
            <div className="rounded-xl bg-white/10 py-2.5">
              <div className="text-base font-extrabold text-amber-400 tabular-nums">
                {stats.total_sessions}
              </div>
              <div className="mt-0.5 text-[11px] text-white/75">完赛场次</div>
            </div>
            <div className="rounded-xl bg-white/10 py-2.5">
              <div className="text-base font-extrabold text-amber-400 tabular-nums">
                {stats.proxy_helped_count}
              </div>
              <div className="mt-0.5 text-[11px] text-white/75">帮人代记</div>
            </div>
          </div>
        </section>
      )}

      <main className="flex-1 space-y-3.5 p-4">
        <SegmentedTabs
          value={scope}
          onChange={setScope}
          options={[
            { value: 'archer', label: '我射的记录' },
            { value: 'scorer', label: '我代记的记录' },
          ]}
        />

        {loading ? (
          <LoadingState />
        ) : sessions.length === 0 ? (
          <Card className="py-12 text-center text-xs text-slate-400">
            {scope === 'archer' ? '还没有射箭记录，去首页开射吧' : '暂无帮他人代记的场次记录'}
          </Card>
        ) : (
          <div className="space-y-3">
            {sessions.map((s) => (
              <Card
                key={s.id}
                onClick={() =>
                  navigate(
                    s.status === 'completed' || s.status === 'voided'
                      ? `/scoring/result/${s.id}`
                      : `/scoring/record/${s.id}`
                  )
                }
                className="cursor-pointer transition-all hover:border-slate-300"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <Badge variant={s.is_exam ? 'danger' : s.task_id ? 'default' : 'muted'}>
                      {s.is_exam ? '考试' : s.task_id ? '任务' : '练习'}
                    </Badge>
                    <span className="truncate text-sm font-bold text-slate-900">
                      {s.task_title || `${s.distance}米自由练习`}
                    </span>
                  </div>
                  <Badge
                    variant={
                      s.status === 'completed'
                        ? 'success'
                        : s.status === 'voided'
                          ? 'muted'
                          : 'gold'
                    }
                  >
                    {s.status_display}
                  </Badge>
                </div>

                <div className="mt-3 flex items-center gap-4 border-y border-slate-100 py-2.5">
                  <div className="min-w-16 text-center tabular-nums">
                    <span className="text-2xl font-extrabold text-[#16324F]">{s.total_score}</span>
                    <span className="ml-0.5 text-xs text-slate-400">环</span>
                  </div>
                  <div className="min-w-0 flex-1 space-y-0.5 text-xs text-slate-500">
                    <p className="tabular-nums">
                      均环 {s.avg_score} · 方差 {s.score_variance}
                    </p>
                    <p>
                      {s.distance}m · {s.total_ends}组×{s.arrows_per_end}箭 ·{' '}
                      {s.scoring_mode_display}
                    </p>
                    <p className="truncate">
                      {scope === 'scorer'
                        ? `射手：${s.archer_name}`
                        : `记分员：${s.scorer_name || '待锁定'}`}
                      {s.converted_grade && (
                        <span className="ml-1 font-semibold text-emerald-600">
                          · 折算 {s.converted_grade}分
                        </span>
                      )}
                    </p>
                  </div>
                </div>

                <div className="mt-2.5 flex items-center justify-between text-xs text-slate-400">
                  <span className="tabular-nums">
                    {formatDateTime(s.completed_at || s.created_at)}
                  </span>
                  <div className="flex items-center gap-3">
                    {scope === 'archer' && !s.task_id && s.can_delete && (
                      <button
                        type="button"
                        onClick={(e) => handleDelete(e, s.id)}
                        className="inline-flex items-center gap-0.5 font-semibold text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        删除
                      </button>
                    )}
                    {scope === 'archer' && s.task_id && (
                      <span className="text-[11px] text-slate-400">任务记录由教师管理</span>
                    )}
                    <span className="inline-flex items-center font-semibold text-[#16324F]">
                      {s.status === 'completed' || s.status === 'voided' ? '报告' : '继续'}
                      <ChevronRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </div>
              </Card>
            ))}

            {hasMore && (
              <Button
                variant="outline"
                className="w-full"
                onClick={() => loadData(page + 1, true)}
              >
                加载更多记录
              </Button>
            )}
          </div>
        )}
      </main>

      <BottomTabBar />
    </MobileFrame>
  );
}
