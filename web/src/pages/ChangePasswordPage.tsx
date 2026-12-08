import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { LogOut, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import { MobileFrame, TopBar } from '@/components/layout/AppShell';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import { changePassword } from '@/services/auth';

export function ChangePasswordPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, setUser, logout } = useAuth();

  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const forced = Boolean(user?.must_change_password);
  const redirect = searchParams.get('redirect') || '/';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!oldPassword || !newPassword || !confirmPassword) {
      toast.error('请完整填写原密码与新密码');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('两次输入的新密码不一致');
      return;
    }
    if (newPassword.length < 8) {
      toast.error('新密码长度至少为 8 位，建议包含字母与数字');
      return;
    }
    setSubmitting(true);
    try {
      const res = await changePassword({
        old_password: oldPassword,
        new_password: newPassword,
        confirm_password: confirmPassword,
      });
      setUser(res.user);
      toast.success('密码修改成功');
      navigate(redirect, { replace: true });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <MobileFrame>
      <TopBar
        title={forced ? '首次登录 · 修改初始密码' : '修改登录密码'}
        backTo={forced ? undefined : -1}
        right={
          forced ? (
            <button
              type="button"
              onClick={() => {
                logout();
                navigate('/login', { replace: true });
              }}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              切换账号
            </button>
          ) : undefined
        }
      />

      <main className="flex-1 space-y-4 p-4">
        {forced && (
          <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <p className="font-bold">为保障成绩安全，请先修改初始密码</p>
              <p className="mt-0.5 text-amber-800/90">
                当前账号（{user?.username}）正在使用初始或重置密码，完成修改后方可进入射箭计分与代记页面。
              </p>
            </div>
          </div>
        )}

        <Card className="p-5">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                {forced ? '初始 / 当前密码' : '原密码'}
              </label>
              <Input
                type="password"
                value={oldPassword}
                onChange={(e) => setOldPassword(e.target.value)}
                placeholder="请输入当前使用的密码"
                autoComplete="current-password"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">新密码</label>
              <Input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="至少 8 位，建议字母+数字组合"
                autoComplete="new-password"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">确认新密码</label>
              <Input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="请再次输入新密码"
                autoComplete="new-password"
              />
            </div>

            <Button type="submit" size="lg" className="w-full" disabled={submitting}>
              {submitting ? '正在保存...' : '确认修改密码'}
            </Button>
          </form>
        </Card>
      </main>
    </MobileFrame>
  );
}
