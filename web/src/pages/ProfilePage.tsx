import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Camera,
  ChevronRight,
  KeyRound,
  LogOut,
  Plus,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { BottomTabBar, MobileFrame, TopBar } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import { deleteUserAccount, updateCurrentUser, uploadUserAvatar } from '@/services/auth';

const CANCEL_PHRASE = '确认注销';

export function ProfilePage() {
  const navigate = useNavigate();
  const { user, setUser, logout } = useAuth();

  const [nickname, setNickname] = useState(user?.nickname || '');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Two-step red high-risk account cancellation
  const [step1Open, setStep1Open] = useState(false);
  const [step2Open, setStep2Open] = useState(false);
  const [confirmPhrase, setConfirmPhrase] = useState('');
  const [cancelling, setCancelling] = useState(false);

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const updated = await uploadUserAvatar(file);
      setUser(updated);
      toast.success('头像已更新');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleSaveNickname = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await updateCurrentUser({ nickname: nickname.trim() });
      setUser(updated);
      toast.success('昵称已保存');
    } finally {
      setSaving(false);
    }
  };

  const handleFinalCancel = async () => {
    if (cancelling) return;
    setCancelling(true);
    try {
      await deleteUserAccount();
      setStep2Open(false);
      setStep1Open(false);
      logout();
      toast.success('账户及所有关联数据已永久注销');
      navigate('/login', { replace: true });
    } finally {
      setCancelling(false);
    }
  };

  if (!user) return null;

  return (
    <MobileFrame className="pb-22">
      <TopBar title="个人中心" dark />

      <main className="flex-1 space-y-4 p-4">
        {/* 顶部身份卡 */}
        <section className="flex items-center gap-4 rounded-2xl bg-gradient-to-br from-[#16324F] to-[#234B74] p-5 text-white shadow-md">
          <label className="relative flex h-16 w-16 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full border-2 border-amber-400 bg-amber-400">
            {user.avatar_url ? (
              <img src={user.avatar_url} alt="avatar" className="h-full w-full object-cover" />
            ) : (
              <span className="text-2xl font-extrabold text-[#16324F]">
                {(user.social_name || '箭')[0]}
              </span>
            )}
            <span className="absolute inset-x-0 bottom-0 flex h-5 items-center justify-center bg-slate-950/60 text-[10px]">
              <Camera className="h-3 w-3" />
            </span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="hidden"
              disabled={uploading}
              onChange={handleAvatarChange}
            />
          </label>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-lg font-extrabold">{user.social_name}</h2>
              <Badge variant={user.role === 'teacher' ? 'goldSolid' : 'solid'} className="bg-white/15 text-white">
                {user.role === 'teacher' ? '教师' : '学生'}
              </Badge>
            </div>
            <p className="mt-1 text-xs text-white/80">
              教务实名：{user.real_name || '未填写'}
              {user.student_no ? ` · ${user.student_no}` : ''}
            </p>
            <p className="mt-0.5 text-xs text-white/70">
              {user.role === 'teacher'
                ? `管理 ${user.managed_class_count} 个班级`
                : `已加入 ${user.joined_class_count} 个班级`}
            </p>
          </div>
        </section>

        {/* 个性昵称设置 */}
        <Card>
          <form onSubmit={handleSaveNickname} className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">个人昵称与头像</h3>
              <span className="text-[11px] text-slate-400">点击上方头像上传</span>
            </div>
            <div className="flex gap-2">
              <Input
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="输入个性昵称"
                maxLength={32}
              />
              <Button type="submit" disabled={saving} className="shrink-0">
                {saving ? '保存中' : '保存'}
              </Button>
            </div>
            <p className="text-[11px] text-slate-500">
              教师端花名册、成绩排名与导出的 Excel 成绩单均统一显示您的真实姓名（{user.real_name || '-'}）与学号（{user.student_no || user.username}）。
            </p>
          </form>
        </Card>

        {/* 快捷操作 */}
        <Card className="divide-y divide-slate-100 p-0">
          {user.role === 'teacher' && (
            <button
              type="button"
              onClick={() => navigate('/classes/create')}
              className="flex w-full items-center justify-between px-4 py-3.5 text-sm font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <Plus className="h-4 w-4 text-[#16324F]" />
                创建新班级
              </span>
              <ChevronRight className="h-4 w-4 text-slate-400" />
            </button>
          )}

          <button
            type="button"
            onClick={() => navigate('/change-password')}
            className="flex w-full items-center justify-between px-4 py-3.5 text-sm font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
          >
            <span className="flex items-center gap-2.5">
              <KeyRound className="h-4 w-4 text-[#16324F]" />
              修改登录密码
            </span>
            <ChevronRight className="h-4 w-4 text-slate-400" />
          </button>

          <button
            type="button"
            onClick={() => {
              logout();
              toast.info('已退出登录');
              navigate('/login', { replace: true });
            }}
            className="flex w-full items-center justify-between px-4 py-3.5 text-sm font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
          >
            <span className="flex items-center gap-2.5">
              <LogOut className="h-4 w-4 text-slate-500" />
              退出当前账号
            </span>
            <ChevronRight className="h-4 w-4 text-slate-400" />
          </button>
        </Card>

        {/* 危险操作区：永久注销账户 */}
        <Card className="border-rose-200 bg-rose-50/70">
          <div className="flex items-center gap-2 text-rose-700">
            <AlertTriangle className="h-4 w-4" />
            <h3 className="text-sm font-bold">危险区域 · 永久注销账户</h3>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-rose-700/90">
            {user.role === 'teacher'
              ? '注销教师账户将永久销毁您的账号、个人训练记录，以及您创建的全部班级、课堂任务/考试和班级下所有学生的关联成绩，操作不可逆。'
              : '注销账户将永久销毁您的账号、个人档案及全部射箭与考试记录，操作不可逆。'}
          </p>
          <Button
            variant="destructiveOutline"
            className="mt-3 w-full"
            onClick={() => {
              setConfirmPhrase('');
              setStep1Open(true);
            }}
          >
            <Trash2 className="h-4 w-4" />
            永久注销当前账户
          </Button>
        </Card>
      </main>

      <BottomTabBar />

      {/* 第一重红字高危确认弹窗 */}
      <Dialog
        open={step1Open}
        onClose={() => !cancelling && setStep1Open(false)}
        hideClose={cancelling}
        className="p-0"
      >
        <div className="-m-5 overflow-hidden rounded-2xl">
          <div className="bg-rose-600 px-5 py-3.5 text-center text-white">
            <h3 className="text-base font-extrabold">⚠ 高危操作：永久注销账户</h3>
          </div>
          <div className="space-y-4 p-5">
            <div className="space-y-1.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs leading-relaxed text-rose-700">
              <p className="font-bold text-rose-700">注销后以下数据将被永久物理删除且不可找回：</p>
              <p>• 当前账号、头像、昵称与实名档案；</p>
              <p>• 您的全部历史自由训练与个人射箭记录；</p>
              {user.role === 'teacher' ? (
                <p className="font-bold text-rose-800">
                  • 【教师高危警告】将一并永久删除您名下全部 {user.managed_class_count}{' '}
                  个班级、所有已发布的课堂任务与考试，以及这些任务下全部学生的成绩记录！
                </p>
              ) : (
                <p>• 退出全部已加入班级并清除您的班级任务与考试成绩。</p>
              )}
            </div>

            <div>
              <label className="mb-1.5 block text-xs text-slate-700">
                请在下方输入红色字样「<strong className="text-rose-600">{CANCEL_PHRASE}</strong>
                」以继续：
              </label>
              <Input
                value={confirmPhrase}
                onChange={(e) => setConfirmPhrase(e.target.value)}
                placeholder={`请输入：${CANCEL_PHRASE}`}
                className="border-rose-300 font-bold text-rose-600 focus:border-rose-600 focus:ring-rose-500/20"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <Button variant="secondary" onClick={() => setStep1Open(false)}>
                取消返回
              </Button>
              <Button
                variant="destructive"
                disabled={confirmPhrase.trim() !== CANCEL_PHRASE}
                onClick={() => {
                  setStep1Open(false);
                  setStep2Open(true);
                }}
              >
                下一步（二次确认）
              </Button>
            </div>
          </div>
        </div>
      </Dialog>

      {/* 第二重红字终极确认弹窗 */}
      <Dialog
        open={step2Open}
        onClose={() => !cancelling && setStep2Open(false)}
        hideClose={cancelling}
        className="p-0"
      >
        <div className="-m-5 overflow-hidden rounded-2xl">
          <div className="bg-rose-700 px-5 py-3.5 text-center text-white">
            <h3 className="text-base font-extrabold">最终确认：不可撤销</h3>
          </div>
          <div className="space-y-4 p-5">
            <p className="text-sm font-semibold leading-relaxed text-rose-700">
              {user.role === 'teacher'
                ? '您当前为授课教师身份！点击「永久注销」将立即彻底删除您的账号、个人记录以及名下全部班级、任务/考试与学生关联成绩，无法恢复！'
                : '点击「永久注销」将立即彻底清除您的账号、个人资料及全部射箭与考试记录，无法恢复！'}
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <Button
                variant="secondary"
                disabled={cancelling}
                onClick={() => setStep2Open(false)}
              >
                我再想想
              </Button>
              <Button variant="destructive" disabled={cancelling} onClick={handleFinalCancel}>
                {cancelling ? '正在销毁...' : '永久注销'}
              </Button>
            </div>
          </div>
        </div>
      </Dialog>
    </MobileFrame>
  );
}
