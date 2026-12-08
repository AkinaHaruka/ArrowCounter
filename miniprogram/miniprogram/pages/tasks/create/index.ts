import { createTask } from '../../../services/tasks';
import { ScoringRule, ScoringRuleMode, ScoreThresholdItem, TaskType } from '../../../types/task';

Page({
  data: {
    classId: 0,
    taskType: 'practice' as TaskType,
    title: '',
    description: '',
    distance: 18,
    totalEnds: 6,
    arrowsPerEnd: 6,
    allowXRing: true,
    requireProxyScorer: false,
    maxAttempts: 0,
    // Scoring rule editor
    ruleMode: 'none' as ScoringRuleMode,
    fullGrade: 100,
    passGrade: 60,
    targetFullRing: 300,
    thresholds: [
      { min_ring: 270, grade: 100, label: '优秀' },
      { min_ring: 240, grade: 90, label: '良好' },
      { min_ring: 200, grade: 80, label: '中等' },
      { min_ring: 160, grade: 60, label: '及格' },
      { min_ring: 0, grade: 0, label: '不及格' },
    ] as ScoreThresholdItem[],
    submitting: false,
  },

  onLoad(options: { classId?: string }) {
    const classId = Number(options.classId || 0);
    if (!classId) {
      wx.navigateBack();
      return;
    }
    this.setData({ classId });
  },

  onTaskTypeChange(e: WechatMiniprogram.CustomEvent<{ value: TaskType }>) {
    const taskType = e.detail.value;
    if (taskType === 'exam') {
      this.setData({
        taskType,
        requireProxyScorer: true,
        maxAttempts: 1,
        ruleMode: this.data.ruleMode === 'none' ? 'threshold_table' : this.data.ruleMode,
      });
    } else {
      this.setData({
        taskType,
        requireProxyScorer: false,
        maxAttempts: 0,
      });
    }
  },

  onTitleChange(e: WechatMiniprogram.CustomEvent<{ value: string }>) {
    this.setData({ title: e.detail.value });
  },

  onDescChange(e: WechatMiniprogram.CustomEvent<{ value: string }>) {
    this.setData({ description: e.detail.value });
  },

  onDistanceChange(e: WechatMiniprogram.CustomEvent<{ value: number }>) {
    this.setData({ distance: Number(e.detail.value) || 18 });
  },

  onEndsChange(e: WechatMiniprogram.CustomEvent<{ value: number }>) {
    this.setData({ totalEnds: Number(e.detail.value) || 6 });
  },

  onArrowsChange(e: WechatMiniprogram.CustomEvent<{ value: number }>) {
    this.setData({ arrowsPerEnd: Number(e.detail.value) || 6 });
  },

  onMaxAttemptsChange(e: WechatMiniprogram.CustomEvent<{ value: number }>) {
    this.setData({ maxAttempts: Math.max(0, Number(e.detail.value) || 0) });
  },

  onToggleXRing(e: WechatMiniprogram.CustomEvent<{ value: boolean }>) {
    this.setData({ allowXRing: e.detail.value });
  },

  onToggleProxy(e: WechatMiniprogram.CustomEvent<{ value: boolean }>) {
    if (this.data.taskType === 'exam') {
      wx.showToast({ title: '考试模式强制开启他人扫码代记', icon: 'none' });
      return;
    }
    this.setData({ requireProxyScorer: e.detail.value });
  },

  onRuleModeChange(e: WechatMiniprogram.CustomEvent<{ value: ScoringRuleMode }>) {
    this.setData({ ruleMode: e.detail.value });
  },

  onTargetFullRingChange(e: WechatMiniprogram.CustomEvent<{ value: string }>) {
    this.setData({ targetFullRing: Number(e.detail.value) || 0 });
  },

  onThresholdFieldInput(e: WechatMiniprogram.Input) {
    const idx = Number(e.currentTarget.dataset.idx);
    const field = e.currentTarget.dataset.field as keyof ScoreThresholdItem;
    const rawVal = e.detail.value;
    const next = this.data.thresholds.map((item, i) => {
      if (i !== idx) return item;
      if (field === 'label') {
        return { ...item, label: rawVal };
      }
      return { ...item, [field]: Number(rawVal) || 0 };
    });
    this.setData({ thresholds: next });
  },

  onAddThreshold() {
    const next = [...this.data.thresholds, { min_ring: 0, grade: 0, label: '自定义' }];
    this.setData({ thresholds: next });
  },

  onRemoveThreshold(e: WechatMiniprogram.TouchEvent) {
    const idx = Number(e.currentTarget.dataset.idx);
    if (this.data.thresholds.length <= 1) {
      wx.showToast({ title: '至少保留一条分档规则', icon: 'none' });
      return;
    }
    const next = this.data.thresholds.filter((_, i) => i !== idx);
    this.setData({ thresholds: next });
  },

  buildScoringRule(): ScoringRule {
    const { ruleMode, fullGrade, passGrade, targetFullRing, thresholds } = this.data;
    if (ruleMode === 'none') {
      return { mode: 'none' };
    }
    if (ruleMode === 'linear') {
      return {
        mode: 'linear',
        full_grade: fullGrade,
        pass_grade: passGrade,
        target_full_ring: targetFullRing || this.data.totalEnds * this.data.arrowsPerEnd * 10,
      };
    }
    return {
      mode: 'threshold_table',
      full_grade: fullGrade,
      pass_grade: passGrade,
      thresholds,
    };
  },

  async onSubmit() {
    const title = this.data.title.trim();
    if (!title) {
      wx.showToast({ title: '请输入任务或考试标题', icon: 'none' });
      return;
    }
    if (this.data.submitting) return;
    this.setData({ submitting: true });
    try {
      const created = await createTask({
        class_id: this.data.classId,
        title,
        description: this.data.description.trim(),
        task_type: this.data.taskType,
        distance: this.data.distance,
        total_ends: this.data.totalEnds,
        arrows_per_end: this.data.arrowsPerEnd,
        allow_x_ring: this.data.allowXRing,
        require_proxy_scorer: this.data.taskType === 'exam' ? true : this.data.requireProxyScorer,
        max_attempts: this.data.maxAttempts,
        scoring_rule: this.buildScoringRule(),
        status: 'published',
      });
      wx.showToast({ title: '发布成功', icon: 'success' });
      setTimeout(() => {
        wx.redirectTo({ url: `/pages/tasks/detail/index?taskId=${created.id}` });
      }, 450);
    } finally {
      this.setData({ submitting: false });
    }
  },
});
