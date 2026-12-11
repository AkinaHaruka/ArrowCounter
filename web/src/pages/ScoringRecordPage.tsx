import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRightLeft, Eye, QrCode, ShieldCheck, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { PROXY_POLL_INTERVAL_MS } from '@/config';
import { ProxyQRDialog } from '@/components/archery/ProxyQRDialog';
import { RingKeyboard } from '@/components/archery/RingKeyboard';
import { ScoreCard } from '@/components/archery/ScoreCard';
import { LoadingState, MobileFrame } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { getRingScore } from '@/lib/archery';
import {
  completeSession,
  getSessionDetail,
  refreshProxyQR,
  saveSessionScores,
  switchSessionMode,
  voidSession,
} from '@/services/scoring';
import type {
  ArrowRecord,
  EndRecord,
  ProxyQRInfo,
  RingLabel,
  ScoringSessionDetail,
} from '@/types';

function buildFullEndsMatrix(
  totalEnds: number,
  arrowsPerEnd: number,
  existing: EndRecord[],
  ringMap?: Record<string, number>
): EndRecord[] {
  const endLookup = new Map<number, EndRecord>();
  (existing || []).forEach((e) => endLookup.set(e.end_no, e));

  return Array.from({ length: totalEnds }, (_, idx) => {
    const endNo = idx + 1;
    const src = endLookup.get(endNo);
    const arrowLookup = new Map<number, ArrowRecord>();
    src?.arrows?.forEach((a) => arrowLookup.set(a.arrow_no, a));

    let endTotal = 0;
    const arrows: ArrowRecord[] = Array.from({ length: arrowsPerEnd }, (_, aIdx) => {
      const arrowNo = aIdx + 1;
      const exist = arrowLookup.get(arrowNo);
      if (exist?.label) {
        const score =
          typeof exist.score === 'number' ? exist.score : getRingScore(exist.label, ringMap);
        endTotal += score;
        return {
          arrow_no: arrowNo,
          label: exist.label,
          score,
          is_x: exist.label === 'X',
          is_miss: exist.label === 'M',
        };
      }
      return { arrow_no: arrowNo, label: '', score: 0, is_x: false, is_miss: false };
    });
    return { end_no: endNo, end_total: endTotal, arrows };
  });
}

function findNextEmptySlot(ends: EndRecord[]): { endNo: number; arrowNo: number } {
  for (const end of ends) {
    for (const arrow of end.arrows) {
      if (!arrow.label) return { endNo: end.end_no, arrowNo: arrow.arrow_no };
    }
  }
  const last = ends[ends.length - 1];
  return { endNo: last?.end_no || 1, arrowNo: last?.arrows.length || 1 };
}

