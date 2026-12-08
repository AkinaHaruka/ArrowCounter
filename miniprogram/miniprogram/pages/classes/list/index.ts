import { IAppOption } from '../../../app';
import { listClasses } from '../../../services/classes';
import { ArcheryClass } from '../../../types/class';
import { UserProfile } from '../../../types/user';

const app = getApp<IAppOption>();

Page({
  data: {
    user: null as UserProfile | null,
    classes: [] as ArcheryClass[],
    loading: true,
  },

  async onShow() {
    await this.loadData();
  },

  async onPullDownRefresh() {
    await this.loadData();
    wx.stopPullDownRefresh();
  },

  async loadData() {
    this.setData({ loading: true });
    try {
      const user = await app.refreshUser();
      const classes = await listClasses(true);
      this.setData({ user, classes, loading: false });
    } catch {
      this.setData({ loading: false });
    }
  },

  onCreateClass() {
    wx.navigateTo({ url: '/pages/classes/create/index' });
  },

  onJoinClass() {
    wx.navigateTo({ url: '/pages/classes/join/index' });
  },

  onOpenClass(e: WechatMiniprogram.TouchEvent) {
    const classId = e.currentTarget.dataset.id;
    if (classId) {
      wx.navigateTo({ url: `/pages/classes/detail/index?classId=${classId}` });
    }
  },

  onCopyInviteCode(e: WechatMiniprogram.TouchEvent) {
    const code = e.currentTarget.dataset.code as string;
    if (!code) return;
    wx.setClipboardData({
      data: code,
      success: () => wx.showToast({ title: `邀请码 ${code} 已复制`, icon: 'success' }),
    });
  },
});
