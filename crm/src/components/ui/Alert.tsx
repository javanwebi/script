import * as React from 'react';
import { cn } from '@/utils/cn';

interface AlertProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'destructive' | 'success' | 'warning' | 'info';
}

const Alert = React.forwardRef<HTMLDivElement, AlertProps>(({ className, variant = 'default', ...props }, ref) => {
  return (
    <div
      ref={ref}
      className={cn(
        'relative w-full rounded-lg border p-4 [&>svg]:absolute [&>svg]:left-3.5 [&>svg]:top-3.5 [&>svg]:text-current [&>svg+div]:pl-8',
        variant === 'default' && 'bg-blue-50 text-blue-700 border-blue-100',
        variant === 'destructive' && 'bg-red-50 text-red-700 border-red-100',
        variant === 'success' && 'bg-emerald-50 text-emerald-700 border-emerald-100',
        variant === 'warning' && 'bg-amber-50 text-amber-700 border-amber-100',
        variant === 'info' && 'bg-blue-50 text-blue-700 border-blue-100',
        className,
      )}
      {...props}
    />
  );
});
Alert.displayName = 'Alert';

interface AlertTitleProps extends React.HTMLAttributes<HTMLHeadingElement> {}

const AlertTitle = React.forwardRef<HTMLHeadingElement, AlertTitleProps>(({ className, ...props }, ref) => {
  return (
    <h3
      ref={ref}
      className={cn('mb-1 font-semibold', className)}
      {...props}
    />
  );
});
AlertTitle.displayName = 'AlertTitle';

interface AlertDescriptionProps extends React.HTMLAttributes<HTMLParagraphElement> {}

const AlertDescription = React.forwardRef<HTMLParagraphElement, AlertDescriptionProps>(({ className, ...props }, ref) => {
  return (
    <p
      ref={ref}
      className={cn('text-sm', className)}
      {...props}
    />
  );
});
AlertDescription.displayName = 'AlertDescription';

export { Alert, AlertTitle, AlertDescription };
