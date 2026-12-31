import * as React from 'react';
import { cn } from '@/utils/cn';

type BadgeVariant = 'default' | 'secondary' | 'destructive' | 'outline' | 'success' | 'warning' | 'info' | 'neutral';

interface BadgeProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: BadgeVariant;
}

function badgeVariants({ variant, className }: { variant?: BadgeVariant; className?: string }) {
  return cn(
    'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
    variant === 'default' && 'border-transparent bg-primary text-primary-foreground hover:bg-primary/80',
    variant === 'secondary' && 'border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/80',
    variant === 'destructive' && 'border-transparent bg-destructive text-destructive-foreground hover:bg-destructive/80',
    variant === 'outline' && 'text-foreground',
    variant === 'success' && 'border-transparent bg-crm-success-soft text-crm-success',
    variant === 'warning' && 'border-transparent bg-crm-warning-soft text-crm-warning',
    variant === 'info' && 'border-transparent bg-crm-info-soft text-crm-info',
    variant === 'neutral' && 'border-transparent bg-crm-g100 text-crm-g600',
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
