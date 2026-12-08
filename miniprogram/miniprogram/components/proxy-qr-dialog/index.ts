import { formatCountdown } from '../../utils/format';
import { drawQRToCanvas } from '../../utils/qrcode';

const timerStore = new WeakMap<object, number>();

Component({
  properties: {
    visible: {
      type: Boolean,
      value: false,
    },
    qrPayload: {
      type: String,
      value: '',
    },
    token: {
      type: String,
      value: '',
    },
    expiresAt: {
      type: String,
      value: '',
    },
    isExam: {
      type: Boolean,
      value: false,
    },
    refreshing: {
      type: Boolean,
      value: false,
    },
  },

  data: {
    remainingSeconds: 0,
    countdownText: '05:00',
    isExpired: false,
  },

  lifetimes: {
    detached() {
      this.stopTimer();
    },
  },

  observers: {
    'visible, qrPayload, expiresAt'(visible: boolean, qrPayload: string, expiresAt: string) {
      if (visible && qrPayload) {
        this.startTimer(expiresAt);
        // 延迟一帧等待 t-popup 内部 Canvas 节点挂载完成
        setTimeout(() => {
          drawQRToCanvas(this, '#proxyQrCanvas', qrPayload, 210).catch((err) => {
            console.warn('Draw proxy QR failed:', err);
          });
        }, 120);
      } else {
        this.stopTimer();
      }
    },
  },

  methods: {
    stopTimer() {
      const id = timerStore.get(this);
      if (id) {
        clearInterval(id);
        timerStore.delete(this);
      }
    },

    startTimer(expiresAt: string) {
      this.stopTimer();
      const update = () => {
        const expMs = expiresAt ? new Date(expiresAt).getTime() : Date.now() + 300000;
        const diffSec = Math.max(0, Math.floor((expMs - Date.now()) / 1000));
        this.setData({
          remainingSeconds: diffSec,
          countdownText: formatCountdown(diffSec),
          isExpired: diffSec <= 0,
        });
        if (diffSec <= 0) {
          this.stopTimer();
        }
      };
      update();
      const timerId = setInterval(update, 1000) as unknown as number;
      timerStore.set(this, timerId);
    },

    onVisibleChange(e: WechatMiniprogram.CustomEvent<{ visible: boolean }>) {
      if (!e.detail.visible) {
        this.triggerEvent('close');
      }
    },

    onRefresh() {
      this.triggerEvent('refresh');
    },

    onCopyToken() {
      if (!this.properties.token) return;
      wx.setClipboardData({
        data: this.properties.token,
        success: () => {
          wx.showToast({ title: '代记口令已复制', icon: 'success' });
        },
      });
    },

    onClose() {
      this.triggerEvent('close');
    },
  },
});
