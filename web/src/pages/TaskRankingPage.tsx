import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { LoadingState, MobileFrame, TopBar, WeChatDownloadHint } from '@/components/layout/AppShell';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { SegmentedTabs } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { exportTaskGradebook, getTaskDetail, getTaskRankings } from '@/services/tasks';
import type { TaskRankingsResponse } from '@/types';

export function TaskRankingPage() {
  const { taskId: rawId } = useParams();
  const taskId = Number(rawId || 0);
  const navigate = useNavigate();

  const [isOwner, setIsOwner] = useState(false);
  const [data, setData] = useState<TaskRankingsResponse | null>(null);
  const [tab, setTab] = useState<'completed' | 'uncompleted'>('completed');
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (!taskId) return;
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const [detail, res] = await Promise.all([
          getTaskDetail(taskId),
          getTaskRankings(taskId),
        ]);
        if (!active) return;
        setIsOwner(detail.is_owner);
        setData(res);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [taskId]);

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      await exportTaskGradebook(taskId);
      toast.success('成绩单 Excel 已开始下载');
    } finally {
      setExporting(false);
    }
  };

  if (loading || !data) {
    return (
      <MobileFrame>
        <TopBar title="班级成绩排名" backTo={-1} />
        <LoadingState />
      </MobileFrame>
    );
  }

  return (
    <MobileFrame>
      <TopBar
        title="班级成绩排名"
        backTo={-1}
        dark
        right={
          isOwner ? (
            <Button variant="gold" size="sm" disabled={exporting} onClick={handleExport}>
              <Download className="h-3.5 w-3.5" />
              导出 Excel
            </Button>
          ) : undefined
        }
      />

      <section className="bg-gradient-to-b from-[#16324F] to-[#234B74] px-4 pt-1 pb-5 text-white">
        <p className="truncate text-sm font-bold">{data.task_title}</p>
        <div className="mt-3 grid grid-cols-4 gap-2 border-t border-white/15 pt-3 text-center">
          <div>
            <div className="text-base font-extrabold text-amber-400 tabular-nums">
              {data.summary.completed_count}/{data.summary.total_students}
            </div>
            <div className="text-[11px] text-white/70">完成人数</div>
          </div>
          <div>
            <div className="text-base font-extrabold text-amber-400 tabular-nums">
              {data.summary.avg_total_score}
            </div>
            <div className="text-[11px] text-white/70">班级均环</div>
          </div>
          <div>
            <div className="text-base font-extrabold text-amber-400 tabular-nums">
              {data.summary.highest_total_score}
            </div>
            <div className="text-[11px] text-white/70">最高总环</div>
          </div>
          <div>
            <div className="text-base font-extrabold text-amber-400 tabular-nums">
              {data.summary.pass_rate !== null ? `${data.summary.pass_rate}%` : '-'}
            </div>
            <div className="text-[11px] text-white/70">及格率</div>
          </div>
        </div>
      </section>

      <main className="flex-1 space-y-3.5 p-4 pb-10">
        {isOwner && <WeChatDownloadHint />}

        {data.my_rank && (
          <div className="flex items-center justify-between rounded-2xl bg-[#16324F]/10 px-4 py-3 text-xs font-bold text-[#16324F]">
            <span>
              我的排名：第 {data.my_rank.rank} 名 · 总分 {data.my_rank.total_score} 环
            </span>
            {data.my_rank.converted_grade && (
              <span className="text-emerald-700">
                {data.my_rank.converted_grade} 分 ({data.my_rank.grade_label})
              </span>
            )}
          </div>
        )}

        {isOwner && (
          <SegmentedTabs
            value={tab}
            onChange={setTab}
            options={[
              { value: 'completed', label: `成绩排名 (${data.rankings.length})` },
              { value: 'uncompleted', label: `未完成 (${data.uncompleted_students.length})` },
            ]}
          />
        )}

        {tab === 'completed' ? (
          data.rankings.length === 0 ? (
            <Card className="py-10 text-center text-xs text-slate-400">暂无人完成该任务</Card>
          ) : (
            <Card className="p-0">
              <div className="border-b border-slate-100 px-4 py-2 text-[11px] text-slate-400">
                同分决胜规则：总环数 → 10+X数 → X环数 → 方差（越小越稳）
              </div>
              <div className="divide-y divide-slate-100">
                {data.rankings.map((r) => (
                  <button
                    key={r.student_id}
                    type="button"
                    onClick={() => navigate(`/scoring/result/${r.session_id}`)}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50/80 cursor-pointer"
                  >
                    <div
                      className={cn(
                        'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-extrabold tabular-nums',
                        r.rank === 1
                          ? 'bg-amber-400 text-slate-900'
                          : r.rank === 2
                            ? 'bg-slate-300 text-slate-900'
                            : r.rank === 3
                              ? 'bg-orange-300 text-slate-900'
                              : 'bg-slate-100 text-slate-500'
                      )}
                    >
                      {r.rank}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-bold text-slate-900">
                          {r.real_name}
                        </span>
                        <span className="text-xs text-slate-400 tabular-nums">{r.student_no}</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                        均环 {r.avg_score} · 方差 {r.score_variance} · 10+X:{r.ten_plus_x_count} /
                        X:{r.x_count}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        记分员：{r.scorer_name || '-'}
                        {r.scorer_student_no ? ` (${r.scorer_student_no})` : ''}
                      </p>
                    </div>

                    <div className="shrink-0 text-right tabular-nums">
                      <div className="text-lg font-extrabold text-[#16324F]">
                        {r.total_score}
                        <span className="ml-0.5 text-[11px] font-normal text-slate-400">环</span>
                      </div>
                      {r.converted_grade && (
                        <div className="text-xs font-bold text-emerald-600">
                          {r.converted_grade}分
                        </div>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            </Card>
          )
        ) : (
          <Card className="divide-y divide-slate-100 p-0">
            {data.uncompleted_students.length === 0 ? (
              <div className="py-10 text-center text-xs text-emerald-600">全班均已完成！</div>
            ) : (
              data.uncompleted_students.map((s) => (
                <div
                  key={s.student_id}
                  className="flex items-center justify-between px-4 py-3 text-sm"
                >
                  <span className="font-semibold text-slate-900">{s.real_name}</span>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {s.student_no || '无学号'}
                  </span>
                </div>
              ))
            )}
          </Card>
        )}
      </main>
    </MobileFrame>
  );
}
