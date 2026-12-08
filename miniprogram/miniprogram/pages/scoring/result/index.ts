import { deleteSession, getSessionDetail, voidSession } from '../../../services/scoring';
import { ScoringSessionDetail } from '../../../types/scoring';
import { formatDateTime } from '../../../utils/format';

Page({
  data: {
    sessionId: 0,
    session: null as ScoringSessionDetail | null,
    expectedMaxScore: 0,
    completedAtText: '',
    loading: true,
  },

  onLoad(options: { sessionId?: string }) {
    const sessionId = Number(options.sessionId || 0);
    if (!sessionId) {
      wx.navigateBack();
      return;
    }
    this.setData({ sessionId });
    this.loadDetail();
  },

  async loadDetail() {
    this.setData({ loading: true });
    try {
      const session = await getSessionDetail(this.data.sessionId);
      this.setData({
        session,
        expectedMaxScore: session.expected_arrows * 10,
        completedAtText: formatDateTime(session.completed_at || session.created_at),
        loading: false,
      });
    } catch {
      this.setData({ loading: false });
    }
  },

  onGoTaskRanking() {
    const taskId = this.data.session?.task_id;
    if (taskId) {
      wx.navigateTo({ url: `/pages/tasks/ranking/index?taskId=${taskId}` });
    }
  },

  onGoHome() {
    wx.switchTab({ url: '/pages/home/index' });
  },

  onTeacherVoid() {
    const session = this.data.session;
    if (!session || !session.can_void) return;

    wx.showModal({
      title: '作废异常成绩？',
      editable: true,
      placeholderText: '请填写作废原因（如器材故障重测/数据异常）',
      confirmText: '确认作废',
      confirmColor: '#DC2626',
      success: async (res) => {
        if (!res.confirm) return;
        const reason = (res.content || '').trim() || '教师标记异常作废';
        await voidSession(session.id, reason);
        wx.showToast({ title: '已作废该记录', icon: 'success' });
        this.loadDetail();
      },
    });
  },

  onDeleteSession() {
    const session = this.data.session;
    if (!session || !session.can_delete) return;

    const isTaskSession = Boolean(session.task_id);
    wx.showModal({
      title: isTaskSession ? '删除该条任务记录？' : '删除自由训练记录？',
      content: isTaskSession
        ? '您正在以授课教师身份删除该学生的任务/考试记录，删除后无法恢复。'
        : '删除后该场自由训练的环数明细与统计将永久清除，不可恢复。',
      confirmText: '确认删除',
      confirmColor: '#DC2626',
      success: async (res) => {
        if (!res.confirm) return;
        await deleteSession(session.id);
        wx.showToast({ title: '已永久删除', icon: 'success' });
        setTimeout(() => {
          wx.navigateBack({
            fail: () => wx.switchTab({ url: '/pages/history/index' }),
          });
        }, 450);
      },
    });
  },
});
