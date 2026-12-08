import React from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Toaster } from 'sonner';
import { LoadingState, MobileFrame } from '@/components/layout/AppShell';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { ChangePasswordPage } from '@/pages/ChangePasswordPage';
import { ClassCreatePage } from '@/pages/ClassCreatePage';
import { ClassDetailPage } from '@/pages/ClassDetailPage';
import { ClassListPage } from '@/pages/ClassListPage';
import { HistoryPage } from '@/pages/HistoryPage';
import { HomePage } from '@/pages/HomePage';
import { LoginPage } from '@/pages/LoginPage';
import { ProfilePage } from '@/pages/ProfilePage';
import { ProxyBindPage } from '@/pages/ProxyBindPage';
import { ScoringRecordPage } from '@/pages/ScoringRecordPage';
import { ScoringResultPage } from '@/pages/ScoringResultPage';
import { ScoringSetupPage } from '@/pages/ScoringSetupPage';
import { TaskCreatePage } from '@/pages/TaskCreatePage';
import { TaskDetailPage } from '@/pages/TaskDetailPage';
import { TaskRankingPage } from '@/pages/TaskRankingPage';

/**
 * 全局路由守卫：
 * 1. 未登录 -> 重定向至 /login?redirect=<完整当前路径+查询串>
 * 2. 已登录但 must_change_password === true -> 强制锁定至 /change-password（携带原 redirect）
 */
function RequireAuth({
  children,
  allowMustChangePassword = false,
}: {
  children: React.ReactNode;
  allowMustChangePassword?: boolean;
}) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <MobileFrame>
        <LoadingState text="正在恢复登录状态..." />
      </MobileFrame>
    );
  }

  const currentFull = `${location.pathname}${location.search}`;

  if (!user) {
    const redirectParam =
      currentFull && currentFull !== '/'
        ? `?redirect=${encodeURIComponent(currentFull)}`
        : '';
    return <Navigate to={`/login${redirectParam}`} replace />;
  }

  if (user.must_change_password && !allowMustChangePassword) {
    const redirectParam =
      currentFull && currentFull !== '/'
        ? `?redirect=${encodeURIComponent(currentFull)}`
        : '';
    return <Navigate to={`/change-password${redirectParam}`} replace />;
  }

  return <>{children}</>;
}

function PublicOnlyLogin() {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <MobileFrame>
        <LoadingState text="正在检查会话..." />
      </MobileFrame>
    );
  }
  if (user) {
    const params = new URLSearchParams(location.search);
    const redirect = params.get('redirect') || '/';
    if (user.must_change_password) {
      return (
        <Navigate
          to={`/change-password${redirect !== '/' ? `?redirect=${encodeURIComponent(redirect)}` : ''}`}
          replace
        />
      );
    }
    return <Navigate to={redirect} replace />;
  }
  return <LoginPage />;
}

export function App() {
  return (
    <AuthProvider>
      <HashRouter>
        <Toaster position="top-center" richColors closeButton />
        <Routes>
          <Route path="/login" element={<PublicOnlyLogin />} />

          <Route
            path="/change-password"
            element={
              <RequireAuth allowMustChangePassword>
                <ChangePasswordPage />
              </RequireAuth>
            }
          />

          <Route
            path="/"
            element={
              <RequireAuth>
                <HomePage />
              </RequireAuth>
            }
          />
          <Route
            path="/proxy"
            element={
              <RequireAuth>
                <ProxyBindPage />
              </RequireAuth>
            }
          />

          <Route
            path="/scoring/setup"
            element={
              <RequireAuth>
                <ScoringSetupPage />
              </RequireAuth>
            }
          />
          <Route
            path="/scoring/record/:sessionId"
            element={
              <RequireAuth>
                <ScoringRecordPage />
              </RequireAuth>
            }
          />
          <Route
            path="/scoring/result/:sessionId"
            element={
              <RequireAuth>
                <ScoringResultPage />
              </RequireAuth>
            }
          />

          <Route
            path="/classes"
            element={
              <RequireAuth>
                <ClassListPage />
              </RequireAuth>
            }
          />
          <Route
            path="/classes/create"
            element={
              <RequireAuth>
                <ClassCreatePage />
              </RequireAuth>
            }
          />
          <Route
            path="/classes/:classId"
            element={
              <RequireAuth>
                <ClassDetailPage />
              </RequireAuth>
            }
          />

          <Route
            path="/tasks/create/:classId"
            element={
              <RequireAuth>
                <TaskCreatePage />
              </RequireAuth>
            }
          />
          <Route
            path="/tasks/:taskId"
            element={
              <RequireAuth>
                <TaskDetailPage />
              </RequireAuth>
            }
          />
          <Route
            path="/tasks/:taskId/ranking"
            element={
              <RequireAuth>
                <TaskRankingPage />
              </RequireAuth>
            }
          />

          <Route
            path="/history"
            element={
              <RequireAuth>
                <HistoryPage />
              </RequireAuth>
            }
          />
          <Route
            path="/profile"
            element={
              <RequireAuth>
                <ProfilePage />
              </RequireAuth>
            }
          />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </HashRouter>
    </AuthProvider>
  );
}

export default App;
