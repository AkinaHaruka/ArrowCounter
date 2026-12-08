import { Delete, CheckCircle2 } from 'lucide-react';
import { getRingClasses } from '@/lib/archery';
import { cn } from '@/lib/utils';
import type { RingLabel } from '@/types';

interface KeyConfig {
  label: RingLabel;
  display: string;
  sub?: string;
}

const ALL_KEYS: KeyConfig[] = [
  { label: 'X', display: 'X', sub: '10环' },
  { label: '10', display: '10' },
  { label: '9', display: '9' },
  { label: '8', display: '8' },
  { label: '7', display: '7' },
  { label: '6', display: '6' },
  { label: '5', display: '5' },
  { label: '4', display: '4' },
  { label: '3', display: '3' },
  { label: '2', display: '2' },
  { label: '1', display: '1' },
  { label: 'M', display: 'M', sub: '脱靶' },
];

interface RingKeyboardProps {
  allowXRing: boolean;
  disabled?: boolean;
  canSubmit: boolean;
  submitting?: boolean;
  progressText: string;
  onInput: (label: RingLabel) => void;
  onBackspace: () => void;
  onSubmit: () => void;
}

export function RingKeyboard({
  allowXRing,
  disabled = false,
  canSubmit,
  submitting = false,
  progressText,
  onInput,
  onBackspace,
  onSubmit,
}: RingKeyboardProps) {
  const keys = allowXRing ? ALL_KEYS : ALL_KEYS.filter((k) => k.label !== 'X');

  const triggerVibrate = () => {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(10);
      } catch {
        // ignore
      }
    }
  };

  return (
    <div className="w-full border-t border-slate-200/90 bg-white px-3.5 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] shadow-[0_-6px_24px_rgba(15,23,42,0.06)]">
      <div className="grid grid-cols-4 gap-2">
        {keys.map((k) => (
          <button
            key={k.label}
            type="button"
            disabled={disabled}
            onClick={() => {
              triggerVibrate();
              onInput(k.label);
            }}
            className={cn(
              'flex h-[52px] flex-col items-center justify-center rounded-xl border-2 font-bold shadow-xs transition-transform duration-100 active:scale-95 disabled:opacity-45 cursor-pointer select-none',
              getRingClasses(k.label)
            )}
          >
            <span className="text-lg leading-none tabular-nums">{k.display}</span>
            {k.sub && <span className="mt-0.5 text-[10px] font-medium opacity-80">{k.sub}</span>}
          </button>
        ))}
      </div>

      <div className="mt-2.5 grid grid-cols-3 gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            triggerVibrate();
            onBackspace();
          }}
          className="flex h-12 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 text-sm font-semibold text-slate-700 transition-transform active:scale-95 disabled:opacity-45 cursor-pointer"
        >
          <Delete className="h-4 w-4" />
          退格
        </button>

        <button
          type="button"
          disabled={disabled || submitting}
          onClick={onSubmit}
          className={cn(
            'col-span-2 flex h-12 items-center justify-center gap-1.5 rounded-xl text-sm font-bold text-white transition-all active:scale-[0.98] cursor-pointer',
            canSubmit && !submitting
              ? 'bg-[#16324F] shadow-sm hover:bg-[#0F2338]'
              : 'bg-slate-400'
          )}
        >
          <CheckCircle2 className="h-4 w-4" />
          {submitting ? '结算中...' : canSubmit ? '完成并结算' : progressText}
        </button>
      </div>
    </div>
  );
}
