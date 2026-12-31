import React from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';

interface KpiCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  change?: { value: string; positive: boolean };
  icon?: React.ReactNode;
  variant?: 'default' | 'success' | 'warning' | 'danger' | 'info';
}

export function KpiCard({ title, value, subtitle, change, icon, variant = 'default' }: KpiCardProps) {
  const variantColors: Record<string, string> = {
    default: 'text-[#E56B1E]',
    success: 'text-crm-success',
    warning: 'text-crm-warning',
    danger: 'text-crm-danger',
    info: 'text-crm-info',
  };

  return (
    <Card className="h-full">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-sm font-medium text-crm-g500">{title}</CardTitle>
        {change && (
          <Badge
            variant={change.positive ? 'success' : 'warning'}
            className="text-xs px-2 py-1"
          >
            {change.positive ? '▲' : '▼'} {change.value}
          </Badge>
        )}
      </CardHeader>
      <CardContent>
        <div className="flex items-end gap-2">
          <span className={`text-2xl font-bold ${variantColors[variant]}`}>
            {value}
          </span>
          {subtitle && <span className="text-xs text-crm-g400">{subtitle}</span>}
        </div>
        {icon && <div className="ml-auto p-1 text-crm-g400">{icon}</div>}
      </CardContent>
    </Card>
  );
}
