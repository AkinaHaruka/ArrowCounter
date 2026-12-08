import { IAppOption } from '../../app';
import { bindScorerByToken } from '../../services/scoring';
import { getMyStats } from '../../services/stats';
import { listTasks } from '../../services/tasks';
import { UserStatsResponse } from '../../types/scoring';
import { ArcheryTask } from '../../types/task';
import { UserProfile } from '../../types/user';

const app = getApp<IAppOption>();

Page({
  data: {
    user: null as UserProfile | null,
    stats: null as UserStatsResponse | null,
    tasks: [] as ArcheryTask[],
    loading: true,
  },

  async onShow() {
    await this.loadHomeData();
  },

  async onPullDownRefresh() {
    await this.loadHomeData();
    wx.stopPullDownRefresh();
  },

  async loadHomeData() {
    this.setData({ loading: true });
    try {
      const user = await app.refreshUser();
      const [stats, tasks] = await Promise.all([
        getMyStats({ days: 30 }).catch(() => null),
        listTasks({ status: 'published' }).catch(() => []),
      ]);
      this.setData({
        user,
        stats,
        tasks: tasks.slice(0, 6),
        loading: false,
      });
    } catch {
      this.setData({ loading: false });
    }
  },

  onGoFreeScoring() {
    wx.navigateTo({ url: '/pages/scoring/setup/index' });
  },

  onScanProxyQR() {
    wx.scanCode({
      onlyFromCamera: false,
      scanType: ['qrCode'],
      success: async (res) => {
        const raw = (res.result || '').trim();
        if (!raw) {
          wx.showToast({ title: '未识别到有效二维码', icon: 'none' });
          return;
        }
        await this.handleBindProxyToken(raw);
      },
      fail: (err) => {
        if (err.errMsg && !err.errMsg.includes('cancel')) {
          wx.showToast({ title: '扫码失败，可尝试输入口令', icon: 'none' });
        }
      },
    });
  },

  onInputProxyToken() {
    wx.showModal({
      title: '输入代记口令',
      editable: true,
      placeholderText: '请粘贴或输入射手展示的代记口令',
      confirmText: '锁定记分',
      success: async (res) => {
        if (res.confirm && res.content && res.content.trim()) {
          await this.handleBindProxyToken(res.content.trim());
        }
      },
    });
  },

  async handleBindProxyToken(tokenOrPayload: string) {
    wx.showLoading({ title: '正在锁定记分员...', mask: true });
    try {
      const session = await bindScorerByToken(tokenOrPayload);
      wx.hideLoading();
      wx.showToast({ title: `已锁定为 ${session.archer_name} 记分`, icon: 'success' });
      setTimeout(() => {
        wx.navigateTo({ url: `/pages/scoring/record/index?sessionId=${session.id}` });
      }, 350);
    } catch {
      wx.hideLoading();
    }
  },

  onGoJoinOrCreateClass() {
    const user = this.data.user;
    if (user && user.role === 'teacher') {
      wx.navigateTo({ url: '/pages/classes/create/index' });
    } else {
      wx.navigateTo({ url: '/pages/classes/join/index' });
    }
  },

  onTapTask(e: WechatMiniprogram.TouchEvent) {
    const taskId = e.currentTarget.dataset.id;
    if (taskId) {
      wx.navigateTo({ url: `/pages/tasks/detail/index?taskId=${taskId}` });
    }
  },

  onGoClassesTab() {
    wx.switchTab({ url: '/pages/classes/list/index' });
  },

  onGoHistoryTab() {
    wx.switchTab({ url: '/pages/history/index' });
  },

  onGoProfileTab() {
    wx.switchTab({ url: '/pages/profile/index' });
  },
});
