import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, KeyRound, Lock, User as UserIcon } from 'lucide-react';
import { toast } from 'sonner';
import { MobileFrame } from '@/components/layout/AppShell';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';

export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { login } = useAuth();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const redirect = searchParams.get('redirect') || '/';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const u = username.trim();
    if (!u || !password) {
      toast.error('请输入账号和密码');
      return;
    }
    setSubmitting(true);
    try {
      const res = await login(u, password);
      if (res.must_change_password) {
        toast.info('首次登录请先修改初始密码');
        const target =
          redirect && redirect !== '/'
            ? `/change-password?redirect=${encodeURIComponent(redirect)}`
            : '/change-password';
        navigate(target, { replace: true });
      } else {
        toast.success(`欢迎回来，${res.user.social_name}`);
        navigate(redirect, { replace: true });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <MobileFrame className="justify-between bg-gradient-to-b from-[#16324F] via-[#1B3E62] to-slate-50">
      <div className="px-6 pt-14 pb-8 text-center text-white">
        <img
          src="/icon.png"
          alt="DHUArrow"
          className="mx-auto h-20 w-20 rounded-3xl shadow-lg ring-4 ring-white/15"
        />
        <h1 className="mt-4 text-2xl font-extrabold tracking-tight">DHUArrow 射箭计分</h1>
        <p className="mt-1.5 text-xs text-white/75">
          高校射箭课堂 · 扫码代记 · 成绩统计系统
        </p>
      </div>

      <div className="flex-1 rounded-t-3xl bg-slate-50 px-5 pt-7 pb-10">
        <Card className="p-5">
          <div className="mb-5 flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#16324F]/10 text-[#16324F]">
              <KeyRound className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-base font-bold text-slate-900">账号密码登录</h2>
              <p className="text-xs text-slate-500">学生使用学号登录，教师使用分配账号登录</p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                学号 / 教师账号
              </label>
              <div className="relative">
                <UserIcon className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="请输入学号或教师账号"
                  autoComplete="username"
                  className="pl-10"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">密码</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  type={showPwd ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="请输入密码"
                  autoComplete="current-password"
                  className="pr-10 pl-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  className="absolute top-1/2 right-3 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <Button type="submit" size="lg" className="mt-2 w-full" disabled={submitting}>
              {submitting ? '正在登录...' : '立即登录'}
            </Button>
          </form>
        </Card>

        <p className="mt-5 px-2 text-center text-xs leading-relaxed text-slate-400">
          忘记密码？请联系授课教师在班级成员列表为您一键重置随机密码。
        </p>
      </div>
    </MobileFrame>
  );
}
