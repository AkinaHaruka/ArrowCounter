import { createSession } from '../../../services/scoring';
import { deleteTask, getTaskDetail, updateTask } from '../../../services/tasks';
import { ScoringMode } from '../../../types/scoring';
import { ArcheryTaskDetail } from '../../../types/task';
import { exportAndPreviewTaskExcel } from '../../../utils/download';

Page({
  data: {
    taskId: 0,
    task: null as ArcheryTaskDetail | null,
    loading: true,
    starting: false,
    exporting: false,
  },

  onLoad(options: { taskId?: string }) {
    const taskId = Number(options.taskId || 0);
    if (!taskId) {
      wx.navigateBack();
      return;
    }
    this.setData({ taskId });
  },

  async onShow() {
    if (this.data.taskId) {
      await this.loadDetail();
    }
  },

  async onPullDownRefresh() {
    await this.loadDetail();
    wx.stopPullDownRefresh();
  },

  async loadDetail() {
    this.setData({ loading: true });
    try {
      const task = await getTaskDetail(this.data.taskId);
      this.setData({ task, loading: false });
      wx.setNavigationBarTitle({ title: task.is_exam ? '考试详情' : '任务详情' });
    } catch {
      this.setData({ loading: false });
    }
  },

  onStartTask() {
    const task = this.data.task;
    if (!task || this.data.starting) return;

    if (task.active_session_id) {
      wx.navigateTo({ url: `/pages/scoring/record/index?sessionId=${task.active_session_id}` });
      return;
    }

    // 考试模式或要求代记的任务，强制走 proxy 扫码代记
    if (task.is_exam || task.require_proxy_scorer) {
      this.launchSession('proxy');
      return;
    }

    wx.showActionSheet({
      itemList: ['自己记录环数', '生成二维码请他人代记'],
      success: (res) => {
        const mode: ScoringMode = res.tapIndex === 1 ? 'proxy' : 'self';
        this.launchSession(mode);
      },
    });
  },

  async launchSession(mode: ScoringMode) {
    this.setData({ starting: true });
    try {
      const session = await createSession({
        task_id: this.data.taskId,
        scoring_mode: mode,
      });
      wx.navigateTo({ url: `/pages/scoring/record/index?sessionId=${session.id}` });
    } finally {
      this.setData({ starting: false });
    }
  },

  onOpenRanking() {
    wx.navigateTo({ url: `/pages/tasks/ranking/index?taskId=${this.data.taskId}` });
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

  onToggleTaskStatus() {
    const task = this.data.task;
    if (!task || !task.is_owner) return;
    const nextStatus = task.status === 'published' ? 'closed' : 'published';
    const label = nextStatus === 'closed' ? '关闭该任务（停止学生继续提交）' : '重新开放该任务';
    wx.showModal({
      title: '变更任务状态',
      content: `确定要${label}吗？`,
      success: async (res) => {
        if (!res.confirm) return;
        const updated = await updateTask(task.id, { status: nextStatus });
        this.setData({ task: updated });
        wx.showToast({ title: '状态已更新', icon: 'success' });
      },
    });
  },

  onDeleteTask() {
    const task = this.data.task;
    if (!task || !task.is_owner) return;
    wx.showModal({
      title: '危险操作：删除任务？',
      content: `确定永久删除「${task.title}」吗？该任务下所有学生已提交的 ${task.completed_student_count} 份成绩记录及进行中场次将一并永久删除，不可恢复！`,
      confirmText: '确认删除',
      confirmColor: '#DC2626',
      success: async (res) => {
        if (!res.confirm) return;
        await deleteTask(task.id);
        wx.showToast({ title: '任务及关联记录已删除', icon: 'success' });
        setTimeout(() => {
          wx.navigateBack({
            fail: () => wx.switchTab({ url: '/pages/classes/list/index' }),
          });
        }, 500);
      },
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
});
