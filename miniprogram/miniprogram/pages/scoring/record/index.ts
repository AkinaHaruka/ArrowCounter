import { PROXY_POLL_INTERVAL_MS } from '../../../config';
import {
  completeSession,
  getSessionDetail,
  refreshProxyQR,
  saveSessionScores,
  voidSession,
} from '../../../services/scoring';
import {
  ArrowRecord,
  EndRecord,
  ProxyQRInfo,
  RingLabel,
  ScoringSessionDetail,
} from '../../../types/scoring';
import { getRingScore } from '../../../utils/format';

function buildFullEndsMatrix(
  totalEnds: number,
  arrowsPerEnd: number,
  existing: EndRecord[],
  ringMap?: Record<string, number>
): EndRecord[] {
  const endLookup = new Map<number, EndRecord>();
  (existing || []).forEach((e) => endLookup.set(e.end_no, e));

  const matrix: EndRecord[] = [];
  for (let endNo = 1; endNo <= totalEnds; endNo++) {
    const src = endLookup.get(endNo);
    const arrowLookup = new Map<number, ArrowRecord>();
    if (src && Array.isArray(src.arrows)) {
      src.arrows.forEach((a) => arrowLookup.set(a.arrow_no, a));
    }

    const arrows: ArrowRecord[] = [];
    let endTotal = 0;
    for (let arrowNo = 1; arrowNo <= arrowsPerEnd; arrowNo++) {
      const existingArrow = arrowLookup.get(arrowNo);
      if (existingArrow && existingArrow.label) {
        const score =
          typeof existingArrow.score === 'number'
            ? existingArrow.score
            : getRingScore(existingArrow.label, ringMap);
        arrows.push({
          arrow_no: arrowNo,
          label: existingArrow.label,
          score,
          is_x: existingArrow.label === 'X',
          is_miss: existingArrow.label === 'M',
        });
        endTotal += score;
      } else {
        arrows.push({
          arrow_no: arrowNo,
          label: '',
          score: 0,
          is_x: false,
          is_miss: false,
        });
      }
    }
    matrix.push({ end_no: endNo, end_total: endTotal, arrows });
  }
  return matrix;
}

function findNextEmptySlot(ends: EndRecord[]): { endNo: number; arrowNo: number } {
  for (const end of ends) {
    for (const arrow of end.arrows) {
      if (!arrow.label) {
        return { endNo: end.end_no, arrowNo: arrow.arrow_no };
      }
    }
  }
  const lastEnd = ends[ends.length - 1];
  return {
    endNo: lastEnd ? lastEnd.end_no : 1,
    arrowNo: lastEnd && lastEnd.arrows.length ? lastEnd.arrows.length : 1,
  };
}

