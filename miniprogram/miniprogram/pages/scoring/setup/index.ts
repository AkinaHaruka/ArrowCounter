import { ARCHERY_PRESETS } from '../../../config';
import { createSession } from '../../../services/scoring';
import { ScoringMode } from '../../../types/scoring';

Page({
  data: {
    distancePresets: ARCHERY_PRESETS.distances,
    endsPresets: ARCHERY_PRESETS.ends,
    arrowsPresets: ARCHERY_PRESETS.arrowsPerEnd,
    distance: 18,
    totalEnds: 6,
    arrowsPerEnd: 6,
    allowXRing: true,
    scoringMode: 'self' as ScoringMode,
    submitting: false,
  },

  onSelectDistance(e: WechatMiniprogram.TouchEvent) {
    this.setData({ distance: Number(e.currentTarget.dataset.val) });
  },

  onDistanceStepper(e: WechatMiniprogram.CustomEvent<{ value: number }>) {
    this.setData({ distance: Number(e.detail.value) || 18 });
  },

  onSelectEnds(e: WechatMiniprogram.TouchEvent) {
    this.setData({ totalEnds: Number(e.currentTarget.dataset.val) });
  },

  onEndsStepper(e: WechatMiniprogram.CustomEvent<{ value: number }>) {
    this.setData({ totalEnds: Number(e.detail.value) || 6 });
  },

  onSelectArrows(e: WechatMiniprogram.TouchEvent) {
    this.setData({ arrowsPerEnd: Number(e.currentTarget.dataset.val) });
  },

  onArrowsStepper(e: WechatMiniprogram.CustomEvent<{ value: number }>) {
    this.setData({ arrowsPerEnd: Number(e.detail.value) || 6 });
  },

  onToggleXRing(e: WechatMiniprogram.CustomEvent<{ value: boolean }>) {
    this.setData({ allowXRing: e.detail.value });
  },

  onChangeMode(e: WechatMiniprogram.CustomEvent<{ value: ScoringMode }>) {
    this.setData({ scoringMode: e.detail.value });
  },

  async onStartSession() {
    if (this.data.submitting) return;
    this.setData({ submitting: true });
    try {
      const session = await createSession({
        scoring_mode: this.data.scoringMode,
        distance: this.data.distance,
        total_ends: this.data.totalEnds,
        arrows_per_end: this.data.arrowsPerEnd,
        allow_x_ring: this.data.allowXRing,
      });
      wx.redirectTo({
        url: `/pages/scoring/record/index?sessionId=${session.id}`,
      });
    } finally {
      this.setData({ submitting: false });
    }
  },
});
