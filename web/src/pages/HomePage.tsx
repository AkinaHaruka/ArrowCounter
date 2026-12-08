import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronRight,
  Crosshair,
  QrCode,
  ShieldCheck,
  Target,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { BottomTabBar, MobileFrame } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import { bindScorerByToken, getMyStats } from '@/services/scoring';
import { listTasks } from '@/services/tasks';
import type { ArcheryTask, UserStatsResponse } from '@/types';

export function HomePage() {
  const navigate = useNavigate();
  const { user } = useAuth();

  const [stats, setStats] = useState<UserStatsResponse | null>(null);
  const [tasks, setTasks] = useState<ArcheryTask[]>([]);
  const [loading, setLoading] = useState(true);

  const [proxyOpen, setProxyOpen] = useState(false);
  const [proxyInput, setProxyInput] = useState('');
  const [binding, setBinding] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const [st, tks] = await Promise.all([
          getMyStats({ days: 30 }).catch(() => null),
          listTasks({ status: 'published' }).catch(() => []),
        ]);
        if (!active) return;
        setStats(st);
        setTasks(tks.slice(0, 6));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleManualBind = async () => {
    const raw = proxyInput.trim();
    if (!raw) {
      toast.error('请输入或粘贴代记码 / 代记链接');
      return;
    }
    setBinding(true);
    try {
      const session = await bindScorerByToken(raw);
      toast.success(`已锁定为 ${session.archer_name} 记分`);
      setProxyOpen(false);
      setProxyInput('');
      navigate(`/scoring/record/${session.id}`);
    } finally {
      setBinding(false);
    }
  };

  return (
    <MobileFrame className="pb-22">
      {/* 顶部运动风英雄卡片 */}
      <section className="rounded-b-[28px] bg-gradient-to-br from-[#16324F] via-[#1C3E61] to-[#285582] px-5 pt-6 pb-7 text-white shadow-md">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate('/profile')}
            className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
          >
            {user?.avatar_url ? (
              <img
                src={user.avatar_url}
                alt="avatar"
                className="h-12 w-12 shrink-0 rounded-full border-2 border-amber-400/90 object-cover"
              />
            ) : (
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 border-amber-400/90 bg-amber-400 text-lg font-extrabold text-[#16324F]">
                {(user?.social_name || '箭')[0]}
              </div>
            )}
            <div className="min-w-0">
              <p className="truncate text-lg font-extrabold leading-tight">
                {user?.social_name || '射箭手'}
              </p>
              <div className="mt-1 flex items-center gap-2">
                <Badge variant={user?.role === 'teacher' ? 'goldSolid' : 'solid'} className="bg-white/15 text-white">
                  {user?.role === 'teacher' ? '授课教师' : '学生射手'}
                </Badge>
                {user?.student_no && (
                  <span className="text-xs text-white/75 tabular-nums">{user.student_no}</span>
                )}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => navigate('/history')}
            className="shrink-0 rounded-2xl bg-white/12 px-3.5 py-2 text-center backdrop-blur-xs cursor-pointer"
          >
            <div className="text-xl font-extrabold leading-none text-amber-400 tabular-nums">
              {stats ? stats.overall_avg_score : '0.00'}
            </div>
            <div className="mt-1 text-[10px] text-white/75">生涯均环</div>
          </button>
        </div>

        <div className="mt-5 grid grid-cols-4 gap-2 border-t border-white/15 pt-4 text-center">
          <div>
            <div className="text-base font-bold tabular-nums">{stats?.total_sessions ?? 0}</div>
            <div className="text-[11px] text-white/70">完赛场次</div>
          </div>
          <div>
            <div className="text-base font-bold tabular-nums">{stats?.total_arrows ?? 0}</div>
            <div className="text-[11px] text-white/70">累计箭数</div>
          </div>
          <div>
            <div className="text-base font-bold tabular-nums">{stats?.best_session_score ?? 0}</div>
            <div className="text-[11px] text-white/70">单场最高</div>
          </div>
          <div>
            <div className="text-base font-bold tabular-nums">{stats?.total_ten_plus_x ?? 0}</div>
            <div className="text-[11px] text-white/70">10+X 环</div>
          </div>
        </div>
      </section>

      {/* 核心三大聚焦入口 */}
      <main className="space-y-4 px-4 pt-4">
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => navigate('/scoring/setup')}
            className="flex flex-col items-start justify-between rounded-2xl bg-[#16324F] p-4 text-left text-white shadow-sm transition-transform active:scale-[0.98] cursor-pointer"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15">
              <Crosshair className="h-5 w-5 text-amber-400" />
            </span>
            <div className="mt-3">
              <p className="text-base font-bold">自由练习</p>
              <p className="mt-0.5 text-xs text-white/75">自定义距离·组数·箭数</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setProxyOpen(true)}
            className="flex flex-col items-start justify-between rounded-2xl bg-gradient-to-br from-amber-400 to-amber-500 p-4 text-left text-slate-900 shadow-sm transition-transform active:scale-[0.98] cursor-pointer"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900/10">
              <QrCode className="h-5 w-5 text-slate-900" />
            </span>
            <div className="mt-3">
              <p className="text-base font-bold">扫码 / 代记</p>
              <p className="mt-0.5 text-xs text-slate-800/80">扫同学码或输代记口令</p>
            </div>
          </button>
        </div>

        {/* 班级任务列表卡片 */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Target className="h-4 w-4 text-[#16324F]" />
              <CardTitle>班级任务与考试</CardTitle>
            </div>
            <button
              type="button"
              onClick={() => navigate('/classes')}
              className="inline-flex items-center gap-0.5 text-xs font-semibold text-[#16324F] cursor-pointer"
            >
              <Users className="h-3.5 w-3.5" />
              进入班级
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </CardHeader>

          {loading ? (
            <div className="py-8 text-center text-xs text-slate-400">正在加载任务...</div>
          ) : tasks.length === 0 ? (
            <div className="rounded-xl bg-slate-50 py-8 text-center text-xs text-slate-400">
              {user?.role === 'teacher'
                ? '暂无进行中的任务，前往「班级」创建课堂任务或考试'
                : '当前没有待完成的班级任务，可以先开启自由练习'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {tasks.map((task) => (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => navigate(`/tasks/${task.id}`)}
                  className="flex w-full items-center justify-between gap-3 py-3 text-left transition-colors hover:bg-slate-50/70 cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <Badge variant={task.is_exam ? 'danger' : 'default'}>
                        {task.task_type_display}
                      </Badge>
                      <span className="truncate text-sm font-bold text-slate-900">
                        {task.title}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span>{task.class_name}</span>
                      <span className="tabular-nums">
                        {task.distance}m · {task.total_ends}组×{task.arrows_per_end}箭
                      </span>
                      {task.require_proxy_scorer && (
                        <span className="inline-flex items-center gap-0.5 font-medium text-rose-600">
                          <ShieldCheck className="h-3 w-3" />
                          强制代记
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    {task.my_best_session ? (
                      <span className="text-sm font-extrabold text-emerald-600 tabular-nums">
                        {task.my_best_session.total_score} 环
                      </span>
                    ) : (
                      <span className="inline-flex items-center text-xs font-semibold text-[#16324F]">
                        去完成
                        <ChevronRight className="h-3.5 w-3.5" />
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </Card>
      </main>

      <BottomTabBar />

      {/* 手动输入代记码 / 扫码说明弹窗 */}
      <Dialog open={proxyOpen} onClose={() => setProxyOpen(false)} title="扫码 / 输入代记码">
        <div className="space-y-4">
          <div className="rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
            <p className="font-semibold text-slate-800">推荐方式：直接扫码</p>
            <p className="mt-1">
              直接用<strong>微信“扫一扫”</strong>或<strong>手机自带相机</strong>扫描射手出示的二维码，即可自动打开并锁定记分。
            </p>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              备用方式：输入代记码或粘贴链接
            </label>
            <Input
              value={proxyInput}
              onChange={(e) => setProxyInput(e.target.value)}
              placeholder="输入 20 位代记码或粘贴完整代记链接"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <Button variant="secondary" onClick={() => setProxyOpen(false)}>
              取消
            </Button>
            <Button disabled={binding} onClick={handleManualBind}>
              {binding ? '锁定中...' : '确认锁定记分'}
            </Button>
          </div>
        </div>
      </Dialog>
    </MobileFrame>
  );
}
