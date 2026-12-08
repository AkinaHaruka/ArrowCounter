import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Ban, Home, Trash2, Trophy } from 'lucide-react';
import { toast } from 'sonner';
import { ScoreCard } from '@/components/archery/ScoreCard';
import { StatSummary } from '@/components/archery/StatSummary';
import { LoadingState, MobileFrame, TopBar } from '@/components/layout/AppShell';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { formatDateTime } from '@/lib/archery';
import { deleteSession, getSessionDetail, voidSession } from '@/services/scoring';
import type { ScoringSessionDetail } from '@/types';

export function ScoringResultPage() {
  const { sessionId: rawId } = useParams();
  const sessionId = Number(rawId || 0);
  const navigate = useNavigate();

  const [session, setSession] = useState<ScoringSessionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [voidOpen, setVoidOpen] = useState(false);
  const [voidReason, setVoidReason] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!sessionId) return;
    setLoading(true);
    try {
      const s = await getSessionDetail(sessionId);
      setSession(s);
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const handleVoid = async () => {
    if (!session) return;
    await voidSession(session.id, voidReason.trim() || '教师标记异常作废');
    toast.success('已作废该记录并释放重测机会');
    setVoidOpen(false);
    loadDetail();
  };

  const handleDelete = async () => {
    if (!session) return;
    await deleteSession(session.id);
    toast.success('记录已永久删除');
    setDeleteOpen(false);
    navigate('/history', { replace: true });
  };

  if (loading || !session) {
    return (
      <MobileFrame>
        <TopBar title="结算报告" backTo="/history" />
        <LoadingState />
      </MobileFrame>
    );
  }

  const metaRows = [
    {
      label: '场次类型',
      value: session.task_title
        ? `${session.is_exam ? '考试' : '任务'}：${session.task_title}`
        : '自由练习',
    },
    {
      label: '射距与规格',
      value: `${session.distance}米 · ${session.total_ends}组×${session.arrows_per_end}箭`,
    },
    {
      label: '射手',
      value: `${session.archer_name}${session.archer_student_no ? ` (${session.archer_student_no})` : ''}`,
    },
    { label: '记分方式', value: session.scoring_mode_display },
    {
      label: '记分员',
      value: session.scorer_name
        ? `${session.scorer_name}${session.scorer_student_no ? ` (${session.scorer_student_no})` : ''}`
        : '-',
    },
    { label: '结算时间', value: formatDateTime(session.completed_at || session.created_at) },
  ];

  return (
    <MobileFrame>
      <TopBar title="结算报告" backTo={-1} />

      <main className="flex-1 space-y-4 p-4 pb-10">
        <StatSummary
          totalScore={session.total_score}
          expectedMaxScore={session.expected_arrows * 10}
          avgScore={session.avg_score}
          scoreVariance={session.score_variance}
          scoreStdDev={session.score_std_dev}
          tenPlusXCount={session.ten_plus_x_count}
          xCount={session.x_count}
          missCount={session.miss_count}
          convertedGrade={session.converted_grade}
          gradeLabel={session.grade_label}
        />

        {session.status === 'voided' && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
            <span className="font-bold">该记录已作废：</span>
            {session.void_reason || '异常作废'}
          </div>
        )}

        <Card className="divide-y divide-slate-100 p-0">
          {metaRows.map((row) => (
            <div key={row.label} className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
              <span className="shrink-0 text-slate-500">{row.label}</span>
              <span className="truncate font-medium text-slate-900">{row.value}</span>
            </div>
          ))}
        </Card>

        <div className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-sm font-bold text-slate-900">每组每箭明细</h2>
            <span className="text-xs text-slate-400">区分显示标签与分值</span>
          </div>
          <ScoreCard
            endsData={session.ends_data}
            totalEnds={session.total_ends}
            arrowsPerEnd={session.arrows_per_end}
            readonly
          />
        </div>

        <div className="space-y-2.5 pt-2">
          {session.task_id && (
            <Button
              size="lg"
              className="w-full"
              onClick={() => navigate(`/tasks/${session.task_id}/ranking`)}
            >
              <Trophy className="h-4 w-4 text-amber-400" />
              查看班级成绩排名
            </Button>
          )}

          <Button
            variant={session.task_id ? 'outline' : 'default'}
            size="lg"
            className="w-full"
            onClick={() => navigate('/')}
          >
            <Home className="h-4 w-4" />
            返回首页
          </Button>

          {session.can_void && session.status === 'completed' && (
            <Button
              variant="destructiveOutline"
              className="w-full"
              onClick={() => setVoidOpen(true)}
            >
              <Ban className="h-4 w-4" />
              作废该异常记录（释放重测机会）
            </Button>
          )}

          {session.can_delete && (
            <Button
              variant="destructiveOutline"
              className="w-full"
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2 className="h-4 w-4" />
              {session.task_id ? '删除该条任务记录（教师管理）' : '删除该自由训练记录'}
            </Button>
          )}
        </div>
      </main>

      <Dialog open={voidOpen} onClose={() => setVoidOpen(false)} title="作废异常成绩">
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-slate-600">
            作废后该成绩不计入排名，同时释放该学生的考试提交次数。
          </p>
          <Input
            value={voidReason}
            onChange={(e) => setVoidReason(e.target.value)}
            placeholder="请填写作废原因（如器材故障重测）"
          />
          <div className="grid grid-cols-2 gap-2.5">
            <Button variant="secondary" onClick={() => setVoidOpen(false)}>
              取消
            </Button>
            <Button variant="destructive" onClick={handleVoid}>
              确认作废
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={deleteOpen} onClose={() => setDeleteOpen(false)} title="永久删除记录？">
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-slate-600">
            {session.task_id
              ? '您正在以授课教师身份永久删除该条任务记录，删除后无法恢复。'
              : '删除后该场自由训练的环数明细与统计将永久清除，不可恢复。'}
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            <Button variant="secondary" onClick={() => setDeleteOpen(false)}>
              取消
            </Button>
            <Button variant="destructive" onClick={handleDelete}>
              确认删除
            </Button>
          </div>
        </div>
      </Dialog>
    </MobileFrame>
  );
}
