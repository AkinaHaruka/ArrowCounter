import { IAppOption } from '../../../app';
import { joinClassByCode } from '../../../services/classes';

const app = getApp<IAppOption>();

Page({
  data: {
    inviteCode: '',
    realName: '',
    studentNo: '',
    submitting: false,
  },

  onLoad() {
    const user = app.globalData.user;
    if (user) {
      this.setData({
        realName: user.real_name || '',
        studentNo: user.student_no || '',
      });
    }
  },

  onCodeChange(e: WechatMiniprogram.CustomEvent<{ value: string }>) {
    this.setData({ inviteCode: (e.detail.value || '').toUpperCase() });
  },

  onNameChange(e: WechatMiniprogram.CustomEvent<{ value: string }>) {
    this.setData({ realName: e.detail.value });
  },

  onStudentNoChange(e: WechatMiniprogram.CustomEvent<{ value: string }>) {
    this.setData({ studentNo: e.detail.value });
  },

  async onSubmit() {
    const inviteCode = this.data.inviteCode.trim().toUpperCase();
    const realName = this.data.realName.trim();
    const studentNo = this.data.studentNo.trim();

    if (!inviteCode) {
      wx.showToast({ title: '请输入班级邀请码', icon: 'none' });
      return;
    }
    if (!realName) {
      wx.showToast({ title: '请填写真实姓名', icon: 'none' });
      return;
    }
    if (!studentNo) {
      wx.showToast({ title: '请填写学号', icon: 'none' });
      return;
    }

    if (this.data.submitting) return;
    this.setData({ submitting: true });
    try {
      const res = await joinClassByCode({
        invite_code: inviteCode,
        real_name: realName,
        student_no: studentNo,
      });
      if (res.user) {
        app.globalData.user = res.user;
      }
      wx.showToast({ title: `已加入 ${res.class_name}`, icon: 'success' });
      setTimeout(() => {
        wx.redirectTo({ url: `/pages/classes/detail/index?classId=${res.class_id}` });
      }, 500);
    } finally {
      this.setData({ submitting: false });
    }
  },
});
