import * as React from 'react';
import { cn } from '@/utils/cn';

type BadgeVariant = 'default' | 'secondary' | 'destructive' | 'outline' | 'success' | 'warning' | 'info' | 'neutral';

interface BadgeProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: BadgeVariant;
}

function badgeVariants({ variant, className }: { variant?: BadgeVariant; className?: string }) {
  return cn(
    'crm-ui-badge inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
    variant && `crm-ui-badge--${variant}`,
    variant === 'default' && 'border-transparent bg-primary text-primary-foreground hover:bg-primary/80',
    variant === 'secondary' && 'border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/80',
    variant === 'destructive' && 'border-transparent bg-destructive text-destructive-foreground hover:bg-destructive/80',
    variant === 'outline' && 'text-foreground',
    variant === 'success' && 'border-transparent bg-emerald-100 text-emerald-700',
    variant === 'warning' && 'border-transparent bg-amber-100 text-amber-800',
    variant === 'info' && 'border-transparent bg-blue-100 text-blue-700',
    variant === 'neutral' && 'border-transparent bg-slate-100 text-slate-600',
    className,
  );
}

const Badge = React.forwardRef<HTMLDivElement, BadgeProps>(({ className, variant, ...props }, ref) => {
  return (
    <div
      ref={ref}
      className={badgeVariants({ variant, className })}
      {...props}
    />
  );
});

Badge.displayName = 'Badge';
export { Badge, badgeVariants };
export type { BadgeVariant };
