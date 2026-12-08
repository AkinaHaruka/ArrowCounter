import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, Plus, Users } from 'lucide-react';
import { BottomTabBar, LoadingState, MobileFrame, TopBar } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useAuth } from '@/contexts/AuthContext';
import { listClasses } from '@/services/classes';
import type { ArcheryClass } from '@/types';

export function ClassListPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [classes, setClasses] = useState<ArcheryClass[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const list = await listClasses(true);
        if (active) setClasses(list);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  return (
    <MobileFrame className="pb-22">
      <TopBar
        title="我的班级"
        right={
          user?.role === 'teacher' ? (
            <Button size="sm" onClick={() => navigate('/classes/create')}>
              <Plus className="h-4 w-4" />
              创建班级
            </Button>
          ) : undefined
        }
      />

      <main className="flex-1 space-y-3 p-4">
        {loading ? (
          <LoadingState />
        ) : classes.length === 0 ? (
          <Card className="py-12 text-center">
            <Users className="mx-auto h-10 w-10 text-slate-300" />
            <p className="mt-3 text-sm font-semibold text-slate-700">
              {user?.role === 'teacher' ? '暂未创建班级' : '暂未加入任何班级'}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              {user?.role === 'teacher'
                ? '点击右上角创建班级后，即可批量导入学生花名册'
                : '学生名单由授课教师在班级内批量导入分配'}
            </p>
            {user?.role === 'teacher' && (
              <Button className="mt-4" onClick={() => navigate('/classes/create')}>
                <Plus className="h-4 w-4" />
                立即创建班级
              </Button>
            )}
          </Card>
        ) : (
          classes.map((cls) => (
            <Card
              key={cls.id}
              onClick={() => navigate(`/classes/${cls.id}`)}
              className="cursor-pointer transition-all hover:border-slate-300 active:scale-[0.99]"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Badge variant={cls.is_owner ? 'gold' : 'default'}>
                    {cls.is_owner ? '我授课' : '在班'}
                  </Badge>
                  <h2 className="truncate text-base font-bold text-slate-900">{cls.name}</h2>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                {cls.semester && <span>学期：{cls.semester}</span>}
                <span>教师：{cls.teacher.display_name}</span>
                <span className="tabular-nums">
                  {cls.member_count} 名学生 · {cls.task_count} 项任务
                </span>
              </div>
            </Card>
          ))
        )}
      </main>

      <BottomTabBar />
    </MobileFrame>
  );
}
