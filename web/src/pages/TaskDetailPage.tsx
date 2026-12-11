import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ChevronRight,
  Download,
  Lock,
  Play,
  QrCode,
  ShieldCheck,
  Trash2,
  Trophy,
  Unlock,
  UserCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { LoadingState, MobileFrame, TopBar, WeChatDownloadHint } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { createSession } from '@/services/scoring';
import { deleteTask, exportTaskGradebook, getTaskDetail, updateTask } from '@/services/tasks';
import type { ArcheryTaskDetail, ScoringMode } from '@/types';

export function TaskDetailPage() {
  const { taskId: rawId } = useParams();
  const taskId = Number(rawId || 0);
  const navigate = useNavigate();

  const [task, setTask] = useState<ArcheryTaskDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [modeDialogOpen, setModeDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!taskId) return;
    setLoading(true);
    try {
      const d = await getTaskDetail(taskId);
      setTask(d);
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const launchSession = async (mode: ScoringMode) => {
    if (!task || starting) return;
    setStarting(true);
    try {
      const s = await createSession({ task_id: task.id, scoring_mode: mode });
      setModeDialogOpen(false);
      navigate(`/scoring/record/${s.id}`);
    } finally {
      setStarting(false);
    }
  };

  const handleStartClick = () => {
    if (!task) return;
    if (task.active_session_id) {
      navigate(`/scoring/record/${task.active_session_id}`);
      return;
    }
    if (task.is_exam || task.require_proxy_scorer) {
      launchSession('proxy');
      return;
    }
    setModeDialogOpen(true);
  };

  const handleExport = async () => {
    if (!task || exporting) return;
    setExporting(true);
    try {
      await exportTaskGradebook(task.id);
      toast.success('成绩单 Excel 已开始下载');
    } finally {
      setExporting(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!task?.is_owner) return;
    const next = task.status === 'published' ? 'closed' : 'published';
    const label = next === 'closed' ? '关闭该任务（停止学生继续提交）' : '重新开放该任务';
    if (!window.confirm(`确定要${label}吗？`)) return;
    const updated = await updateTask(task.id, { status: next });
    setTask(updated);
    toast.success('任务状态已更新');
  };

  const handleDeleteTask = async () => {
    if (!task?.is_owner) return;
    await deleteTask(task.id);
    toast.success('任务及全部关联记录已永久删除');
    setDeleteDialogOpen(false);
    navigate(`/classes/${task.class_id}`, { replace: true });
  };

  if (loading || !task) {
    return (
      <MobileFrame>
        <TopBar title="任务详情" backTo={-1} />
        <LoadingState />
      </MobileFrame>
    );
  }

  const ruleSummary =
    task.scoring_rule?.mode === 'threshold_table'
      ? '分段对照表换算'
      : task.scoring_rule?.mode === 'linear'
        ? `满分 ${task.scoring_rule.target_full_ring} 环线性折算`
        : '按原始总环数计分';

  return (
    <MobileFrame>
      <TopBar title={task.is_exam ? '考试详情' : '任务详情'} backTo={-1} />

      <main className="flex-1 space-y-4 p-4 pb-10">
        <Card className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <Badge variant={task.is_exam ? 'dangerSolid' : 'solid'}>
              {task.task_type_display}
            </Badge>
            <Badge variant={task.status === 'published' ? 'success' : 'muted'}>
              {task.status_display}
            </Badge>
          </div>

          <h2 className="text-lg font-extrabold text-slate-900">{task.title}</h2>
          <p className="text-xs text-slate-500">
            {task.class_name} · 发布教师：{task.created_by.display_name}
          </p>
          {task.description && (
            <p className="text-xs leading-relaxed text-slate-600">{task.description}</p>
          )}

          {task.require_proxy_scorer && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
              <span>防作弊要求：本场次强制由他人扫码代记，后端与数据库严格校验「记分员 ≠ 射手」。</span>
            </div>
          )}
        </Card>

        <Card className="divide-y divide-slate-100 p-0">
          {[
            {
              label: '射距与规格',
              value: `${task.distance}m · ${task.total_ends}组×${task.arrows_per_end}箭 (共${task.total_arrows_expected}箭)`,
            },
            { label: 'X 环录入', value: task.allow_x_ring ? '已开启 (10环/决胜)' : '未开启' },
            {
              label: '限交次数',
              value: task.max_attempts > 0 ? `限 ${task.max_attempts} 次有效提交` : '不限次数',
            },
            { label: '已完成人数', value: `${task.completed_student_count} 人` },
            { label: '计分换算', value: ruleSummary },
          ].map((row) => (
            <div key={row.label} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="shrink-0 text-slate-500">{row.label}</span>
              <span className="truncate font-medium text-slate-900">{row.value}</span>
            </div>
          ))}
        </Card>

        {task.scoring_rule?.mode === 'threshold_table' && task.scoring_rule.thresholds && (
          <Card className="space-y-2">
            <h3 className="text-sm font-bold text-slate-900">换算标准对照表</h3>
            <div className="space-y-1.5">
              {task.scoring_rule.thresholds.map((t, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs"
                >
                  <span className="font-semibold text-slate-700 tabular-nums">≥ {t.min_ring} 环</span>
                  <span className="font-bold text-[#16324F] tabular-nums">
                    {t.grade} 分 {t.label ? `(${t.label})` : ''}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        )}

        {task.is_owner && <WeChatDownloadHint />}

        <div className="space-y-2.5">
          {task.status === 'published' && (
            <Button size="lg" className="w-full" disabled={starting} onClick={handleStartClick}>
              <Play className="h-4 w-4" />
              {task.active_session_id
                ? '继续当前进行中的场次'
                : task.is_exam
                  ? '开启考试（生成代记二维码）'
                  : task.require_proxy_scorer
                    ? '开始任务（生成代记二维码）'
                    : '开始任务记分'}
            </Button>
          )}

          <Button
            variant="outline"
            size="lg"
            className="w-full"
            onClick={() => navigate(`/tasks/${task.id}/ranking`)}
          >
            <Trophy className="h-4 w-4 text-amber-500" />
            查看班级成绩排名
          </Button>

          {task.is_owner && (
            <>
              <Button
                variant="secondary"
                size="lg"
                className="w-full"
                disabled={exporting}
                onClick={handleExport}
              >
                <Download className="h-4 w-4" />
                {exporting ? '正在生成 Excel...' : '导出 Excel 成绩单 (.xlsx)'}
              </Button>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <Button variant="outline" onClick={handleToggleStatus}>
                  {task.status === 'published' ? (
                    <>
                      <Lock className="h-4 w-4" />
                      关闭任务
                    </>
                  ) : (
                    <>
                      <Unlock className="h-4 w-4" />
                      重新开放
                    </>
                  )}
                </Button>
                <Button variant="destructive" onClick={() => setDeleteDialogOpen(true)}>
                  <Trash2 className="h-4 w-4" />
                  删除任务
                </Button>
              </div>
            </>
          )}
        </div>

        {task.my_sessions.length > 0 && (
          <Card className="space-y-2">
            <h3 className="text-sm font-bold text-slate-900">我的参与记录</h3>
            <div className="divide-y divide-slate-100">
              {task.my_sessions.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() =>
                    navigate(
                      s.status === 'completed' || s.status === 'voided'
                        ? `/scoring/result/${s.id}`
                        : `/scoring/record/${s.id}`
                    )
                  }
                  className="flex w-full items-center justify-between py-2.5 text-left cursor-pointer"
                >
                  <div>
                    <p className="text-sm font-bold text-slate-900 tabular-nums">
                      {s.status === 'completed'
                        ? `${s.total_score} 环`
                        : s.status === 'voided'
                          ? '已作废'
                          : '进行中'}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      记分员：{s.scorer_name || '待锁定'} · 均环 {s.avg_score} · 方差{' '}
                      {s.score_variance}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {s.converted_grade && (
                      <span className="text-sm font-bold text-emerald-600 tabular-nums">
                        {s.converted_grade}分
                      </span>
                    )}
                    <ChevronRight className="h-4 w-4 text-slate-400" />
                  </div>
                </button>
              ))}
            </div>
          </Card>
        )}
      </main>

      {/* 课堂任务选择记分方式 */}
      <Dialog open={modeDialogOpen} onClose={() => setModeDialogOpen(false)} title="选择记分方式">
        <div className="space-y-2.5">
          {!task.is_exam && !task.require_proxy_scorer && (
            <Button
              className="w-full justify-start"
              size="lg"
              disabled={starting}
              onClick={() => launchSession('self')}
            >
              <UserCheck className="h-5 w-5" />
              自己记录环数
            </Button>
          )}
          <Button
            variant="gold"
            className="w-full justify-start"
            size="lg"
            disabled={starting}
            onClick={() => launchSession('proxy')}
          >
            <QrCode className="h-5 w-5" />
            生成二维码请他人代记
          </Button>
        </div>
      </Dialog>

      {/* 教师删除任务确认 */}
      <Dialog
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        title="危险操作：永久删除任务？"
      >
        <div className="space-y-4">
          <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs leading-relaxed text-rose-700">
            确定永久删除「<strong>{task.title}</strong>」吗？该任务下全部{' '}
            <strong>{task.completed_student_count}</strong> 份学生成绩及进行中记录将一并自动删除，不可恢复！
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            <Button variant="secondary" onClick={() => setDeleteDialogOpen(false)}>
              取消
            </Button>
            <Button variant="destructive" onClick={handleDeleteTask}>
              确认删除
            </Button>
          </div>
        </div>
      </Dialog>
    </MobileFrame>
  );
}
