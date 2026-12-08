import {
  getClassDetail,
  getClassRankings,
  listClassMembers,
  refreshClassInviteCode,
  removeClassMember,
} from '../../../services/classes';
import { listTasks } from '../../../services/tasks';
import { ArcheryClass, ClassMember, ClassRankingsResponse } from '../../../types/class';
import { ArcheryTask } from '../../../types/task';

Page({
  data: {
    classId: 0,
    cls: null as ArcheryClass | null,
    activeTab: 'tasks',
    tasks: [] as ArcheryTask[],
    members: [] as ClassMember[],
    rankingsData: null as ClassRankingsResponse | null,
    loading: true,
  },

  onLoad(options: { classId?: string }) {
    const classId = Number(options.classId || 0);
    if (!classId) {
      wx.navigateBack();
      return;
    }
    this.setData({ classId });
  },

  async onShow() {
    if (this.data.classId) {
      await this.loadAll();
    }
  },

  async onPullDownRefresh() {
    await this.loadAll();
    wx.stopPullDownRefresh();
  },

  async loadAll() {
    this.setData({ loading: true });
    try {
      const [cls, tasks, membersRes, rankingsData] = await Promise.all([
        getClassDetail(this.data.classId),
        listTasks({ class_id: this.data.classId }),
        listClassMembers(this.data.classId),
        getClassRankings(this.data.classId),
      ]);
      this.setData({
        cls,
        tasks,
        members: membersRes.results || [],
        rankingsData,
        loading: false,
      });
      wx.setNavigationBarTitle({ title: cls.name });
    } catch {
      this.setData({ loading: false });
    }
  },

  onTabChange(e: WechatMiniprogram.CustomEvent<{ value: string }>) {
    this.setData({ activeTab: e.detail.value });
  },

  onCopyInviteCode() {
    const code = this.data.cls?.invite_code;
    if (!code) return;
    wx.setClipboardData({
      data: code,
      success: () => wx.showToast({ title: `邀请码 ${code} 已复制`, icon: 'success' }),
    });
  },

  onRefreshInviteCode() {
    if (!this.data.cls?.is_owner) return;
    wx.showModal({
      title: '重置邀请码？',
      content: '重置后旧邀请码立即失效，已入班学生不受影响。',
      success: async (res) => {
        if (!res.confirm) return;
        const updated = await refreshClassInviteCode(this.data.classId);
        this.setData({ 'cls.invite_code': updated.invite_code });
        wx.showToast({ title: `新邀请码：${updated.invite_code}`, icon: 'none' });
      },
    });
  },

  onPublishTask() {
    wx.navigateTo({ url: `/pages/tasks/create/index?classId=${this.data.classId}` });
  },

  onOpenTask(e: WechatMiniprogram.TouchEvent) {
    const taskId = e.currentTarget.dataset.id;
    if (taskId) {
      wx.navigateTo({ url: `/pages/tasks/detail/index?taskId=${taskId}` });
    }
  },

  onRemoveMember(e: WechatMiniprogram.TouchEvent) {
    if (!this.data.cls?.is_owner) return;
    const studentId = Number(e.currentTarget.dataset.id);
    const name = e.currentTarget.dataset.name as string;
    wx.showModal({
      title: '移出学生？',
      content: `确定将「${name}」移出该班级吗？（其历史成绩记录将予以保留）`,
      confirmColor: '#DC2626',
      success: async (res) => {
        if (!res.confirm) return;
        await removeClassMember(this.data.classId, studentId);
        wx.showToast({ title: '已移出班级', icon: 'success' });
        this.loadAll();
      },
    });
  },
});
