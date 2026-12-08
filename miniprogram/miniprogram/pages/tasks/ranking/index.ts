import { getTaskDetail, getTaskRankings } from '../../../services/tasks';
import { TaskRankingsResponse } from '../../../types/task';
import { exportAndPreviewTaskExcel } from '../../../utils/download';

Page({
  data: {
    taskId: 0,
    isOwner: false,
    activeTab: 'completed',
    data: null as TaskRankingsResponse | null,
    loading: true,
    exporting: false,
  },

  onLoad(options: { taskId?: string }) {
    const taskId = Number(options.taskId || 0);
    if (!taskId) {
      wx.navigateBack();
      return;
    }
    this.setData({ taskId });
    this.loadRankings();
  },

  async onPullDownRefresh() {
    await this.loadRankings();
    wx.stopPullDownRefresh();
  },

  async loadRankings() {
    this.setData({ loading: true });
    try {
      const [detail, rankingRes] = await Promise.all([
        getTaskDetail(this.data.taskId),
        getTaskRankings(this.data.taskId),
      ]);
      this.setData({
        isOwner: detail.is_owner,
        data: rankingRes,
        loading: false,
      });
    } catch {
      this.setData({ loading: false });
    }
  },

  onTabChange(e: WechatMiniprogram.CustomEvent<{ value: string }>) {
    this.setData({ activeTab: e.detail.value });
  },

  onOpenSession(e: WechatMiniprogram.TouchEvent) {
    const sessionId = Number(e.currentTarget.dataset.sessionId);
    if (sessionId) {
      wx.navigateTo({ url: `/pages/scoring/result/index?sessionId=${sessionId}` });
    }
  },

  async onExportExcel() {
    if (this.data.exporting) return;
    this.setData({ exporting: true });
    try {
      await exportAndPreviewTaskExcel(this.data.taskId);
    } finally {
      this.setData({ exporting: false });
    }
  },
});
