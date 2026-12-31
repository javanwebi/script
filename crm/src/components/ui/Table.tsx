import * as React from 'react';
import { cn } from '@/utils/cn';

interface TableProps extends React.HTMLAttributes<HTMLTableElement> {
  className?: string;
}

const Table = React.forwardRef<HTMLTableElement, TableProps>(({ className, ...props }, ref) => {
  return (
    <div className={cn('crm-ui-table-frame rounded-lg border border-slate-200 overflow-x-auto', className)}>
      <table ref={ref} className="crm-ui-table w-full text-sm" {...props} />
    </div>
  );
});
Table.displayName = 'Table';

interface TableHeaderProps extends React.HTMLAttributes<HTMLTableSectionElement> {
  className?: string;
}

const TableHeader = React.forwardRef<HTMLTableSectionElement, TableHeaderProps>(({ className, ...props }, ref) => {
  return (
    <thead ref={ref} className={cn('[&_tr]:border-b', className)} {...props} />
  );
});
TableHeader.displayName = 'TableHeader';

interface TableBodyProps extends React.HTMLAttributes<HTMLTableSectionElement> {
  className?: string;
}

const TableBody = React.forwardRef<HTMLTableSectionElement, TableBodyProps>(({ className, ...props }, ref) => {
  return (
    <tbody ref={ref} className={cn('[&_tr:last-child]:border-0', className)} {...props} />
  );
});
TableBody.displayName = 'TableBody';

interface TableFooterProps extends React.HTMLAttributes<HTMLTableSectionElement> {
  className?: string;
}

const TableFooter = React.forwardRef<HTMLTableSectionElement, TableFooterProps>(({ className, ...props }, ref) => {
  return (
    <tfoot ref={ref} className={cn('bg-slate-50 [&_tr]:border-b [&_tr:last-child]:border-0', className)} {...props} />
  );
});
TableFooter.displayName = 'TableFooter';

interface TableRowProps extends React.HTMLAttributes<HTMLTableRowElement> {
  className?: string;
}

const TableRow = React.forwardRef<HTMLTableRowElement, TableRowProps>(({ className, ...props }, ref) => {
  return (
    <tr ref={ref} className={cn('border-b transition-colors hover:bg-slate-50 data-[state=selected]:bg-[#E56B1E]/10', className)} {...props} />
  );
});
TableRow.displayName = 'TableRow';

interface TableHeadProps extends React.HTMLAttributes<HTMLTableCellElement> {
  className?: string;
}

const TableHead = React.forwardRef<HTMLTableCellElement, TableHeadProps>(({ className, ...props }, ref) => {
  return (
    <th ref={ref} className={cn('[&_th]:border-b [&_td]:border-b [&_th]:bg-slate-50 [&_th]:font-medium [&_th]:text-left [&_th]:text-xs', className)} {...props} />
  );
});
TableHead.displayName = 'TableHead';

interface TableCellProps extends React.HTMLAttributes<HTMLTableCellElement> {
  className?: string;
  colSpan?: number;
}

const TableCell = React.forwardRef<HTMLTableCellElement, TableCellProps>(({ className, ...props }, ref) => {
  return (
    <td ref={ref} className={cn('p-4 align-middle', className)} {...props} />
  );
});
TableCell.displayName = 'TableCell';

interface TableCaptionProps extends React.HTMLAttributes<HTMLTableCaptionElement> {
  className?: string;
}

const TableCaption = React.forwardRef<HTMLTableCaptionElement, TableCaptionProps>(({ className, ...props }, ref) => {
  return (
    <caption ref={ref} className={cn('text-xs text-muted-foreground', className)} {...props} />
  );
});
TableCaption.displayName = 'TableCaption';

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableRow,
  TableHead,
  TableCell,
  TableCaption,
};
