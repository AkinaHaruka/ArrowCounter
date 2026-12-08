import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { ArrowLeft, ClipboardList, ExternalLink, Target, User, Users } from 'lucide-react';
import { isWeChatBrowser } from '@/lib/archery';
import { cn } from '@/lib/utils';

export function MobileFrame({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className="min-h-dvh w-full bg-slate-100">
      <div
        className={cn(
          'relative mx-auto flex min-h-dvh w-full max-w-md flex-col bg-slate-50 shadow-[0_0_32px_rgba(15,23,42,0.06)]',
          className
        )}
      >
        {children}
      </div>
    </div>
  );
}

export function TopBar({
  title,
  backTo,
  right,
  dark = false,
}: {
  title: string;
  backTo?: string | number;
  right?: React.ReactNode;
  dark?: boolean;
}) {
  const navigate = useNavigate();

  const handleBack = () => {
    if (typeof backTo === 'string') {
      navigate(backTo);
    } else if (typeof backTo === 'number') {
      navigate(backTo);
    } else if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/');
    }
  };

  return (
    <header
      className={cn(
        'sticky top-0 z-30 flex h-13 items-center justify-between px-3',
        dark
          ? 'bg-[#16324F] text-white'
          : 'border-b border-slate-200/70 bg-white/95 text-slate-900 backdrop-blur-md'
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        {backTo !== undefined && (
          <button
            type="button"
            onClick={handleBack}
            aria-label="返回"
            className={cn(
              'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors cursor-pointer',
              dark ? 'hover:bg-white/10' : 'hover:bg-slate-100'
            )}
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
        )}
        <h1 className="truncate text-base font-bold">{title}</h1>
      </div>
      {right && <div className="ml-2 flex shrink-0 items-center gap-1.5">{right}</div>}
    </header>
  );
}

const TAB_ITEMS = [
  { to: '/', label: '首页', icon: Target, end: true },
  { to: '/classes', label: '班级', icon: Users, end: false },
  { to: '/history', label: '记录', icon: ClipboardList, end: false },
  { to: '/profile', label: '我的', icon: User, end: false },
];

export function BottomTabBar() {
  return (
    <nav className="fixed bottom-0 left-1/2 z-40 w-full max-w-md -translate-x-1/2 border-t border-slate-200/80 bg-white/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]">
      <div className="grid h-15 grid-cols-4">
        {TAB_ITEMS.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              cn(
                'flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors',
                isActive ? 'text-[#16324F]' : 'text-slate-400 hover:text-slate-600'
              )
            }
          >
            {({ isActive }) => (
              <>
                <span
                  className={cn(
                    'flex h-7 w-11 items-center justify-center rounded-full transition-colors',
                    isActive ? 'bg-[#16324F]/10 text-[#16324F]' : ''
                  )}
                >
                  <Icon className={cn('h-5 w-5', isActive && 'stroke-[2.4]')} />
                </span>
                <span>{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

export function WeChatDownloadHint({ className }: { className?: string }) {
  if (!isWeChatBrowser()) return null;
  return (
    <div
      className={cn(
        'flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800',
        className
      )}
    >
      <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span>微信内置浏览器如无法直接保存 Excel，请点右上角「···」选择在系统浏览器打开。</span>
    </div>
  );
}

export function LoadingState({ text = '加载中...' }: { text?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-20 text-sm text-slate-400">
      <div className="h-7 w-7 animate-spin rounded-full border-2 border-slate-200 border-t-[#16324F]" />
      <span>{text}</span>
    </div>
  );
}
