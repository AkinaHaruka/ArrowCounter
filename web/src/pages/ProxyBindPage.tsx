import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, QrCode } from 'lucide-react';
import { toast } from 'sonner';
import { LoadingState, MobileFrame, TopBar } from '@/components/layout/AppShell';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { bindScorerByToken } from '@/services/scoring';

export function ProxyBindPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const tokenParam = (searchParams.get('token') || '').trim();

  const [manualToken, setManualToken] = useState(tokenParam);
  const [binding, setBinding] = useState(Boolean(tokenParam));
  const [errorMsg, setErrorMsg] = useState('');

  const doBind = async (rawToken: string) => {
    const cleaned = rawToken.trim();
    if (!cleaned) {
      setErrorMsg('缺少有效的代记码，请让射手刷新二维码后重新扫描或手动输入。');
      setBinding(false);
      return;
    }
    setBinding(true);
    setErrorMsg('');
    try {
      const session = await bindScorerByToken(cleaned, true);
      toast.success(`已锁定为 ${session.archer_name} 的记分员`);
      navigate(`/scoring/record/${session.id}`, { replace: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : '代记绑定失败';
      setErrorMsg(message);
      setBinding(false);
    }
  };

  useEffect(() => {
    if (tokenParam) {
      doBind(tokenParam);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tokenParam]);

  return (
    <MobileFrame>
      <TopBar title="扫码代记绑定" backTo="/" />
      <main className="flex-1 p-4">
        {binding ? (
          <LoadingState text="正在校验防作弊规则并锁定记分员..." />
        ) : (
          <Card className="space-y-4 p-5">
            {errorMsg ? (
              <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-700">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
                <div>
                  <p className="font-bold">无法锁定记分</p>
                  <p className="mt-0.5 text-xs leading-relaxed">{errorMsg}</p>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2.5 text-slate-700">
                <QrCode className="h-5 w-5 text-[#16324F]" />
                <span className="text-sm font-bold">输入代记码锁定记分</span>
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                代记码或代记链接
              </label>
              <Input
                value={manualToken}
                onChange={(e) => setManualToken(e.target.value)}
                placeholder="请粘贴代记码或链接"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <Button variant="secondary" onClick={() => navigate('/')}>
                返回首页
              </Button>
              <Button onClick={() => doBind(manualToken)}>重新绑定</Button>
            </div>
          </Card>
        )}
      </main>
    </MobileFrame>
  );
}