export function ScoringRecordPage() {
  const { sessionId: rawId } = useParams();
  const sessionId = Number(rawId || 0);
  const navigate = useNavigate();

  const [session, setSession] = useState<ScoringSessionDetail | null>(null);
  const [endsData, setEndsData] = useState<EndRecord[]>([]);
  const [activeEndNo, setActiveEndNo] = useState(1);
  const [activeArrowNo, setActiveArrowNo] = useState(1);
  const [loading, setLoading] = useState(true);
  const [savingHint, setSavingHint] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [qrVisible, setQrVisible] = useState(false);
  const [qrInfo, setQrInfo] = useState<ProxyQRInfo | null>(null);
  const [qrRefreshing, setQrRefreshing] = useState(false);

  const [confirmCompleteOpen, setConfirmCompleteOpen] = useState(false);
  const [confirmVoidOpen, setConfirmVoidOpen] = useState(false);
  const [switchingMode, setSwitchingMode] = useState(false);

  const saveTimerRef = useRef<number | null>(null);
  const latestEndsRef = useRef<EndRecord[]>([]);
  const qrVisibleRef = useRef(false);
  qrVisibleRef.current = qrVisible;

  const handleRefreshQR = useCallback(
    async (openModal = true) => {
      if (!sessionId) return;
      setQrRefreshing(true);
      try {
        const info = await refreshProxyQR(sessionId);
        setQrInfo(info);
        if (openModal) setQrVisible(true);
      } finally {
        setQrRefreshing(false);
      }
    },
    [sessionId]
  );

  const handleSwitchMode = async (targetMode: 'self' | 'proxy') => {
    if (!session || switchingMode) return;
    const msg =
      targetMode === 'proxy'
        ? '确定将当前场次转为「他人扫码代记」吗？已录入的环数会保留，切换后需由他人扫码继续记分。'
        : '确定将当前场次转为「自己记分」吗？已录入的环数会保留，原代记关系将被解除。';
    if (!window.confirm(msg)) return;

    setSwitchingMode(true);
    try {
      const updated = await switchSessionMode(session.id, targetMode);
      setSession(updated);
      if (targetMode === 'proxy') {
        const qr = updated.proxy_qr || updated.active_proxy_qr || null;
        setQrInfo(qr);
        setQrVisible(true);
        toast.success('已转为他人代记，请出示二维码');
      } else {
        setQrVisible(false);
        setQrInfo(null);
        toast.success('已转为自己记分');
      }
    } finally {
      setSwitchingMode(false);
    }
  };

  const loadSession = useCallback(
    async (isInitial: boolean) => {
      if (!sessionId) return;
      if (isInitial) setLoading(true);
      try {
        const s = await getSessionDetail(sessionId, !isInitial);
        if (s.status === 'completed') {
          navigate(`/scoring/result/${s.id}`, { replace: true });
          return;
        }
        if (s.status === 'voided') {
          toast.info('该场次已作废');
          navigate('/', { replace: true });
          return;
        }

        const matrix = buildFullEndsMatrix(
          s.total_ends,
          s.arrows_per_end,
          s.ends_data || [],
          s.task_scoring_rule?.ring_values
        );
        setSession(s);
        setEndsData(matrix);
        latestEndsRef.current = matrix;

        if (isInitial) {
          const slot = findNextEmptySlot(matrix);
          setActiveEndNo(slot.endNo);
          setActiveArrowNo(slot.arrowNo);
        }

        if (s.status === 'waiting_scorer') {
          const existingQr = s.proxy_qr || s.active_proxy_qr;
          if (existingQr) {
            setQrInfo(existingQr);
            if (isInitial) setQrVisible(true);
          } else if (isInitial) {
            await handleRefreshQR(true);
          }
        } else if (qrVisibleRef.current) {
          setQrVisible(false);
          toast.success(`已由 ${s.scorer_name || '记分员'} 锁定代记`);
        }
      } finally {
        if (isInitial) setLoading(false);
      }
    },
    [sessionId, navigate, handleRefreshQR]
  );

  useEffect(() => {
    loadSession(true);
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [loadSession]);

  // Poll every 4s while waiting for scorer or spectating in proxy mode
  useEffect(() => {
    if (!session) return;
    const shouldPoll =
      session.status === 'waiting_scorer' ||
      (session.status === 'in_progress' && session.scoring_mode === 'proxy' && !session.can_edit);
    if (!shouldPoll) return;
    const id = window.setInterval(() => {
      loadSession(false);
    }, PROXY_POLL_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [session, loadSession]);

  const scheduleDraftSave = (nextEnds: EndRecord[]) => {
    latestEndsRef.current = nextEnds;
    setSavingHint('待同步...');
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(async () => {
      setSavingHint('同步中...');
      try {
        await saveSessionScores(sessionId, latestEndsRef.current, true);
        setSavingHint('已云端暂存');
      } catch {
        setSavingHint('暂存失败，稍后重试');
      }
    }, 600);
  };

  let liveTotalScore = 0;
  let filledArrows = 0;
  endsData.forEach((end) => {
    end.arrows.forEach((a) => {
      if (a.label) {
        filledArrows += 1;
        liveTotalScore += a.score;
      }
    });
  });
  const expectedArrows = session?.expected_arrows || 0;
  const canSubmit = expectedArrows > 0 && filledArrows === expectedArrows;
  const progressText = `已录 ${filledArrows}/${expectedArrows} 箭`;

  const handleKeyInput = (label: RingLabel) => {
    if (!session?.can_edit) return;
    const score = getRingScore(label, session.task_scoring_rule?.ring_values);
    const next = endsData.map((end) => {
      if (end.end_no !== activeEndNo) return end;
      const nextArrows = end.arrows.map((a) =>
        a.arrow_no === activeArrowNo
          ? {
              arrow_no: activeArrowNo,
              label,
              score,
              is_x: label === 'X',
              is_miss: label === 'M',
            }
          : a
      );
      return {
        ...end,
        end_total: nextArrows.reduce((sum, item) => sum + item.score, 0),
        arrows: nextArrows,
      };
    });

    let nextEnd = activeEndNo;
    let nextArrow = activeArrowNo;
    if (nextArrow < session.arrows_per_end) {
      nextArrow += 1;
    } else if (nextEnd < session.total_ends) {
      nextEnd += 1;
      nextArrow = 1;
    }

    setEndsData(next);
    setActiveEndNo(nextEnd);
    setActiveArrowNo(nextArrow);
    scheduleDraftSave(next);
  };

  const handleBackspace = () => {
    if (!session?.can_edit) return;
    let tEnd = activeEndNo;
    let tArrow = activeArrowNo;
    if (!endsData[tEnd - 1]?.arrows[tArrow - 1]?.label) {
      if (tArrow > 1) {
        tArrow -= 1;
      } else if (tEnd > 1) {
        tEnd -= 1;
        tArrow = session.arrows_per_end;
      }
    }

    const next = endsData.map((end) => {
      if (end.end_no !== tEnd) return end;
      const nextArrows = end.arrows.map((a) =>
        a.arrow_no === tArrow
          ? { arrow_no: tArrow, label: '' as const, score: 0, is_x: false, is_miss: false }
          : a
      );
      return {
        ...end,
        end_total: nextArrows.reduce((sum, item) => sum + item.score, 0),
        arrows: nextArrows,
      };
    });

    setEndsData(next);
    setActiveEndNo(tEnd);
    setActiveArrowNo(tArrow);
    scheduleDraftSave(next);
  };

  const handleConfirmComplete = async () => {
    if (submitting) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    setSubmitting(true);
    try {
      const done = await completeSession(sessionId, endsData);
      toast.success('成绩结算成功');
      setConfirmCompleteOpen(false);
      navigate(`/scoring/result/${done.id}`, { replace: true });
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmVoid = async () => {
    await voidSession(sessionId, '射手主动放弃未完成场次');
    toast.info('已放弃本场次');
    setConfirmVoidOpen(false);
    navigate('/', { replace: true });
  };

  if (loading || !session) {
    return (
      <MobileFrame>
        <LoadingState text="正在加载记分场次..." />
      </MobileFrame>
    );
  }

  return (
    <MobileFrame className="h-dvh overflow-hidden">
      {/* 紧凑暗蓝吸顶实时记分栏 */}
      <header className="shrink-0 bg-[#16324F] px-3.5 pt-3 pb-3.5 text-white shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-white/10 cursor-pointer"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                {session.is_exam ? (
                  <Badge variant="dangerSolid" className="px-2 py-0 text-[10px]">
                    考试
                  </Badge>
                ) : session.task_id ? (
                  <Badge variant="goldSolid" className="px-2 py-0 text-[10px]">
                    任务
                  </Badge>
                ) : (
                  <Badge className="bg-white/15 px-2 py-0 text-[10px] text-white">自由</Badge>
                )}
                <h1 className="truncate text-sm font-bold">
                  {session.task_title || `${session.distance}米自由练习`}
                </h1>
              </div>
              <p className="mt-0.5 truncate text-[11px] text-white/75">
                射手：{session.archer_name} · 记分员：{session.scorer_name || '待扫码'}
              </p>
            </div>
          </div>

          <div className="shrink-0 text-right tabular-nums">
            <div className="text-3xl font-extrabold leading-none text-amber-400">
              {liveTotalScore}
            </div>
            <div className="mt-0.5 text-[11px] text-white/70">
              {session.distance}m · {filledArrows}/{expectedArrows}
            </div>
          </div>
        </div>
      </header>

      {/* 待扫码 / 实时观赛状态提示 */}
      {session.status === 'waiting_scorer' && (
        <div className="mx-3.5 mt-3 flex shrink-0 items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-3.5 py-2.5">
          <div className="min-w-0">
            <p className="flex items-center gap-1 text-xs font-bold text-amber-950">
              <ShieldCheck className="h-4 w-4 text-amber-600" />
              等待他人扫码锁定记分员
            </p>
            <p className="mt-0.5 text-[11px] text-amber-800">对方扫码后将自动进入实时同步</p>
          </div>
          <Button size="sm" onClick={() => (qrInfo ? setQrVisible(true) : handleRefreshQR(true))}>
            <QrCode className="h-3.5 w-3.5" />
            出示二维码
          </Button>
        </div>
      )}

      {session.status === 'in_progress' && session.scoring_mode === 'proxy' && !session.can_edit && (
        <div className="mx-3.5 mt-3 flex shrink-0 items-center gap-2.5 rounded-2xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-sky-900">
          <Eye className="h-4 w-4 shrink-0 text-sky-600" />
          <div className="text-xs">
            <p className="font-bold">实时观赛模式（只读）</p>
            <p className="text-[11px] text-sky-700">
              记分员 {session.scorer_name} 正在为您录入环数，每 4 秒自动同步
            </p>
          </div>
        </div>
      )}

      {/* 状态、切换模式与放弃工具栏 */}
      <div className="flex shrink-0 items-center justify-between gap-2 px-4 py-2 text-xs">
        <span className="truncate text-slate-500">
          {session.can_edit
            ? savingHint || '点击记分卡任意徽章可回改'
            : '等待记分员完成所有箭数并结算'}
        </span>
        <div className="flex shrink-0 items-center gap-3">
          {session.can_switch_to_proxy && (
            <button
              type="button"
              disabled={switchingMode}
              onClick={() => handleSwitchMode('proxy')}
              className="inline-flex items-center gap-1 font-semibold text-[#16324F] cursor-pointer disabled:opacity-50"
            >
              <ArrowRightLeft className="h-3.5 w-3.5" />
              转为代记
            </button>
          )}
          {session.can_switch_to_self && (
            <button
              type="button"
              disabled={switchingMode}
              onClick={() => handleSwitchMode('self')}
              className="inline-flex items-center gap-1 font-semibold text-[#16324F] cursor-pointer disabled:opacity-50"
            >
              <ArrowRightLeft className="h-3.5 w-3.5" />
              改为自记
            </button>
          )}
          {session.can_void && (
            <button
              type="button"
              onClick={() => setConfirmVoidOpen(true)}
              className="inline-flex items-center gap-1 font-semibold text-rose-600 cursor-pointer"
            >
              <XCircle className="h-3.5 w-3.5" />
              放弃本场
            </button>
          )}
        </div>
      </div>

      {/* 可滚动记分卡区域 */}
      <div className="flex-1 overflow-y-auto px-3.5 pb-4">
        <ScoreCard
          endsData={endsData}
          totalEnds={session.total_ends}
          arrowsPerEnd={session.arrows_per_end}
          activeEndNo={activeEndNo}
          activeArrowNo={activeArrowNo}
          readonly={!session.can_edit}
          onSelectCell={(endNo, arrowNo) => {
            setActiveEndNo(endNo);
            setActiveArrowNo(arrowNo);
          }}
        />
      </div>

      {/* 固定底部靶面配色大按钮键盘 */}
      {session.can_edit && (
        <div className="shrink-0">
          <RingKeyboard
            allowXRing={session.allow_x_ring}
            canSubmit={canSubmit}
            submitting={submitting}
            progressText={progressText}
            onInput={handleKeyInput}
            onBackspace={handleBackspace}
            onSubmit={() => {
              if (!canSubmit) {
                toast.warning(`请先录满全部 ${expectedArrows} 箭后再结算`);
                return;
              }
              setConfirmCompleteOpen(true);
            }}
          />
        </div>
      )}

      {/* Web 链接代记二维码弹窗 */}
      <ProxyQRDialog
        open={qrVisible}
        qrInfo={qrInfo}
        isExam={session.is_exam}
        refreshing={qrRefreshing}
        onRefresh={() => handleRefreshQR(true)}
        onClose={() => setQrVisible(false)}
      />

      {/* 结算二次确认弹窗 */}
      <Dialog
        open={confirmCompleteOpen}
        onClose={() => setConfirmCompleteOpen(false)}
        title="确认提交并结算？"
      >
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-slate-600">
            射手 <strong className="text-slate-900">{session.archer_name}</strong> 本场总环数{' '}
            <strong className="text-[#16324F] tabular-nums">{liveTotalScore} 环</strong>
            。提交结算后将锁定成绩并计算均环、方差与排名，不可再修改。
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            <Button variant="secondary" onClick={() => setConfirmCompleteOpen(false)}>
              再检查一下
            </Button>
            <Button disabled={submitting} onClick={handleConfirmComplete}>
              {submitting ? '结算中...' : '确认结算'}
            </Button>
          </div>
        </div>
      </Dialog>

      {/* 放弃场次确认弹窗 */}
      <Dialog
        open={confirmVoidOpen}
        onClose={() => setConfirmVoidOpen(false)}
        title="放弃当前场次？"
      >
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-slate-600">
            放弃后该未完成场次将被标记为作废，不计入历史统计与任务提交次数。
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            <Button variant="secondary" onClick={() => setConfirmVoidOpen(false)}>
              取消
            </Button>
            <Button variant="destructive" onClick={handleConfirmVoid}>
              确认放弃
            </Button>
          </div>
        </div>
      </Dialog>
    </MobileFrame>
  );
}
