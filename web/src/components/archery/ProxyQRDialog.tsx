import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, RefreshCw, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { buildProxyWebUrl } from '@/config';
import { formatCountdown } from '@/lib/archery';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import type { ProxyQRInfo } from '@/types';

interface ProxyQRDialogProps {
  open: boolean;
  qrInfo: ProxyQRInfo | null;
  isExam: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  onClose: () => void;
}

export function ProxyQRDialog({
  open,
  qrInfo,
  isExam,
  refreshing,
  onRefresh,
  onClose,
}: ProxyQRDialogProps) {
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [remaining, setRemaining] = useState(300);

  const webUrl = qrInfo?.token ? buildProxyWebUrl(qrInfo.token) : '';

  useEffect(() => {
    if (!open || !webUrl) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(webUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [open, webUrl]);

  useEffect(() => {
    if (!open || !qrInfo?.expires_at) return;
    const tick = () => {
      const exp = new Date(qrInfo.expires_at).getTime();
      const diff = Math.max(0, Math.floor((exp - Date.now()) / 1000));
      setRemaining(diff);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [open, qrInfo?.expires_at]);

  const isExpired = remaining <= 0;

  const copyText = async (val: string, label: string) => {
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      toast.success(`${label}已复制`);
    } catch {
      toast.info(`请手动复制：${val}`);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title="请他人扫码担任记分员">
      <div className="flex flex-col items-center text-center">
        {isExam && (
          <Badge variant="danger" className="mb-2 gap-1">
            <ShieldCheck className="h-3.5 w-3.5" />
            考试防作弊锁定 · 严禁自记
          </Badge>
        )}

        <p className="text-xs leading-relaxed text-slate-500">
          对方使用<strong>微信“扫一扫”</strong>或<strong>手机相机</strong>扫描下方二维码，即可直达代记页面锁定记分
        </p>

        <div className="relative mt-4 flex h-56 w-56 items-center justify-center overflow-hidden rounded-2xl border border-slate-200 bg-white p-2">
          {qrDataUrl ? (
            <img src={qrDataUrl} alt="代记二维码" className="h-full w-full object-contain" />
          ) : (
            <span className="text-xs text-slate-400">正在生成二维码...</span>
          )}

          {isExpired && (
            <button
              type="button"
              onClick={onRefresh}
              className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/80 text-white cursor-pointer"
            >
              <RefreshCw className="h-6 w-6 text-amber-400" />
              <span className="mt-2 text-sm font-bold">二维码已过期</span>
              <span className="mt-0.5 text-xs text-amber-300">点击重新生成</span>
            </button>
          )}
        </div>

        <p className="mt-3 text-xs text-slate-600">
          {isExpired ? (
            <span className="font-semibold text-rose-600">已超过 5 分钟有效期，请刷新</span>
          ) : (
            <>
              有效倒计时：
              <span className="font-mono text-sm font-bold text-[#16324F] tabular-nums">
                {formatCountdown(remaining)}
              </span>
            </>
          )}
        </p>

        {qrInfo?.token && (
          <div className="mt-3 flex w-full items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs">
            <span className="truncate font-mono text-slate-600">代记码：{qrInfo.token}</span>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => copyText(qrInfo.token, '代记码')}
                className="inline-flex items-center gap-1 font-semibold text-[#16324F] cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" />
                口令
              </button>
              <button
                type="button"
                onClick={() => copyText(webUrl, '代记链接')}
                className="font-semibold text-sky-600 cursor-pointer"
              >
                链接
              </button>
            </div>
          </div>
        )}

        <div className="mt-4 grid w-full grid-cols-2 gap-2.5">
          <Button variant="secondary" onClick={onClose}>
            后台等待
          </Button>
          <Button disabled={refreshing} onClick={onRefresh}>
            <RefreshCw className={refreshing ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
            刷新二维码
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
