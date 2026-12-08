import { RingLabel } from '../../types/scoring';

interface KeyItem {
  label: RingLabel;
  display: string;
  subText: string;
  colorClass: string;
}

const ALL_RING_KEYS: KeyItem[] = [
  { label: 'X', display: 'X', subText: '10环', colorClass: 'ring-gold' },
  { label: '10', display: '10', subText: '', colorClass: 'ring-gold' },
  { label: '9', display: '9', subText: '', colorClass: 'ring-gold' },
  { label: '8', display: '8', subText: '', colorClass: 'ring-red' },
  { label: '7', display: '7', subText: '', colorClass: 'ring-red' },
  { label: '6', display: '6', subText: '', colorClass: 'ring-blue' },
  { label: '5', display: '5', subText: '', colorClass: 'ring-blue' },
  { label: '4', display: '4', subText: '', colorClass: 'ring-black' },
  { label: '3', display: '3', subText: '', colorClass: 'ring-black' },
  { label: '2', display: '2', subText: '', colorClass: 'ring-white' },
  { label: '1', display: '1', subText: '', colorClass: 'ring-white' },
  { label: 'M', display: 'M', subText: '脱靶', colorClass: 'ring-miss' },
];

Component({
  properties: {
    allowXRing: {
      type: Boolean,
      value: true,
    },
    disabled: {
      type: Boolean,
      value: false,
    },
    canSubmit: {
      type: Boolean,
      value: false,
    },
    submitting: {
      type: Boolean,
      value: false,
    },
    progressText: {
      type: String,
      value: '',
    },
  },

  data: {
    keys: ALL_RING_KEYS as KeyItem[],
  },

  observers: {
    allowXRing(allow: boolean) {
      this.setData({
        keys: allow ? ALL_RING_KEYS : ALL_RING_KEYS.filter((k) => k.label !== 'X'),
      });
    },
  },

  methods: {
    onTapKey(e: WechatMiniprogram.TouchEvent) {
      if (this.properties.disabled) return;
      const label = e.currentTarget.dataset.label as RingLabel;
      if (!label) return;
      wx.vibrateShort({ type: 'light' });
      this.triggerEvent('input', { label });
    },

    onTapBackspace() {
      if (this.properties.disabled) return;
      wx.vibrateShort({ type: 'light' });
      this.triggerEvent('backspace');
    },

    onTapSubmit() {
      if (this.properties.disabled || this.properties.submitting) return;
      this.triggerEvent('submit');
    },
  },
});
