import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cn } from '@/utils/cn';
import type { ClassValue } from 'clsx';

type ButtonVariant = 'default' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'success';
type ButtonSize = 'default' | 'sm' | 'lg' | 'icon';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  asChild?: boolean;
}

function buttonVariants({ variant, size, className }: { variant?: ButtonVariant; size?: ButtonSize; className?: string }) {
  return cn(
    'crm-ui-button inline-flex items-center justify-center rounded-medium text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 rtl-aware',
    variant && `crm-ui-button--${variant}`,
    variant === 'default' && 'bg-[#E56B1E] text-white hover:bg-[#c95a18]',
    variant === 'secondary' && 'bg-slate-100 text-[#55565A] hover:bg-slate-200',
    variant === 'outline' && 'border border-slate-300 bg-white hover:bg-slate-50',
    variant === 'ghost' && 'hover:bg-slate-100',
    variant === 'danger' && 'bg-red-50 text-red-600 hover:bg-red-100',
    variant === 'success' && 'bg-emerald-50 text-emerald-600 hover:bg-emerald-100',
    size === 'default' && 'h-10 px-4 py-2',
    size === 'sm' && 'h-9 rounded-small px-3 crm-ui-button--sm',
    size === 'lg' && 'h-11 rounded-medium px-8 crm-ui-button--lg',
    size === 'icon' && 'h-10 w-10 crm-ui-button--icon',
    className,
  );
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant = 'default', size = 'default', asChild = false, ...props }, ref) => {
  const Comp = asChild ? Slot : 'button';
  return <Comp className={buttonVariants({ variant: variant as ButtonVariant, size: size as ButtonSize, className })} ref={ref} {...props} />;
});

Button.displayName = 'Button';
export { Button, buttonVariants };
export type { ButtonVariant, ButtonSize };
