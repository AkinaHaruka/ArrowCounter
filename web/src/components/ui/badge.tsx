import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold transition-colors',
  {
    variants: {
      variant: {
        default: 'bg-[#16324F]/10 text-[#16324F]',
        solid: 'bg-[#16324F] text-white',
        gold: 'bg-amber-400/20 text-amber-800',
        goldSolid: 'bg-amber-400 text-slate-900',
        danger: 'bg-rose-100 text-rose-700',
        dangerSolid: 'bg-rose-600 text-white',
        success: 'bg-emerald-100 text-emerald-700',
        muted: 'bg-slate-100 text-slate-600',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
