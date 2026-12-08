import { deleteSession, listSessions } from '../../services/scoring';
import { getMyStats } from '../../services/stats';
import { ScoringSessionBrief, UserStatsResponse } from '../../types/scoring';
import { formatDateTime } from '../../utils/format';

interface SessionRow extends ScoringSessionBrief {
  timeText: string;
}

Page({
  data: {
    scope: 'archer' as 'archer' | 'scorer',
    stats: null as UserStatsResponse | null,
    sessions: [] as SessionRow[],
    page: 1,
    hasMore: false,
    loading: true,
  },

  async onShow() {
    await this.loadInitial();
  },

  async onPullDownRefresh() {
    await this.loadInitial();
    wx.stopPullDownRefresh();
  },

  async onReachBottom() {
    if (this.data.hasMore && !this.data.loading) {
      await this.loadPage(this.data.page + 1);
    }
  },

  async loadInitial() {
    this.setData({ loading: true, page: 1 });
    try {
      const [stats, listRes] = await Promise.all([
        getMyStats({ days: 60 }).catch(() => null),
        listSessions({ scope: this.data.scope, page: 1, page_size: 15 }),
      ]);
      const rows = (listRes.results || []).map((s) => ({
        ...s,
        timeText: formatDateTime(s.completed_at || s.created_at),
      }));
      this.setData({
        stats,
        sessions: rows,
        hasMore: Boolean(listRes.next),
        loading: false,
      });
    } catch {
      this.setData({ loading: false });
    }
  },

  async loadPage(nextPage: number) {
    this.setData({ loading: true });
    try {
      const listRes = await listSessions({
        scope: this.data.scope,
        page: nextPage,
        page_size: 15,
      });
      const moreRows = (listRes.results || []).map((s) => ({
        ...s,
        timeText: formatDateTime(s.completed_at || s.created_at),
      }));
      this.setData({
        sessions: [...this.data.sessions, ...moreRows],
        page: nextPage,
        hasMore: Boolean(listRes.next),
        loading: false,
      });
    } catch {
      this.setData({ loading: false });
    }
  },

  onTabChange(e: WechatMiniprogram.CustomEvent<{ value: 'archer' | 'scorer' }>) {
    this.setData({ scope: e.detail.value }, () => {
      this.loadInitial();
    });
  },

  onOpenSession(e: WechatMiniprogram.TouchEvent) {
    const id = Number(e.currentTarget.dataset.id);
    const status = e.currentTarget.dataset.status as string;
    if (!id) return;
    if (status === 'completed' || status === 'voided') {
      wx.navigateTo({ url: `/pages/scoring/result/index?sessionId=${id}` });
    } else {
      wx.navigateTo({ url: `/pages/scoring/record/index?sessionId=${id}` });
    }
  },

  onDeleteSession(e: WechatMiniprogram.TouchEvent) {
    const id = Number(e.currentTarget.dataset.id);
    if (!id) return;
    wx.showModal({
      title: '删除自由训练记录？',
      content: '删除后该场次的每箭环数与统计数据将永久清除，无法恢复。',
      confirmText: '确认删除',
      confirmColor: '#DC2626',
      success: async (res) => {
        if (!res.confirm) return;
        await deleteSession(id);
        wx.showToast({ title: '已删除记录', icon: 'success' });
        await this.loadInitial();
      },
    });
  },
});
