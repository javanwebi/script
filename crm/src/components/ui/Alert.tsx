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
        variant === 'default' && 'bg-crm-info-soft text-crm-info border-crm-info-soft',
        variant === 'destructive' && 'bg-crm-danger-soft text-crm-danger border-crm-danger-soft',
        variant === 'success' && 'bg-crm-success-soft text-crm-success border-crm-success-soft',
        variant === 'warning' && 'bg-crm-warning-soft text-crm-warning border-crm-warning-soft',
        variant === 'info' && 'bg-crm-info-soft text-crm-info border-crm-info-soft',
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
