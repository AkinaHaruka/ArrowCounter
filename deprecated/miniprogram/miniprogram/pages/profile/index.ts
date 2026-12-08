import { IAppOption } from '../../app';
import { deleteAccount, updateCurrentUser, uploadUserAvatar } from '../../services/auth';
import { UserProfile } from '../../types/user';

const app = getApp<IAppOption>();
const CANCEL_CONFIRM_PHRASE = '确认注销';

Page({
  data: {
    user: null as UserProfile | null,
    avatarUrl: '',
    nickname: '',
    realName: '',
    studentNo: '',
    uploadingAvatar: false,
    saving: false,
    refreshing: false,
    // 注销账户二次红字确认状态
    cancelPopupVisible: false,
    cancelConfirmInput: '',
    cancelPhraseReady: false,
    cancelling: false,
    accountDeleted: false,
  },

  async onShow() {
    if (this.data.accountDeleted) {
      return;
    }
    await this.loadUser();
  },

  async loadUser() {
    try {
      const user = await app.refreshUser();
      this.syncUserToForm(user);
    } catch {
      const fallback = app.globalData.user;
      if (fallback) {
        this.syncUserToForm(fallback);
      }
    }
  },

  syncUserToForm(user: UserProfile) {
    this.setData({
      user,
      avatarUrl: user.avatar_url || '',
      nickname: user.nickname || '',
      realName: user.real_name || '',
      studentNo: user.student_no || '',
      accountDeleted: false,
    });
  },

  async onChooseAvatar(e: WechatMiniprogram.CustomEvent<{ avatarUrl: string }>) {
    const tempPath = e.detail?.avatarUrl;
    if (!tempPath) return;
    await this.handleUploadAvatar(tempPath);
  },

  onChooseAlbumAvatar() {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      sizeType: ['compressed'],
      success: async (res) => {
        const file = res.tempFiles?.[0];
        if (file?.tempFilePath) {
          await this.handleUploadAvatar(file.tempFilePath);
        }
      },
    });
  },

  async handleUploadAvatar(localPath: string) {
    if (this.data.uploadingAvatar) return;
    this.setData({ avatarUrl: localPath, uploadingAvatar: true });
    wx.showLoading({ title: '正在上传头像...', mask: true });
    try {
      const updated = await uploadUserAvatar(localPath);
      app.globalData.user = updated;
      this.setData({
        user: updated,
        avatarUrl: updated.avatar_url || localPath,
      });
      wx.hideLoading();
      wx.showToast({ title: '头像已更新', icon: 'success' });
    } catch {
      wx.hideLoading();
      this.setData({ avatarUrl: this.data.user?.avatar_url || '' });
    } finally {
      this.setData({ uploadingAvatar: false });
    }
  },

  async onResetAvatar() {
    if (!this.data.avatarUrl) return;
    wx.showModal({
      title: '恢复默认头像？',
      content: '清除当前头像后将恢复为文字默认头像。',
      success: async (res) => {
        if (!res.confirm) return;
        const updated = await updateCurrentUser({ avatar_url: '' });
        app.globalData.user = updated;
        this.setData({ user: updated, avatarUrl: '' });
        wx.showToast({ title: '已恢复默认头像', icon: 'success' });
      },
    });
  },

  onNicknameInput(e: WechatMiniprogram.Input) {
    this.setData({ nickname: e.detail.value });
  },

  onNicknameBlur(e: WechatMiniprogram.InputBlur) {
    const val = (e.detail?.value || '').trim();
    if (val) {
      this.setData({ nickname: val });
    }
  },

  onRealNameChange(e: WechatMiniprogram.CustomEvent<{ value: string }>) {
    this.setData({ realName: e.detail.value });
  },

  onStudentNoChange(e: WechatMiniprogram.CustomEvent<{ value: string }>) {
    this.setData({ studentNo: e.detail.value });
  },

  async onSaveProfile() {
    if (this.data.saving) return;
    this.setData({ saving: true });
    try {
      const updated = await updateCurrentUser({
        nickname: this.data.nickname.trim(),
        real_name: this.data.realName.trim(),
        student_no: this.data.studentNo.trim(),
      });
      app.globalData.user = updated;
      this.syncUserToForm(updated);
      wx.showToast({ title: '个人资料已保存', icon: 'success' });
    } finally {
      this.setData({ saving: false });
    }
  },

  async onRefreshRole() {
    if (this.data.refreshing) return;
    this.setData({ refreshing: true });
    try {
      const latest = await app.refreshUser();
      this.syncUserToForm(latest);
      wx.showToast({
        title: latest.role === 'teacher' ? '当前身份：授课教师' : '当前身份：学生射手',
        icon: 'none',
      });
    } finally {
      this.setData({ refreshing: false });
    }
  },

  onGoJoinClass() {
    wx.navigateTo({ url: '/pages/classes/join/index' });
  },

  onGoCreateClass() {
    wx.navigateTo({ url: '/pages/classes/create/index' });
  },

  // --- 注销账户：第一重红字高危弹窗 ---
  onOpenCancelPopup() {
    this.setData({
      cancelPopupVisible: true,
      cancelConfirmInput: '',
      cancelPhraseReady: false,
    });
  },

  onCloseCancelPopup() {
    if (this.data.cancelling) return;
    this.setData({
      cancelPopupVisible: false,
      cancelConfirmInput: '',
      cancelPhraseReady: false,
    });
  },

  onCancelPopupVisibleChange(e: WechatMiniprogram.CustomEvent<{ visible: boolean }>) {
    if (!e.detail.visible) {
      this.onCloseCancelPopup();
    }
  },

  onCancelInput(e: WechatMiniprogram.Input) {
    const val = (e.detail.value || '').trim();
    this.setData({
      cancelConfirmInput: e.detail.value,
      cancelPhraseReady: val === CANCEL_CONFIRM_PHRASE,
    });
  },

  // --- 注销账户：第二重系统级红字终极确认 ---
  onProceedFinalCancel() {
    if (!this.data.cancelPhraseReady) {
      wx.showToast({ title: `请先准确输入「${CANCEL_CONFIRM_PHRASE}」`, icon: 'none' });
      return;
    }

    const isTeacher = this.data.user?.role === 'teacher';
    const warningContent = isTeacher
      ? '【最终危险确认】您当前为教师身份！立即注销将永久删除您的账号、全部个人训练记录，以及您创建的所有班级、任务/考试和班级下全部学生的关联成绩，彻底不可恢复！'
      : '【最终危险确认】立即注销将永久删除您的账号、个人资料、入班关系以及全部个人射箭与考试记录，彻底不可恢复！';

    wx.showModal({
      title: '最终确认：永久注销账户',
      content: warningContent,
      cancelText: '我再想想',
      confirmText: '永久注销',
      confirmColor: '#DC2626',
      success: async (res) => {
        if (!res.confirm) return;
        await this.executeDeleteAccount();
      },
    });
  },

  async executeDeleteAccount() {
    if (this.data.cancelling) return;
    this.setData({ cancelling: true });
    wx.showLoading({ title: '正在注销并清理数据...', mask: true });
    try {
      await deleteAccount();
      app.globalData.user = null;
      wx.hideLoading();
      this.setData({
        user: null,
        avatarUrl: '',
        nickname: '',
        realName: '',
        studentNo: '',
        cancelPopupVisible: false,
        cancelConfirmInput: '',
        cancelPhraseReady: false,
        accountDeleted: true,
      });
      wx.showToast({ title: '账户已永久注销', icon: 'none', duration: 2500 });
    } catch {
      wx.hideLoading();
    } finally {
      this.setData({ cancelling: false });
    }
  },

  async onReloginAfterDelete() {
    wx.showLoading({ title: '正在登录...', mask: true });
    try {
      const user = await app.refreshUser();
      this.syncUserToForm(user);
      wx.hideLoading();
      wx.showToast({ title: '已重新登录', icon: 'success' });
    } catch {
      wx.hideLoading();
    }
  },
});
