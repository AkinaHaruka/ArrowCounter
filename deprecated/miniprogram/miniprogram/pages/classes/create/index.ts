import { createClass } from '../../../services/classes';

Page({
  data: {
    name: '',
    semester: '2026-2027-1',
    description: '',
    submitting: false,
  },

  onNameChange(e: WechatMiniprogram.CustomEvent<{ value: string }>) {
    this.setData({ name: e.detail.value });
  },

  onSemesterChange(e: WechatMiniprogram.CustomEvent<{ value: string }>) {
    this.setData({ semester: e.detail.value });
  },

  onDescChange(e: WechatMiniprogram.CustomEvent<{ value: string }>) {
    this.setData({ description: e.detail.value });
  },

  async onSubmit() {
    const name = this.data.name.trim();
    if (!name) {
      wx.showToast({ title: '请输入班级名称', icon: 'none' });
      return;
    }
    if (this.data.submitting) return;
    this.setData({ submitting: true });
    try {
      const created = await createClass({
        name,
        semester: this.data.semester.trim(),
        description: this.data.description.trim(),
      });
      wx.showToast({ title: `创建成功，邀请码 ${created.invite_code}`, icon: 'none', duration: 2200 });
      setTimeout(() => {
        wx.redirectTo({ url: `/pages/classes/detail/index?classId=${created.id}` });
      }, 600);
    } finally {
      this.setData({ submitting: false });
    }
  },
});