Page({
  data: {
    sessionId: 0,
    session: null as ScoringSessionDetail | null,
    endsData: [] as EndRecord[],
    activeEndNo: 1,
    activeArrowNo: 1,
    liveTotalScore: 0,
    filledArrows: 0,
    expectedArrows: 0,
    canSubmit: false,
    progressText: '',
    loading: true,
    savingHint: '',
    submitting: false,
    // Proxy QR modal state
    qrVisible: false,
    qrInfo: null as ProxyQRInfo | null,
    qrRefreshing: false,
  },

  _pollTimer: 0 as number,
  _saveDebounceTimer: 0 as number,
  _dirty: false,

  onLoad(options: { sessionId?: string }) {
    const sessionId = Number(options.sessionId || 0);
    if (!sessionId) {
      wx.showToast({ title: '缺少场次 ID', icon: 'none' });
      wx.navigateBack();
      return;
    }
    this.setData({ sessionId });
    this.loadSession(true);
  },

  onShow() {
    if (this.data.sessionId && !this.data.loading) {
      this.syncPollingState();
    }
  },

  onHide() {
    this.stopPolling();
    if (this._dirty && this.data.session?.can_edit) {
      this.flushDraftSave();
    }
  },

  onUnload() {
    this.stopPolling();
    if (this._saveDebounceTimer) {
      clearTimeout(this._saveDebounceTimer);
      this._saveDebounceTimer = 0;
    }
  },

  stopPolling() {
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = 0;
    }
  },

  syncPollingState() {
    this.stopPolling();
    const s = this.data.session;
    if (!s) return;
    // 待扫码锁定或射手观赛只读态时，开启每 4 秒轻量轮询
    const shouldPoll =
      s.status === 'waiting_scorer' ||
      (s.status === 'in_progress' && s.scoring_mode === 'proxy' && !s.can_edit);

    if (shouldPoll) {
      this._pollTimer = setInterval(() => {
        this.loadSession(false);
      }, PROXY_POLL_INTERVAL_MS) as unknown as number;
    }
  },

  async loadSession(isInitial: boolean) {
    if (isInitial) {
      this.setData({ loading: true });
    }
    try {
      const session = await getSessionDetail(this.data.sessionId, isInitial);

      if (session.status === 'completed') {
        this.stopPolling();
        wx.redirectTo({ url: `/pages/scoring/result/index?sessionId=${session.id}` });
        return;
      }

      if (session.status === 'voided') {
        this.stopPolling();
        wx.showToast({ title: '该场次已作废', icon: 'none' });
        setTimeout(() => wx.navigateBack(), 800);
        return;
      }

      const ringMap = session.task_scoring_rule?.ring_values;
      const endsData = buildFullEndsMatrix(
        session.total_ends,
        session.arrows_per_end,
        session.ends_data || [],
        ringMap
      );
      const summary = this.computeLocalProgress(endsData, session.expected_arrows);

      const updates: Record<string, unknown> = {
        session,
        endsData,
        loading: false,
        ...summary,
      };

      if (isInitial) {
        const nextSlot = findNextEmptySlot(endsData);
        updates.activeEndNo = nextSlot.endNo;
        updates.activeArrowNo = nextSlot.arrowNo;
      }

      // 处于待扫码状态时，自动拉起或展示二维码弹窗
      if (session.status === 'waiting_scorer') {
        const qr = session.proxy_qr || session.active_proxy_qr || this.data.qrInfo;
        if (qr) {
          updates.qrInfo = qr;
          if (isInitial) updates.qrVisible = true;
        } else if (isInitial) {
          this.setData(updates);
          await this.onRefreshQR(true);
          this.syncPollingState();
          return;
        }
      } else if (this.data.qrVisible) {
        updates.qrVisible = false;
        wx.showToast({
          title: `已由 ${session.scorer_name || '记分员'} 锁定代记`,
          icon: 'success',
        });
      }

      this.setData(updates);
      this.syncPollingState();
    } catch {
      if (isInitial) {
        this.setData({ loading: false });
      }
    }
  },

  computeLocalProgress(endsData: EndRecord[], expectedArrows: number) {
    let liveTotalScore = 0;
    let filledArrows = 0;
    endsData.forEach((end) => {
      let endSum = 0;
      end.arrows.forEach((a) => {
        if (a.label) {
          filledArrows += 1;
          endSum += a.score;
        }
      });
      end.end_total = endSum;
      liveTotalScore += endSum;
    });
    const canSubmit = expectedArrows > 0 && filledArrows === expectedArrows;
    const progressText = `已录 ${filledArrows}/${expectedArrows} 箭`;
    return { liveTotalScore, filledArrows, expectedArrows, canSubmit, progressText };
  },

  onSelectCell(e: WechatMiniprogram.CustomEvent<{ endNo: number; arrowNo: number }>) {
    if (!this.data.session?.can_edit) return;
    this.setData({
      activeEndNo: e.detail.endNo,
      activeArrowNo: e.detail.arrowNo,
    });
  },

  onKeyboardInput(e: WechatMiniprogram.CustomEvent<{ label: RingLabel }>) {
    const session = this.data.session;
    if (!session || !session.can_edit) return;

    const label = e.detail.label;
    const ringMap = session.task_scoring_rule?.ring_values;
    const score = getRingScore(label, ringMap);

    const endsData = this.data.endsData.map((end) => ({
      ...end,
      arrows: end.arrows.map((a) => ({ ...a })),
    }));

    const endIdx = this.data.activeEndNo - 1;
    const arrowIdx = this.data.activeArrowNo - 1;
    if (!endsData[endIdx] || !endsData[endIdx].arrows[arrowIdx]) return;

    endsData[endIdx].arrows[arrowIdx] = {
      arrow_no: this.data.activeArrowNo,
      label,
      score,
      is_x: label === 'X',
      is_miss: label === 'M',
    };

    // 自动推进游标至下一箭 / 下一组
    let nextEndNo = this.data.activeEndNo;
    let nextArrowNo = this.data.activeArrowNo;
    if (nextArrowNo < session.arrows_per_end) {
      nextArrowNo += 1;
    } else if (nextEndNo < session.total_ends) {
      nextEndNo += 1;
      nextArrowNo = 1;
    }

    const summary = this.computeLocalProgress(endsData, session.expected_arrows);
    this.setData({
      endsData,
      activeEndNo: nextEndNo,
      activeArrowNo: nextArrowNo,
      ...summary,
    });

    this.scheduleDraftSave();
  },

  onKeyboardBackspace() {
    const session = this.data.session;
    if (!session || !session.can_edit) return;

    const endsData = this.data.endsData.map((end) => ({
      ...end,
      arrows: end.arrows.map((a) => ({ ...a })),
    }));

    let targetEnd = this.data.activeEndNo;
    let targetArrow = this.data.activeArrowNo;

    // 若当前格为空，则回退一格删除上一箭
    if (!endsData[targetEnd - 1]?.arrows[targetArrow - 1]?.label) {
      if (targetArrow > 1) {
        targetArrow -= 1;
      } else if (targetEnd > 1) {
        targetEnd -= 1;
        targetArrow = session.arrows_per_end;
      }
    }

    if (endsData[targetEnd - 1]?.arrows[targetArrow - 1]) {
      endsData[targetEnd - 1].arrows[targetArrow - 1] = {
        arrow_no: targetArrow,
        label: '',
        score: 0,
        is_x: false,
        is_miss: false,
      };
    }

    const summary = this.computeLocalProgress(endsData, session.expected_arrows);
    this.setData({
      endsData,
      activeEndNo: targetEnd,
      activeArrowNo: targetArrow,
      ...summary,
    });

    this.scheduleDraftSave();
  },

  scheduleDraftSave() {
    this._dirty = true;
    this.setData({ savingHint: '待同步...' });
    if (this._saveDebounceTimer) {
      clearTimeout(this._saveDebounceTimer);
    }
    this._saveDebounceTimer = setTimeout(() => {
      this.flushDraftSave();
    }, 650) as unknown as number;
  },

  async flushDraftSave() {
    if (!this._dirty || !this.data.session?.can_edit) return;
    this._dirty = false;
    this.setData({ savingHint: '同步中...' });
    try {
      await saveSessionScores(this.data.sessionId, this.data.endsData, false);
      this.setData({ savingHint: '已云端暂存' });
    } catch {
      this._dirty = true;
      this.setData({ savingHint: '暂存失败，稍后重试' });
    }
  },

  onTapSubmit() {
    if (!this.data.canSubmit) {
      wx.showToast({
        title: `请先录满全部 ${this.data.expectedArrows} 箭再结算`,
        icon: 'none',
      });
      return;
    }

    const session = this.data.session;
    wx.showModal({
      title: '确认提交并结算？',
      content: `射手：${session?.archer_name || ''}，当前总环数 ${this.data.liveTotalScore} 环。提交后成绩将锁定并计算方差与排名，不可再修改。`,
      confirmText: '确认结算',
      confirmColor: '#16324F',
      success: async (res) => {
        if (!res.confirm) return;
        await this.executeComplete();
      },
    });
  },

  async executeComplete() {
    if (this.data.submitting) return;
    this.setData({ submitting: true });
    if (this._saveDebounceTimer) {
      clearTimeout(this._saveDebounceTimer);
      this._saveDebounceTimer = 0;
    }
    try {
      const completed = await completeSession(this.data.sessionId, this.data.endsData);
      this._dirty = false;
      wx.showToast({ title: '结算成功', icon: 'success' });
      setTimeout(() => {
        wx.redirectTo({ url: `/pages/scoring/result/index?sessionId=${completed.id}` });
      }, 300);
    } finally {
      this.setData({ submitting: false });
    }
  },

  onOpenQRDialog() {
    if (!this.data.qrInfo) {
      this.onRefreshQR(true);
    } else {
      this.setData({ qrVisible: true });
    }
  },

  onCloseQRDialog() {
    this.setData({ qrVisible: false });
  },

  async onRefreshQR(openModal = true) {
    if (this.data.qrRefreshing) return;
    this.setData({ qrRefreshing: true });
    try {
      const qrInfo = await refreshProxyQR(this.data.sessionId);
      this.setData({
        qrInfo,
        qrVisible: openModal ? true : this.data.qrVisible,
      });
    } finally {
      this.setData({ qrRefreshing: false });
    }
  },

  onVoidSession() {
    wx.showModal({
      title: '放弃当前场次？',
      content: '放弃后本场记录将标记为作废，不计入历史统计与任务提交次数。',
      confirmText: '确认放弃',
      confirmColor: '#DC2626',
      success: async (res) => {
        if (!res.confirm) return;
        await voidSession(this.data.sessionId, '射手主动放弃未完成场次');
        wx.showToast({ title: '已放弃本场次', icon: 'none' });
        setTimeout(() => wx.navigateBack(), 500);
      },
    });
  },
});
